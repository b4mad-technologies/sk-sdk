import { describe, expect, it } from "vitest";
import { asEntityRef } from "../core/ids";
import { readActorStates, readActorStateValues } from "../readers";
import { snapshotDbFromRows, type FixtureRow } from "../testing";

const base = { targetKind: "entity", targetId: "42", setAtTick: 1n };
const owned: FixtureRow<"owned_object_state">[] = [
	{ ...base, key: "bool", stateId: "test/bool", value: { tag: "Bool", value: false } },
	{ ...base, key: "int", stateId: "test/int", value: { tag: "Int", value: 9007199254740993n } },
	{ ...base, key: "text", stateId: "test/text", value: { tag: "Text", value: "false" } },
	{ ...base, key: "other", targetId: "43", stateId: "test/other", value: { tag: "Int", value: 7n } },
	{ ...base, key: "world", targetKind: "world", stateId: "test/world", value: { tag: "Bool", value: true } },
	{ ...base, key: "outcome", stateId: "test/outcome", value: { tag: "Outcome", value: "accepted" } },
];
const db = snapshotDbFromRows({
	owned_object_state: owned,
	resource_definition: [], resource_definition_tag: [],
	manifest_authored_entity: [],
	manifest_authored_entity_coverage: [{ status: "complete", projectionVersion: 1 }],
});

describe("typed brain state values", () => {
	it("reads owned bool/int/text scalars without rendering or rounding", () => {
		expect(readActorStateValues(db, asEntityRef("entity:42"))).toEqual({
			"test/bool": false, "test/int": 9007199254740993n, "test/text": "false",
		});
		// The PLAYER view retains its existing rendered values and row shape.
		expect(readActorStates(db, asEntityRef("entity:42"))).toContainEqual(expect.objectContaining({
			state_id: "test/int", value: "9007199254740993",
		}));
	});

	it("returns an empty map for an unresolved body or a body without owned states", () => {
		expect(readActorStateValues(db, asEntityRef("missing/body"))).toEqual({});
		expect(readActorStateValues(db, asEntityRef("entity:99"))).toEqual({});
	});
});
