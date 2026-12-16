import { expect, it, vi } from "vitest";
import { ReducerPreDispatchError, asEntityRef } from "@spellkave/world-client";
import { snapshotDbFromRows, type RowFixtureTables } from "@spellkave/world-client/testing";
import { AUTHOR_TOOL_NAMES, PLAYER_TOOL_NAMES, DM_TOOL_NAMES, TOOL_CONTRACTS } from "@spellkave/tool-contracts";
import type { RosterOperationOutcome } from "@spellkave/tool-contracts/runtime";
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import {
	createPlayerFacingOperations, createDmExtensionOperations, createPlayerToolState,
	createPlayerFacingTools, createDmExtensionTools, paceTimeToolDefinition,
	playerFacingToolDefinitions, dmExtensionToolDefinitions,
	type SpellkaveToolContext, type SpellkaveActorClient,
} from "../index.ts";

function fixture(extra: RowFixtureTables = {}) {
	const location = { entityId: 1n, placeNodeId: "town/start" };
	let rows: RowFixtureTables = {
		entity_tag: [], entity_tag_coverage: [{ status: "complete", projectionVersion: 1 }],
		manifest_authored_entity_coverage: [{ status: "complete", projectionVersion: 1 }],
		manifest_authored_entity: [], world_time: [{ tick: 1n }], actor_spatial_location: [location],
		place_node: [
			{ nodeId: "town/start", placeGraphId: "town", description: "Start", posPresent: false },
			{ nodeId: "town/end", placeGraphId: "town", description: "End", posPresent: false },
		],
		place_graph_definition: [{ placeGraphId: "town", description: "A supplied graph." }],
		place_edge: [{ edgeId: 7n, fromNodeId: "town/start", toNodeId: "town/end" }],
		entity: [{ entityId: 1n, name: "Fixture", kind: "actor", quantity: 1n }],
		...extra,
	};
	const context: SpellkaveToolContext = { db: () => snapshotDbFromRows(rows), act: { actorId: "1" } };
	const state = createPlayerToolState(context), toolCallId = vi.fn(() => "supplied-id");
	const options = { state, toolCallId };
	const invocation = { host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal,
		world: { kind: "session" as const, connection: { url: "offline", db: "fixture", profile: undefined }, client: context } };
	const player = createPlayerFacingOperations(context, options), dm = createDmExtensionOperations(context, options);
	const find = (name: string) => {
		const operation = [...player, ...dm].find(operation => operation.name === name);
		if (!operation) throw new Error(`Missing operation ${name}`);
		return operation;
	};
	return { context, state, invocation, player, dm, find, location, toolCallId, rows: () => rows, set: (value: RowFixtureTables) => { rows = value; } };
}
function value<V>(outcome: RosterOperationOutcome<V>): V {
	if (outcome.kind !== "ok") throw new Error("Expected successful operation");
	return outcome.value;
}

it("exposes exactly 40 static gameplay operations and leaves the two authority tools outside role menus", () => {
	const f = fixture();
	expect(f.player.map(operation => operation.name)).toEqual(PLAYER_TOOL_NAMES);
	expect(f.dm.map(operation => operation.name)).toEqual(DM_TOOL_NAMES);
	expect(f.player).toHaveLength(23); expect(f.dm).toHaveLength(17);
	const staticNames = [...AUTHOR_TOOL_NAMES, ...f.player.map(operation => operation.name), ...f.dm.map(operation => operation.name)];
	expect(AUTHOR_TOOL_NAMES).toContain("spellkave_public_readers");
	expect(new Set(staticNames).size).toBe(91);
	expect(staticNames).not.toContain(paceTimeToolDefinition.name); expect(staticNames).not.toContain("spellkave_acting_context");
	expect(new Set([...staticNames, paceTimeToolDefinition.name, "spellkave_acting_context"]))
		.toEqual(new Set(TOOL_CONTRACTS.map(contract => contract.name)));
	for (const [operations, tools, definitions] of [
		[f.player, createPlayerFacingTools(sessionInvocation(f.context)), playerFacingToolDefinitions],
		[f.dm, createDmExtensionTools(sessionInvocation(f.context)), dmExtensionToolDefinitions],
	] as const) operations.forEach((operation, index) => {
		expect(operation.world).toBe("session");
		expect(operation.parameters).toEqual(tools[index]!.parameters);
		expect(operation.description).toBe(definitions[index]!.description);
		expect(operation.roster.roles).toEqual(tools[index]!.roles);
		expect(operation.roster.cli).toEqual(tools[index]!.cli);
	});
	expect(f.toolCallId).not.toHaveBeenCalled();
});

it("requires the held session and rejects another context before execution", async () => {
	const f = fixture(), operation = f.find("spellkave_scene");
	await expect(operation.run({}, { ...f.invocation, world: undefined } as never)).rejects.toMatchObject({ capability: "world" });
	await expect(operation.run({}, { ...f.invocation, world: { ...f.invocation.world, kind: "per-call" } } as never)).rejects.toMatchObject({ capability: "world" });
	await expect(operation.run({}, { ...f.invocation, world: { ...f.invocation.world, client: { ...f.context } } })).rejects.toMatchObject({ reason: "configuration" });
	expect(f.toolCallId).not.toHaveBeenCalled();
});

it("keeps native schema errors thrown and legacy agent malformed_args receipts unchanged", async () => {
	const f = fixture(), operation = f.find("spellkave_move");
	await expect(operation.run({ edge_id: 7 }, f.invocation)).rejects.toMatchObject({ name: "ToolArgumentValidationError" });
	expect(f.toolCallId).not.toHaveBeenCalled();
	const legacy = createPlayerFacingTools(sessionInvocation(f.context)).find(tool => tool.name === operation.name)!;
	expect(await legacy.execute("agent", { edge_id: 7 } as never)).toMatchObject({ details: { receipt: { outcome: "rejected", host_code: "malformed_args" } } });
});

