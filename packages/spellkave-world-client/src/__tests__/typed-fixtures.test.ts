import { describe, expect, it } from "vitest";
import { snapshotDbFromRows, type FixtureRow, type RowFixtureTables } from "../testing";

// Compiled by pnpm typecheck; never executed as runtime validation.
function typeChecks() {
	// @ts-expect-error unknown table names must fail
	const wrongTable: RowFixtureTables = { place_edeg: [] };
	// @ts-expect-error private storage is not a client fixture
	const privateTable: RowFixtureTables = { raw_object_state: [] };
	// @ts-expect-error unknown row fields must fail
	snapshotDbFromRows({ place_edge: [{ edgeID: 1n }] });
	// @ts-expect-error edge ids are u64, not strings
	snapshotDbFromRows({ place_edge: [{ edgeId: "1" }] });
	// @ts-expect-error nested DSL values retain their binding type
	snapshotDbFromRows({ object_state: [{ value: { tag: "Int", value: 1 } }] });
	// @ts-expect-error variables can be checked at their declaration too
	const tables = { place_node: [{ nodeID: "here" }] } satisfies RowFixtureTables;
	return tables;
}
void typeChecks;

describe("typed row fixtures", () => {
	it("keeps partial rows absent and observes later array mutations", () => {
		const rows: FixtureRow<"place_edge">[] = [{ edgeId: 1n }];
		const db = snapshotDbFromRows({ place_edge: rows, entity: [] });
		expect([...db.place_edge!.iter()]).toEqual([{ edgeId: 1n }]);
		expect(db.world_time).toBeUndefined();
		expect([...db.entity!.iter()]).toEqual([]);
		rows.push({ edgeId: 2n, fromNodeId: "here" });
		expect([...db.place_edge!.iter()]).toEqual(rows);
	});

	it("retains bigint H3 cells and tagged values without serialization", () => {
		const cell = 622236750694711295n;
		const db = snapshotDbFromRows({
			place_graph_definition: [{ originCellRes10: cell }],
			object_state: [{ value: { tag: "Int", value: 3n } }],
		});
		expect([...db.place_graph_definition!.iter()]).toEqual([{ originCellRes10: cell }]);
		expect([...db.object_state!.iter()]).toEqual([{ value: { tag: "Int", value: 3n } }]);
	});
});
