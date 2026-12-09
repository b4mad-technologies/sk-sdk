import { describe, expect, it } from "vitest";
import { snapshotDbFromRows, type FixtureRow } from "../testing";
import { readSurfaceMembership } from "../core/readers/surface_membership";

function attachmentRow(overrides: FixtureRow<"public_metadata_attachment">): FixtureRow<"public_metadata_attachment"> {
	return {
		key: "1",
		targetKind: "resource_definition",
		targetRef: "srd/hp",
		namespace: "ui.self_summary",
		payloadJson: '{"slot":"vitals","order":10}',
		audience: "public",
		bundleId: "srd",
		source: "manifest",
		setAtTick: 0n,
		...overrides,
	};
}

describe("readSurfaceMembership", () => {
	it("returns slot/order membership for the matching namespace and target_kind", () => {
		const db = snapshotDbFromRows({
			entity_tag: [],
			entity_tag_coverage: [{ status: "complete", projectionVersion: 1 }],
			public_metadata_attachment: [attachmentRow({})],
		});
		const membership = readSurfaceMembership(db, "ui.self_summary", "resource_definition");
		expect(membership.get("srd/hp")).toEqual({ slot: "vitals", order: 10 });
	});

	it("ignores rows from an unrelated namespace or target_kind", () => {
		const db = snapshotDbFromRows({
			entity_tag: [],
			entity_tag_coverage: [{ status: "complete", projectionVersion: 1 }],
			public_metadata_attachment: [
				attachmentRow({ key: "2", namespace: "editorial.note", targetRef: "srd/ac" }),
				attachmentRow({ key: "3", targetKind: "entity", targetRef: "phandelver/hero" }),
			],
		});
		const membership = readSurfaceMembership(db, "ui.self_summary", "resource_definition");
		expect(membership.size).toBe(0);
	});

	it("unions membership additively across bundles", () => {
		const db = snapshotDbFromRows({
			entity_tag: [],
			entity_tag_coverage: [{ status: "complete", projectionVersion: 1 }],
			public_metadata_attachment: [
				attachmentRow({ key: "1", bundleId: "srd", targetRef: "srd/hp" }),
				attachmentRow({
					key: "2",
					bundleId: "srd-cc",
					targetRef: "srd/ac",
					payloadJson: '{"slot":"vitals","order":20}',
				}),
			],
		});
		const membership = readSurfaceMembership(db, "ui.self_summary", "resource_definition");
		expect(membership.get("srd/hp")).toEqual({ slot: "vitals", order: 10 });
		expect(membership.get("srd/ac")).toEqual({ slot: "vitals", order: 20 });
	});

	it("keeps the lowest order when two bundles attach the same target_ref", () => {
		const db = snapshotDbFromRows({
			entity_tag: [],
			entity_tag_coverage: [{ status: "complete", projectionVersion: 1 }],
			public_metadata_attachment: [
				attachmentRow({ key: "1", bundleId: "srd", payloadJson: '{"slot":"vitals","order":30}' }),
				attachmentRow({
					key: "2",
					bundleId: "srd-cc",
					payloadJson: '{"slot":"vitals","order":10}',
				}),
			],
		});
		const membership = readSurfaceMembership(db, "ui.self_summary", "resource_definition");
		expect(membership.get("srd/hp")).toEqual({ slot: "vitals", order: 10 });
	});

	it("skips a row whose payload_json is not JSON", () => {
		const db = snapshotDbFromRows({
			entity_tag: [],
			entity_tag_coverage: [{ status: "complete", projectionVersion: 1 }],
			public_metadata_attachment: [attachmentRow({ payloadJson: "{not json" })],
		});
		expect(readSurfaceMembership(db, "ui.self_summary", "resource_definition").size).toBe(0);
	});

	it("skips a row whose payload_json is missing slot/order", () => {
		const db = snapshotDbFromRows({
			entity_tag: [],
			entity_tag_coverage: [{ status: "complete", projectionVersion: 1 }],
			public_metadata_attachment: [attachmentRow({ payloadJson: '{"order":10}' })],
		});
		expect(readSurfaceMembership(db, "ui.self_summary", "resource_definition").size).toBe(0);
	});

	it("filters out non-public audience rows (ADR-0073 D-2/D-3, no audience-scoped subscription yet)", () => {
		const db = snapshotDbFromRows({
			entity_tag: [],
			entity_tag_coverage: [{ status: "complete", projectionVersion: 1 }],
			public_metadata_attachment: [attachmentRow({ audience: "author" })],
		});
		expect(readSurfaceMembership(db, "ui.self_summary", "resource_definition").size).toBe(0);
	});
});