it("keeps scene suppression and one shared tracker across repeated PLAYER and DM invocations", async () => {
	const f = fixture(), advance = vi.spyOn(f.state.tracker, "diffAndAdvance");
	const first = value(await f.find("spellkave_scene").run({}, f.invocation));
	const second = value(await f.find("spellkave_scene").run({}, f.invocation));
	expect(first.details).toMatchObject({ graph_description: "A supplied graph." });
	expect(second.details).toMatchObject({ graph_description: null });
	await f.find("spellkave_status").run({}, f.invocation);
	expect(advance).toHaveBeenCalledTimes(3); expect(f.toolCallId).toHaveBeenCalledTimes(3);
});

it("classifies a typed pre-dispatch refusal once and preserves arbitrary transport errors", async () => {
	const f = fixture(), move = vi.fn(async () => { throw new ReducerPreDispatchError("not_your_turn", "Wait"); });
	f.context.act!.actorClient = { move };
	const advance = vi.spyOn(f.state.tracker, "diffAndAdvance");
	expect(await f.find("spellkave_move").run({ edge_id: "7" }, f.invocation)).toMatchObject({ kind: "rejected", code: "not_your_turn", result: { details: { receipt: { host_code: "not_your_turn" } } } });
	expect(move).toHaveBeenCalledExactlyOnceWith("7"); expect(advance).toHaveBeenCalledOnce();
	const transport = new Error("Supplied transport error"); move.mockRejectedValueOnce(transport);
	await expect(f.find("spellkave_move").run({ edge_id: "7" }, f.invocation)).rejects.toBe(transport);
	expect(advance).toHaveBeenCalledOnce();
});

it("appends one world-delta note after the existing successful move pipeline", async () => {
	const f = fixture();
	const move = vi.fn(async (edge_id: string) => ({ status: "success" as const, actor_id: asEntityRef("1"), edge_id,
		actor_snapshot: { actor_id: asEntityRef("1"), entity_name: "Fixture", faction: null, conditions: [], states: [] },
		from_node_id: "town/start", to_node_id: "town/end", observedAtTick: 1n, lagWarning: false }));
	f.context.act!.actorClient = { move };
	const scene = value(await f.find("spellkave_scene").run({ kind: "exit" }, f.invocation));
	const { items } = scene.details as { items: { handle: string; rev: string }[] };
	const deltas = { scene: { added: ["Supplied arrival"], removed: [], more: 0 } };
	const advance = vi.spyOn(f.state.tracker, "diffAndAdvance").mockReturnValue(deltas);
	const result = value(await f.find("spellkave_move").run({ handle: items[0]!.handle, rev: items[0]!.rev }, f.invocation));
	expect(move).toHaveBeenCalledOnce(); expect(advance).toHaveBeenCalledExactlyOnceWith({ receiptAttributable: true, suppressSceneRemoved: true });
	expect(result.details).toMatchObject({ world_deltas: deltas });
	expect(result.content.filter(part => part.type === "text" && part.text.includes('"world_deltas"'))).toHaveLength(1);
});

it("shares session termination between held status and advance operations and reports it once", async () => {
	const f = fixture({ session: [{ sessionId: 7n, sessionDefId: "fixture/combat", lifecycle: "active", currentActor: "1", stateJson: "{}" }],
		session_participant: [{ sessionId: 7n, actorId: "1", ordinal: 0, joinedAt: 0n }, { sessionId: 7n, actorId: "9", ordinal: 1, joinedAt: 0n }] });
	const endTurn = vi.fn(async () => ({ status: "success", sessionId: 7n } as const));
	f.context.act!.actorClient = { endTurn: endTurn as NonNullable<SpellkaveActorClient["endTurn"]> };
	await f.find("spellkave_session_status").run({}, f.invocation);
	f.set({ ...f.rows(), session: [], session_participant: [] });
	const first = value(await f.find("spellkave_end_turn").run({}, f.invocation));
	expect(first.details).toMatchObject({ session_ended: { session_id: "7", outcome: "unknown" } });
	const next = value(await f.find("spellkave_session_status").run({}, f.invocation));
	expect(next.details).not.toHaveProperty("session_ended"); expect(endTurn).toHaveBeenCalledOnce();
});

it("preserves offered steering schemas and refuses a disappeared grant before control dispatch", async () => {
	const extra: RowFixtureTables = { actor: [{ actorId: 1n, currentBody: 1n }], actor_identity: [{ actorId: 1n, role: "primary" }],
		capability: [{ entityId: 1n, capabilityId: "frontier.impersonate", grantedAtTick: 0n }] };
	const f = fixture(extra), prepare = vi.fn();
	f.context.controlReducers = { rPrepareSteeredActor: prepare } as never;
	const operation = f.find("spellkave_move");
	expect((operation.parameters as { properties: Record<string, unknown> }).properties).toHaveProperty("as_body_id");
	const ordinary = fixture().find("spellkave_move");
	expect((ordinary.parameters as { properties: Record<string, unknown> }).properties).not.toHaveProperty("as_body_id");
	f.set({ ...f.rows(), capability: [] });
	await expect(operation.run({ edge_id: "7", as_body_id: "2" }, f.invocation)).rejects.toThrow("frontier.impersonate");
	expect(prepare).not.toHaveBeenCalled();
});

function sessionInvocation<Client>(client: Client) { return { host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal, world: { kind: "session" as const, connection: { url: "offline", db: "fixture", profile: undefined }, client } }; }
