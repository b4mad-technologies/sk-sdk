import { type FixtureRow, snapshotDbFromRows } from "@spellkave/sdk/testing";
import { describe, expect, it } from "vitest";
import { asEntityRef } from "../core/ids";
import { readActorStates } from "../core/readers/actor_states";
import { readObjectStatesForEntity } from "../core/readers/actors_and_bodies";
import { readAuthorizedItemDetail } from "../core/readers/item_detail";
import { readEntityIntStates, readObjectStateInt } from "../core/readers/object_state";
import { snapshotDbFromFixture } from "../replay";

type StateValue = NonNullable<FixtureRow<"object_state">["value"]>;
const cases = [
	{ value: { tag: "Text", value: "Fine" }, seen: "Fine", int: null },
	{ value: { tag: "Int", value: 7n }, seen: "7", int: 7 },
	{
		value: { tag: "Int", value: -9223372036854775808n },
		seen: "-9223372036854775808",
		int: Number(-9223372036854775808n),
	},
	{ value: { tag: "Bool", value: true }, seen: "true", int: null },
	{ value: { tag: "Bool", value: false }, seen: "false", int: null },
	{ value: { tag: "RowRef", value: "core/item/torch" }, seen: "core/item/torch", int: null },
	{ value: { tag: "Outcome", value: "critical_success" }, seen: "critical_success", int: null },
	{ value: { tag: "Text", value: "" }, seen: "", int: null },
] satisfies { value: StateValue; seen: string; int: number | null }[];

function stateRow(value: StateValue): FixtureRow<"object_state"> {
	return {
		key: "state",
		targetKind: "entity",
		targetId: "2",
		stateId: "core/condition",
		value,
		sourceTemplateId: "core/item",
		setAtTick: 1n,
		expiresAtTick: 0n,
		bundleId: "core",
	};
}

const coverage = {
	manifest_authored_entity: [],
	entity_tag: [],
	manifest_authored_entity_coverage: [{ status: "complete", projectionVersion: 1 }],
	entity_tag_coverage: [{ status: "complete", projectionVersion: 1 }],
};

const containment = [{ containerId: 1n, entityId: 2n }] satisfies FixtureRow<"entity_containment">[];

describe.each(cases)("$value.tag state displayed as '$seen'", ({ value, seen, int }) => {
	const row = stateRow(value);
	const db = snapshotDbFromRows({
		...coverage,
		object_state: [row],
		owned_object_state: [row],
		entity_containment: containment,
	});

	it(`shows '${seen}' in item details`, () => {
		expect(readAuthorizedItemDetail(db, asEntityRef("1"), "2")?.states[0]?.value).toBe(seen);
	});

	it(`shows '${seen}' among the body's states`, () => {
		expect(readObjectStatesForEntity(db, asEntityRef("2"))[0]?.value).toBe(seen);
	});

	it(`shows '${seen}' among the actor's states and retains its numeric projection`, () => {
		expect(readActorStates(db, asEntityRef("2"))[0]).toMatchObject({ value: seen, value_int: int });
	});

	it("shows only integer pools in numeric state reads", () => {
		const expected = value.tag === "Int" ? value.value : null;
		expect(readObjectStateInt(db, {
			targetKind: "entity", targetId: "2", stateId: "core/condition",
		})).toBe(expected);
		expect(readEntityIntStates(db, "2")).toEqual(
			expected === null ? [] : [{ stateId: "core/condition", value: expected }],
		);
	});
});

describe.each([
	{ value: "Fine", seen: "Fine", int: null },
	{ value: 7, seen: "7", int: 7 },
	{ value: "7", seen: "7", int: 7 },
	{ value: true, seen: "true", int: null },
])("legacy scalar state displayed as '$seen'", ({ value, seen, int }) => {
	// Deliberately pre-3.0 rows: do not cast these into the bindings type.
	const row = { ...stateRow({ tag: "Text", value: "" }), value };
	const db = snapshotDbFromFixture({
		...coverage,
		object_state: [row],
		owned_object_state: [row],
		entity_containment: containment,
	});
	it("shows the legacy value in item details, body states and actor states", () => {
		expect(readAuthorizedItemDetail(db, asEntityRef("1"), "2")?.states[0]?.value).toBe(seen);
		expect(readObjectStatesForEntity(db, asEntityRef("2"))[0]?.value).toBe(seen);
		expect(readActorStates(db, asEntityRef("2"))[0]).toMatchObject({ value: seen, value_int: int });
	});
});
