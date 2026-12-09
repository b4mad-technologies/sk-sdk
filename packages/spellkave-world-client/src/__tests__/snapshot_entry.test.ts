import { describe, expect, it } from "vitest";
import { readRecentEvents, snapshotDbFromFixture } from "../snapshot";
import { type FixtureRow, snapshotDbFromRows } from "../testing";

describe("@spellkave/world-client/snapshot", () => {
	it("reads native 3.0 events without a live connection", () => {
		const db = snapshotDbFromRows({
			world_event: [
				{ id: 1n, tick: 1n, kind: { tag: "Layer2", value: { tag: "ApplyConsequence" } }, summary: "Older" },
				{ id: 2n, tick: 2n, kind: { tag: "Layer2", value: { tag: "ApplyConsequence" } }, summary: "Player looked" },
				{ id: 3n, tick: 2n, kind: { tag: "Layer2", value: { tag: "ApplyConsequence" } } },
			],
		});
		expect(readRecentEvents(db, 2)).toEqual([
			{ id: "3", tick: 2, kind: "Layer2" },
			{ id: "2", tick: 2, kind: "Layer2", summary: "Player looked" },
		]);
		expect(readRecentEvents(db, 0)).toEqual([]);
		expect(readRecentEvents(snapshotDbFromFixture({}), 2)).toEqual([]);
	});

	it("keeps mutable fixture rows live and bigint ids exact", () => {
		const events: FixtureRow<"world_event">[] = [];
		const db = snapshotDbFromRows({ world_event: events });
		expect(readRecentEvents(db, 1)).toEqual([]);
		events.push({
			id: 9_007_199_254_740_993n,
			tick: 3n,
			kind: { tag: "Layer2", value: { tag: "ApplyConsequence" } },
			summary: "",
		});
		expect(readRecentEvents(db, 1)).toEqual([
			{ id: "9007199254740993", tick: 3, kind: "Layer2" },
		]);
	});
});
