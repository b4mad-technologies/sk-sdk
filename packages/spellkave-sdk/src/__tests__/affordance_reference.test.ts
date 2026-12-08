import { describe, expect, it } from "vitest";
import { snapshotDbFromRows, type FixtureRow } from "../testing";
import { readAffordanceDefinitionRefs } from "../core/readers/affordance_reference";

function attachment(overrides: FixtureRow<"public_metadata_attachment"> = {}): FixtureRow<"public_metadata_attachment"> {
	return {
		key: "1",
		targetKind: "affordance_template",
		targetRef: "dm/creation/class/barbarian/affordance",
		namespace: "ui.affordance_reference",
		payloadJson: '{"definition_ref":"srd/class/barbarian"}',
		audience: "public",
		bundleId: "dm",
		source: "manifest",
		setAtTick: 0n,
		...overrides,
	};
}

describe("readAffordanceDefinitionRefs", () => {
	it("projects the exact public definition reference for an affordance template", () => {
		const db = snapshotDbFromRows({
			entity_tag: [],
			entity_tag_coverage: [{ status: "complete", projectionVersion: 1 }],
			public_metadata_attachment: [attachment()],
		});
		expect(readAffordanceDefinitionRefs(db)).toEqual(
			new Map([["dm/creation/class/barbarian/affordance", "srd/class/barbarian"]]),
		);
	});

	it("rejects malformed, non-public, and unrelated attachments", () => {
		const db = snapshotDbFromRows({
			entity_tag: [],
			entity_tag_coverage: [{ status: "complete", projectionVersion: 1 }],
			public_metadata_attachment: [
				attachment({ key: "2", payloadJson: "not-json" }),
				attachment({ key: "3", audience: "author" }),
				attachment({ key: "4", namespace: "ui.affordance_group" }),
			],
		});
		expect(readAffordanceDefinitionRefs(db)).toEqual(new Map());
	});
});
