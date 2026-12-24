import { queryToolDef } from "@spellkave/author-tools";
import { describe, expect, it } from "vitest";
import { createLiveAuthorTarget } from "../../authoring";

const workspace = { readToml: () => null, writeToml: () => { throw Error("read only"); } };
const daylight = (bundleId: string, value: boolean, updatedTick: bigint, stateRowId: bigint) => ({
	stateRowId, bundleId, targetKind: "place_node", stateId: "fixture/daylight",
	value: { tag: "Bool", value }, visibility: { tag: "Public" }, updatedTick,
	placeNodeId: "fixture/graph/pool", placeEdgeId: 0n, locationDefId: "", placeEdgeKey: "",
	cellRes10: 0n, cellRes7: 0n, cellRes4: 0n, substrateId: "",
});
const job = {
	jobId: "fixture/regrow", bundleId: "fixture", frequencyMs: 60000n, nextFireAtMs: 120000n,
	fireAtBoundary: "", ownerActor: 0n, repeatsRemaining: 3n, subject: undefined, anchorPlaceNodeId: undefined,
	requiresSubjectAlive: false, dslFunction: "fixture/regrow_food", payloadJson: "", priority: 0,
	enabled: true, source: "manifest", description: "Food grows back.", notable: false, lane: undefined, laneBindingId: "",
};
const db = {
	spatial_environment_state: { iter: () => [daylight("fixture", false, 0n, 1n), daylight("", true, 40n, 7n)] },
	autonomy_job: { iter: () => [job] },
};
const run = async (target: unknown, params: object) =>
	(await queryToolDef.run({ workspace, target } as never, params, "read")).details as any;

describe("live query of world state", () => {
	it("serves the effective environment state per place, with the clock's row winning", async () => {
		const target = createLiveAuthorTarget({ db });
		const list = await run(target, { kind: "spatial_environment_state", fields: ["value_bool", "set_by"] });
		expect(list).toMatchObject({ shape: "list", source: "workspace+live" });
		expect(list.items).toEqual([
			{ id: "fixture/graph/pool::fixture/daylight", bundle_id: "", value_bool: true, set_by: "world" },
		]);
		const detail = await run(target, { kind: "spatial_environment_state", id: "fixture/graph/pool::fixture/daylight", refs: "none" });
		expect(detail).toMatchObject({ found: true, source: "live", row: { value_bool: true, bundle_id: "", updated_tick: 40 } });
		expect(target.lookup("spatial_environment_state")).toEqual([]);
	});
	it("lists and finds autonomy jobs", async () => {
		const target = createLiveAuthorTarget({ db });
		const list = await run(target, { kind: "autonomy_jobs", fields: ["repeats_remaining", "dsl_function"] });
		expect(list.items).toEqual([
			{ id: "fixture/regrow", bundle_id: "fixture", repeats_remaining: 3, dsl_function: "fixture/regrow_food" },
		]);
		const detail = await run(target, { kind: "autonomy_jobs", id: "fixture/regrow", refs: "none" });
		expect(detail).toMatchObject({ found: true, row: { frequency_ms: 60000, next_fire_at_ms: 120000, subject: null } });
		expect(target.lookup("autonomy_jobs")).toEqual([]);
	});
	it("reports a missing reader and keeps non-live sources refusing environment state", async () => {
		const missing = await run(createLiveAuthorTarget({ db: {} }), { kind: "spatial_environment_state" });
		expect(missing).toMatchObject({ ok: false, reason: "reader_unavailable" });
		await expect(run(undefined, { kind: "spatial_environment_state", source: "workspace" }))
			.rejects.toThrow(/world state with no manifest key; read it with source "live"/);
	});
});

describe("author connection subscriptions", () => {
	it("subscribes every table a live state reader reads, in both modes", async () => {
		const { buildSubscribeSet } = await import("@spellkave/world-client");
		const { worldAuthorReaderManifests } = await import("../../world-author-ports");
		const { LIVE_STATE_READERS, LIVE_STATE_READER_TABLES } = await import("../../authoring/live-author-target");
		expect(LIVE_STATE_READER_TABLES).toEqual(Object.values(LIVE_STATE_READERS).map((reader) => reader.table));
		expect(LIVE_STATE_READER_TABLES).toContain("autonomy_job");
		for (const publicVocabularyOnly of [false, true]) {
			const subscribed = buildSubscribeSet(worldAuthorReaderManifests(publicVocabularyOnly));
			for (const table of LIVE_STATE_READER_TABLES) expect(subscribed).toContain(table);
		}
	});
});

describe("autonomy job visibility", () => {
	it("explains an empty job list to a caller who is neither publisher nor owner", async () => {
		const empty = { ...db, autonomy_job: { iter: () => [] } };
		const visitor = await run(createLiveAuthorTarget({ db: empty, readsAsPublisher: () => false, readsAsWorldAdmin: () => false }), { kind: "autonomy_jobs" });
		expect(visitor).toMatchObject({ items: [], note: expect.stringContaining("only to its operator and assigned owner") });
		const owner = await run(createLiveAuthorTarget({ db: empty, readsAsPublisher: () => false, readsAsWorldAdmin: () => true }), { kind: "autonomy_jobs" });
		expect(owner).not.toHaveProperty("note");
		const listed = await run(createLiveAuthorTarget({ db, readsAsPublisher: () => false }), { kind: "autonomy_jobs" });
		expect(listed.items).toHaveLength(1);
		expect(listed).not.toHaveProperty("note");
	});
});
