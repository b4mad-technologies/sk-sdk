import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { snapshotDbFromRows, type RowFixtureTables } from "@spellkave/world-client/testing";
import type { SpellkaveSession } from "@spellkave/world-client";
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import { createCallerSessionOperationTools, createSessionScratch } from "../authoring/index.ts";
import { SessionDispatcher } from "../node/daemon.ts";
import type { LiveSession } from "../session.ts";

// SDK admission and execution are real. World effects and observed grants are
// simulated; these tests neither install First Life nor define its game rules.
const effects = vi.hoisted(() => ({ manipulate: vi.fn(async () => ({ status: "success" as const })) }));
vi.mock("@spellkave/world-client", async original => ({
	...await original<typeof import("@spellkave/world-client")>(),
	createActorClient: () => ({ manipulate: effects.manipulate }),
}));
afterEach(() => vi.clearAllMocks());

type Role = "author" | "DM" | "player";
function fixture(role: Role) {
	const identity = { toHexString: () => "synthetic-caller" };
	const publisher = { toHexString: () => "synthetic-publisher" };
	const capabilityIds = role === "author" ? ["frontier.apply_manifest"] : role === "DM" ? ["frontier.pace_time"] : ["first_cell/feed"];
	const presence = role !== "player";
	const events: { id: bigint; tick: bigint; requestId: string }[] = [];
	const rows: RowFixtureTables = {
		world_time: [{ tick: 1n }],
		actor_identity: [{ actorId: 7n, identity: identity as never, role: presence ? "presence" : "primary" }],
		actor: [{ actorId: 7n, currentBody: 107n }],
		entity: [{ entityId: 107n, name: "Cell", kind: "actor" }],
		actor_spatial_location: [{ entityId: 107n, placeNodeId: "first_cell/pool_graph/pool" }],
		role_binding: presence ? [{ subject: "synthetic-caller", presenceEntityId: 107n, bindingId: role, realisedAtTick: 0n }] : [],
		role_definition: [{ roleId: role, capabilityIds }], role_aggregation: [],
		capability: capabilityIds.map(capabilityId => ({ entityId: 107n, capabilityId, grantedAtTick: 0n, source: presence ? `role_binding:${role}` : "authored" })),
		entity_tag: [], entity_tag_coverage: [{ status: "complete", projectionVersion: 1 }],
		manifest_authored_entity: [], manifest_authored_entity_coverage: [{ status: "complete", projectionVersion: 1 }],
		outcome_template: [], affordance_template: [],
		config: [{ operatorIdentity: publisher as never, tickIntervalSecs: 300n }],
	};
	const snapshot = snapshotDbFromRows(rows);
	// The simulated connection exposes both live and snapshot accessor spellings;
	// tables outside the scenario are present and empty, with coverage explicit above.
	const empty = { iter: () => [] };
	const db = new Proxy({ ...snapshot, ...Object.fromEntries(Object.entries(snapshot).map(([name, handle]) => [name.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase()), handle])) }, {
		get(target, key, receiver) { return Reflect.get(target, key, receiver) ?? empty; },
	});
	db.worldEvent = { iter: () => events };
	const paceTime = vi.fn(async (args: { requestId: string }) => { events.push({ id: 1n, tick: 2n, requestId: args.requestId }); });
	const session = { conn: { identity, isActive: true, db, reducers: { paceTime } }, readsAsPublisher: false } as unknown as SpellkaveSession;
	const owner = new AbortController();
	const binding = { url: "https://offline.invalid", db: "first-life-fixture", identity: "synthetic-caller", actorId: "107" };
	const live = { session, binding, actorId: "107", world: { signal: owner.signal } } as unknown as LiveSession;
	const scratch = createSessionScratch();
	const tools = createCallerSessionOperationTools(live, { db: () => snapshotDbFromRows(rows), act: { actorId: "107" } },
		{ host: createMemoryOperationHost(), config: {}, signal: owner.signal }, scratch);
	const dispatcher = new SessionDispatcher({ binding, tools: tools.tools });
	return { tools, scratch, paceTime, invoke: (tool: string, args: unknown) => dispatcher.handle({ id: 1, op: "invoke", tool, args }) };
}

const guide = readFileSync(new URL("../../../spellkave-author-tools/docs/hosted-world-roles.md", import.meta.url), "utf8");
const energy = { bundle: "first_cell", id: "energy", min_value: 0, max_value: 1 };
const cases = [
	{ role: "author", allowed: true, story: "draft the Cell energy definition", tool: "spellkave_define_resource", args: energy },
	{ role: "author", allowed: false, story: "step the Pool clock without pacing authority", tool: "spellkave_pace_time", args: { op: "step", ticks: 1 } },
	{ role: "DM", allowed: true, story: "step the Pool clock with pacing authority", tool: "spellkave_pace_time", args: { op: "step", ticks: 1 } },
	{ role: "DM", allowed: false, story: "rewrite Cell energy without authoring authority", tool: "spellkave_define_resource", args: energy },
	{ role: "player", allowed: true, story: "ask the Cell to Feed Self", tool: "spellkave_manipulate", args: { target_ref: "entity:107", action_id: "first_cell/feed" } },
	{ role: "player", allowed: false, story: "rewrite Cell energy instead of taking an authored action", tool: "spellkave_define_resource", args: energy },
] as const;

describe("First Life role boundaries with simulated world grants", () => {
	it.each(cases)("$role: $story", async scenario => {
		expect(guide).toContain(`| ${scenario.role} | ${scenario.allowed ? "Allowed" : "Refused"} | \`${scenario.tool}\` | \`${JSON.stringify(scenario.args)}\` |`);
		const f = fixture(scenario.role);
		try {
			const response = await f.invoke(scenario.tool, scenario.args);
			if (!scenario.allowed) {
				expect(response).toMatchObject({ ok: false, error: { code: "unknown_tool" } });
				expect(f.tools.tools().some(tool => tool.name === scenario.tool)).toBe(false);
				expect(f.scratch.workspace.readToml()).toBeNull();
				expect(f.paceTime).not.toHaveBeenCalled();
				expect(effects.manipulate).not.toHaveBeenCalled();
			} else if (scenario.role === "author") {
				expect(response.ok, JSON.stringify(response)).toBe(true);
				expect(response).toMatchObject({ ok: true, result: { details: { ok: true, resource_definition_id: "first_cell/energy" } } });
				expect(f.scratch.workspace.readToml()).toContain("first_cell/energy");
				expect(f.paceTime).not.toHaveBeenCalled(); expect(effects.manipulate).not.toHaveBeenCalled();
			} else if (scenario.role === "DM") {
				expect(response.ok, JSON.stringify(response)).toBe(true);
				expect(response).toMatchObject({ ok: true, result: { details: { event_id: "1", tick: "2" } } });
				expect(f.paceTime).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ op: "step", ticks: 1 }));
				expect(f.scratch.workspace.readToml()).toBeNull(); expect(effects.manipulate).not.toHaveBeenCalled();
			} else {
				expect(response.ok, JSON.stringify(response)).toBe(true);
				expect(response).toMatchObject({ ok: true, result: { details: { receipt: { outcome: "accepted" } } } });
				expect(effects.manipulate).toHaveBeenCalledExactlyOnceWith("entity:107", "first_cell/feed", "{}", expect.any(Function), expect.any(Function));
				expect(f.paceTime).not.toHaveBeenCalled(); expect(f.scratch.workspace.readToml()).toBeNull();
			}
		} finally { f.tools.close(); }
	});
});
