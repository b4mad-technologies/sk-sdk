import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import { asEntityRef, snapshotDbFromFixture } from "@spellkave/world-client";
import { describe, expect, it } from "vitest";
import { playerKnowledge } from "../knowledge";
import { createPlayerFacingToolMap, type SpellkaveToolContext } from "../tools";

function fixture(status = "success", unavailable = false) {
	const knowledge: Record<string, unknown>[] = [];
	const db = snapshotDbFromFixture({
		world_time: [{ tick: 7n }],
		entity_tag: [], entity_tag_coverage: [{ status: "complete", projectionVersion: 1 }],
		manifest_authored_entity: [],
		manifest_authored_entity_coverage: [{ status: "complete", projectionVersion: 1 }],
		actor_spatial_location: [{ entityId: 1n, placeNodeId: "pool" }],
		entity: [
			{ entityId: 1n, name: "Cell" },
			{ entityId: 2n, name: "Gold fleck" },
			{ entityId: 3n, name: "Secret fleck" },
		],
		// Even over-delivered public metadata is no authority for discovery.
		entity_location: [{ entityId: 2n, placeNodeId: "shallow" }],
		observer_knowledge: knowledge,
	});
	if (unavailable) delete db.observer_knowledge;
	const context = {
		db,
		act: { actorId: "1", actorClient: { sense: async () => {
			if (status === "success" && knowledge.length === 0) {
				knowledge.push({ observerEntityId: 1n, knownEntityId: 2n, learnedAtTick: 7n });
				knowledge.push({ observerEntityId: 99n, knownEntityId: 3n, learnedAtTick: 7n });
			}
			return { status, actor_id: "1", query_kind: "smell:shallow", visibility_class: "Local" };
		} } },
	} as unknown as SpellkaveToolContext;
	const tools = createPlayerFacingToolMap({
		host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal,
		world: { kind: "session", connection: { url: "offline", db: "fixture", profile: undefined }, client: context },
	});
	return { db, tools };
}

describe("sense knowledge through the shared PLAYER operation", () => {
	it("hides undiscovered food, then returns only this body's newly learned memory with source and query place", async () => {
		const { db, tools } = fixture();
		expect(playerKnowledge(db, asEntityRef("1"))).toMatchObject({ status: "available", entities: [] });
		const before = await tools.orient.execute("before", {});
		expect(JSON.stringify(before)).not.toContain("fleck");
		const result = await tools.sense.execute("sense", { query_kind: "smell:shallow", visibility: "Local" });
		expect(result.details).toMatchObject({
			observation: "You sensed Gold fleck at shallow.",
			knowledge: { status: "learned", source: "observer_knowledge", place_node_id: "shallow",
				learned: [{ entity_id: "2", name: "Gold fleck", learned_at_tick: 7 }] },
		});
		expect(JSON.stringify(result)).not.toContain("Secret fleck");
		// Memory survives loss of a visible placement, without inventing a remembered place.
		delete db.entity_location;
		expect(playerKnowledge(db, asEntityRef("1"))).toEqual({ status: "available", source: "observer_knowledge",
			entities: [{ entity_id: "2", name: "Gold fleck", learned_at_tick: 7 }] });
		const oriented = await tools.orient.execute("remember", {});
		expect(oriented.details).toMatchObject({ knowledge: { status: "available", source: "observer_knowledge",
			entities: [{ entity_id: "2", name: "Gold fleck", learned_at_tick: 7 }] } });
		const repeated = await tools.sense.execute("again", { query_kind: "smell:shallow", visibility: "Local" });
		expect(repeated.details).toMatchObject({ knowledge: { status: "nothing_new", learned: [] } });
		expect(repeated.details).toMatchObject({ observation: expect.stringContaining("Sensed nothing new") });
	});

	it("refuses a rejected query without exposing undiscovered entities", async () => {
		const { db, tools } = fixture("rejected");
		const result = await tools.sense.execute("rejected", { query_kind: "smell:shallow", visibility: "Hidden" });
		expect(result.details).not.toHaveProperty("knowledge");
		expect(JSON.stringify(result)).not.toContain("fleck");
		expect(playerKnowledge(db, asEntityRef("1"))).toMatchObject({ entities: [] });
		expect(JSON.stringify(await tools.orient.execute("after-refusal", {}))).not.toContain("fleck");
	});

	it("distinguishes an unreadable knowledge view from sensing nothing new", async () => {
		const { tools } = fixture("success", true);
		const result = await tools.sense.execute("unreadable", { query_kind: "smell:shallow", visibility: "Local" });
		expect(result.details).toMatchObject({ observation: null,
			observation_gap: "Could not read what this sense learned from observer_knowledge.",
			knowledge: { status: "unavailable", learned: null } });
	});

	it.each(["unobserved_timeout", "unobserved_no_provenance", "unobservable"])("does not describe %s as a refusal or an empty sense", async (status) => {
		const { tools } = fixture(status);
		const result = await tools.sense.execute("unknown", { query_kind: "smell:shallow", visibility: "Local" });
		expect(result.details).toMatchObject({ observation: null, observation_gap: "The outcome could not be confirmed." });
		expect(result.details).not.toHaveProperty("knowledge");
	});

	it("reports iterator failures as unavailable", () => {
		const { db } = fixture();
		db.observer_knowledge = { iter() { throw new Error("Disconnected"); } };
		expect(playerKnowledge(db, asEntityRef("1"))).toMatchObject({ status: "unavailable", entities: null });
	});
});
