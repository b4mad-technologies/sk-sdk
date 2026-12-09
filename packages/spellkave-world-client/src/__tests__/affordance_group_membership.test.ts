import { describe, expect, it } from "vitest";
import { snapshotDbFromRows, type FixtureRow } from "../testing";
import { readAffordanceGroupMembership } from "../core/readers/affordance_group_membership";

function attachmentRow(overrides: FixtureRow<"public_metadata_attachment">): FixtureRow<"public_metadata_attachment"> {
	return {
		key: "1",
		targetKind: "affordance_template",
		targetRef: "srd/attack/melee/affordance",
		namespace: "ui.affordance_group",
		payloadJson: '{"group":"combat"}',
		audience: "public",
		bundleId: "srd-cc",
		source: "manifest",
		setAtTick: 0n,
		...overrides,
	};
}

describe("readAffordanceGroupMembership", () => {
	it("returns the group set for a matching affordance_template attachment", () => {
		const db = snapshotDbFromRows({
			entity_tag: [],
			entity_tag_coverage: [{ status: "complete", projectionVersion: 1 }],
			public_metadata_attachment: [attachmentRow({})],
		});
		const membership = readAffordanceGroupMembership(db);
		expect(membership.get("srd/attack/melee/affordance")).toEqual(new Set(["combat"]));
	});

	it("ignores rows from an unrelated namespace or target_kind", () => {
		const db = snapshotDbFromRows({
			entity_tag: [],
			entity_tag_coverage: [{ status: "complete", projectionVersion: 1 }],
			public_metadata_attachment: [
				attachmentRow({ key: "2", namespace: "editorial.note" }),
				attachmentRow({ key: "3", targetKind: "resource_definition", targetRef: "srd/hp" }),
			],
		});
		const membership = readAffordanceGroupMembership(db);
		expect(membership.size).toBe(0);
	});

	it("unions multiple group attachments on the same template", () => {
		const db = snapshotDbFromRows({
			entity_tag: [],
			entity_tag_coverage: [{ status: "complete", projectionVersion: 1 }],
			public_metadata_attachment: [
				attachmentRow({ key: "1", bundleId: "srd-cc", payloadJson: '{"group":"combat"}' }),
				attachmentRow({ key: "2", bundleId: "srd-cc-2", payloadJson: '{"group":"utility"}' }),
			],
		});
		const membership = readAffordanceGroupMembership(db);
		expect(membership.get("srd/attack/melee/affordance")).toEqual(new Set(["combat", "utility"]));
	});

	it("skips a row whose payload_json is not JSON", () => {
		const db = snapshotDbFromRows({
			entity_tag: [],
			entity_tag_coverage: [{ status: "complete", projectionVersion: 1 }],
			public_metadata_attachment: [attachmentRow({ payloadJson: "{not json" })],
		});
		expect(readAffordanceGroupMembership(db).size).toBe(0);
	});

	it("skips a row whose payload_json is missing group", () => {
		const db = snapshotDbFromRows({
			entity_tag: [],
			entity_tag_coverage: [{ status: "complete", projectionVersion: 1 }],
			public_metadata_attachment: [attachmentRow({ payloadJson: "{}" })],
		});
		expect(readAffordanceGroupMembership(db).size).toBe(0);
	});

	it("filters out non-public audience rows (ADR-0073 D-2/D-3, no audience-scoped subscription yet)", () => {
		const db = snapshotDbFromRows({
			entity_tag: [],
			entity_tag_coverage: [{ status: "complete", projectionVersion: 1 }],
			public_metadata_attachment: [attachmentRow({ audience: "author" })],
		});
		expect(readAffordanceGroupMembership(db).size).toBe(0);
	});
});
