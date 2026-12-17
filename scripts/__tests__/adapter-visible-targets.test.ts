// Real PLAYER operations and adapters. Only world data and admitted dispatch are mocked.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { asEntityRef } from "../../packages/spellkave-world-client/src/index.ts";
import { snapshotDbFromRows, type FixtureRow } from "../../packages/spellkave-world-client/src/testing.ts";
import { createPlayerFacingOperations, createPlayerFacingTools, createPlayerToolState, type SpellkaveToolContext } from "../../packages/spellkave-play-tools/src/index.ts";
import { createMemoryOperationHost } from "../../packages/spellkave-tool-contracts/src/operation-testing.ts";
import { runCli } from "../../packages/spellkave-cli/src/cli.ts";
import { collect } from "../../packages/spellkave-cli/src/__tests__/helpers.ts";
import { createSessionToolHandler, type PlayerSessionClient } from "../../packages/spellkave-player-mcp/src/daemon-handler.ts";
import { createPlayerMcpServer } from "../../packages/spellkave-player-mcp/src/tools.ts";
import { registerCallerPiTools, type PiToolDefinition } from "../../packages/spellkave-host/src/pi-tools/index.ts";
import { mcpRequest } from "../lib/adapter-mcp-wire.ts";
import { resolveVisibleTarget } from "../../packages/spellkave-play-tools/src/visible-target.ts";

type Verb = "move" | "manipulate" | "sense";
type Case = "success" | "unknown" | "ambiguous" | "stale" | "world refusal";
let home: string;
beforeEach(() => {
	home = mkdtempSync(join(tmpdir(), "sk-visible-targets-"));
	vi.stubEnv("SPELLKAVE_HOME", home);
	vi.stubEnv("SPACETIME_CONFIG_PATH", join(home, "absent.toml"));
	vi.stubEnv("SPELLKAVE_URL", "http://offline.invalid");
	vi.stubEnv("SPELLKAVE_DB", "fixture");
});
afterEach(() => { vi.unstubAllEnvs(); rmSync(home, { recursive: true, force: true }); });

function fixture(verb: Verb, test: Case) {
	const name = `spellkave_${verb}`;
	const edges: FixtureRow<"place_edge">[] = [{ edgeId: 1n, edgeKey: "pool-shallow", fromNodeId: "pool", toNodeId: "shallow" }];
	const locations: FixtureRow<"entity_location">[] = [{ entityId: 2n, placeNodeId: "pool" }, { entityId: 9n, placeNodeId: "hidden" }];
	if (test === "ambiguous") {
		edges.push({ edgeId: 2n, edgeKey: "pool-shallow-alt", fromNodeId: "pool", toNodeId: "shallow" });
		locations.push({ entityId: 3n, placeNodeId: "pool" });
	}
	const nodes = [
		{ nodeId: "pool", displayName: "Pool", posX: 0 },
		{ nodeId: "shallow", displayName: "Shaded Shallow", posX: 1 },
		{ nodeId: "hidden", displayName: "Hidden Place", posX: 2 },
	].map(row => ({ ...row, placeGraphId: "water", description: "Water", posY: 0, posPresent: true }));
	const db = snapshotDbFromRows({
		entity_tag: [], entity_tag_coverage: [{ status: "complete", projectionVersion: 1 }],
		manifest_authored_entity: [], manifest_authored_entity_coverage: [{ status: "complete", projectionVersion: 1 }],
		world_time: [{ tick: 1n }],
		entity: [{ entityId: 1n, name: "Cell", kind: "actor", quantity: 1n },
			{ entityId: 2n, name: "Gold fleck", kind: "object", quantity: 1n },
			{ entityId: 3n, name: "Gold fleck", kind: "object", quantity: 1n },
			{ entityId: 9n, name: "Secret fleck", kind: "object", quantity: 1n }],
		actor_spatial_location: [{ entityId: 1n, placeNodeId: "pool" }],
		entity_location: locations,
		place_graph_definition: [{ placeGraphId: "water", anchorNodeId: "pool", substrateId: "water", metresPerUnit: 1, bearing: 0, parentGraphId: "", description: "", originCellRes10: 0n, originEastM: 0, originNorthM: 0, placementNodeId: "" }],
		place_node: nodes,
		place_edge: edges,
		manipulation_context: [{ perceiverEntityId: 1n, schemaVersion: 1, revision: 1n, ready: true }],
		action_definition: [{ actionId: "demo/absorb", displayName: "Absorb", selfEligible: true, selfOnly: false }],
		spatial_niche_attachment: [{ nicheId: "water/scent", placeNodeId: "pool" }],
		capability: [{ entityId: 1n, capabilityId: "demo/smell" }],
		affordance_template: [{ templateId: "smell", nicheId: "water/scent", capabilityId: "demo/smell", outcomeTemplateId: "smell/outcome" }],
		outcome_template: [{ outcomeTemplateId: "smell/outcome", senseQueryKind: "smell", senseVisibility: { tag: "Local" }, displayName: "Smell" }],
	});
	const outcome = test === "world refusal" ? { status: "rejected", reason: "fresh world refusal",
		provenance: { failure_kind: "predicate_rejected", failure_detail: "the scene changed before admission" } } : { status: "success" };
	const move = vi.fn(async () => ({ ...outcome, actor_id: "1", edge_id: "1", from_node_id: "pool", to_node_id: "shallow", observedAtTick: 1n }));
	const manipulate = vi.fn(async (_target: string, _action: string, ..._rest: unknown[]) => ({ ...outcome, actor_id: "1", target_id: "entity:2", action_id: "demo/absorb" }));
	const sense = vi.fn(async () => ({ ...outcome, actor_id: "1" }));
	const context = { db, act: { actorId: "1", actorClient: { move, manipulate, sense } } } as unknown as SpellkaveToolContext;
	const invocation = { host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal,
		world: { kind: "session" as const, connection: { url: "offline", db: "fixture", profile: undefined }, client: context } };
	const operations = createPlayerFacingOperations(context, { state: createPlayerToolState(context), toolCallId: () => "test" });
	const tools = createPlayerFacingTools(invocation);
	const operation = operations.find(operation => operation.name === name)!;
	const tool = tools.find(tool => tool.name === name)!;
	const client = { async invoke(toolName: string, args: unknown) {
		const selected = tools.find(row => row.name === toolName)!;
		return { id: 1, ok: true, result: await selected.execute("test", args as never) };
	} } satisfies PlayerSessionClient;
	const params: Record<string, string> = verb === "manipulate" ? { action_id: "demo/absorb", target: "Gold fleck" }
		: verb === "sense" ? { query_kind: "smell", visibility: "Local", target: "Shaded Shallow" } : { target: "Shaded Shallow" };
	if (test === "unknown") params.target = verb === "manipulate" ? "Secret fleck" : "Hidden Place";
	return { db, nodes, edges, params, operation, tool, invocation, tools, client, context, move, manipulate, sense,
		stale: () => { edges.splice(0); locations.splice(0); } };
}

for (const surface of ["TypeScript", "CLI", "MCP", "Pi"] as const) describe(`${surface} visible target addressing`, () => {
	for (const verb of ["move", "manipulate", "sense"] as const) {
		it.each(["success", "unknown", "ambiguous", "stale", "world refusal"] as const)(`${verb}: %s`, async test => {
			const f = fixture(verb, test);
			if (test === "stale") {
				// Prove the old scene offered the name, then remove it before the next invocation.
				await f.client.invoke("spellkave_scene", {});
				f.stale();
			}
			const success = test === "success";
			let details: unknown;
			if (surface === "TypeScript") {
				const outcome = await f.operation.run(f.params, f.invocation);
				expect(outcome.kind).toBe(success ? "ok" : "rejected");
				details = outcome.kind === "ok" ? outcome.value.details : outcome.kind === "rejected" ? outcome.result?.details : undefined;
			} else if (surface === "CLI") {
				const output = collect();
				const argv = Object.entries(f.params).flatMap(([key, value]) => [`--${key.replaceAll("_", "-")}`, value]);
				expect(await runCli(["--no-target", "--format", "json", "--actor", "1", verb, ...argv], output.io, undefined, undefined,
					{ openPlayerSession: async () => ({ invoke: (tool, args) => f.client.invoke(tool, args), close() {} }) })).toBe(success ? 0 : 2);
				details = JSON.parse(output.out[0]!).details;
			} else if (surface === "MCP") {
				const { reply } = await mcpRequest(() => createPlayerMcpServer(createSessionToolHandler(f.client), undefined, [f.tool.name]),
					"tools/call", { name: f.tool.name, arguments: f.params });
				expect(reply.error).toBeUndefined();
				details = (reply.result as { structuredContent: unknown }).structuredContent;
			} else {
				const registered = new Map<string, PiToolDefinition>();
				registerCallerPiTools({ registerTool: tool => { registered.set(tool.name, tool); }, setActiveTools() {} },
					{ tools: () => f.tools, close() {} }, { role: "PLAYER" }).refresh();
				expect(registered.get(f.tool.name)!.parameters).toBe(f.tool.parameters);
				details = (await registered.get(f.tool.name)!.execute("test", f.params)).details;
			}
			const dispatched = test === "success" || test === "world refusal";
			expect(f[verb]).toHaveBeenCalledTimes(dispatched ? 1 : 0);
			if (dispatched) {
				expect(details).toMatchObject({ receipt: { target_resolution: { status: "resolved", input: f.params.target,
					target: { reference: verb === "move" ? "1" : verb === "sense" ? "shallow" : "entity:2" } } } });
				if (verb === "sense") expect(f.sense).toHaveBeenCalledWith("smell:shallow", "Local");
			} else {
				expect(details).toMatchObject({ receipt: { outcome: "rejected", host_code: "malformed_args",
					target_resolution: { status: test === "ambiguous" ? "ambiguous" : "unknown", candidates: expect.any(Array) } } });
				expect(JSON.stringify((details as { receipt: { target_resolution: { candidates: unknown } } }).receipt.target_resolution.candidates)).not.toContain("Secret fleck");
			}
		});
	}
});

it("uses direction/name aliases for one exit once, but refuses direction/place collisions", () => {
	const f = fixture("move", "success");
	expect(resolveVisibleTarget(f.db, asEntityRef("1"), "move", " EAST ")).toMatchObject({ status: "resolved", target: { reference: "1", direction: "east" } });
	f.nodes[1]!.displayName = "east";
	// Direction and place name describe this same exit, so it remains unique.
	expect(resolveVisibleTarget(f.db, asEntityRef("1"), "move", "east").status).toBe("resolved");
	f.nodes[2]!.displayName = "east";
	f.edges.push({ edgeId: 2n, edgeKey: "pool-other", fromNodeId: "pool", toNodeId: "hidden" });
	expect(resolveVisibleTarget(f.db, asEntityRef("1"), "move", "east")).toMatchObject({ status: "ambiguous",
		candidates: [{ reference: "1" }, { reference: "2" }] });
});

it("discovers current and adjacent places in sense_context and orient", async () => {
	const f = fixture("sense", "success");
	const expected = [{ name: "Pool", reference: "pool" }, { name: "Shaded Shallow", reference: "shallow", direction: "east", edge_id: "1" }];
	expect((await f.client.invoke("spellkave_sense_context", {})).result.details).toMatchObject({ sense_context: { status: "ready", places: expected } });
	expect((await f.client.invoke("spellkave_orient", {})).result.details).toMatchObject({ view: { senseContext: { status: "ready", places: expected } } });
});

 it("resolves self and the current place, preserving typed raw attempts", async () => {
	const f = fixture("manipulate", "success");
	await f.tool.execute("self", { action_id: "demo/absorb", target: "self" } as never);
	expect(f.manipulate.mock.calls[0]?.[0]).toBe("entity:1");
	await f.tool.execute("place", { action_id: "demo/absorb", target: "Pool" } as never);
	expect(f.manipulate.mock.calls[1]?.[0]).toBe("place_node:pool");
	await f.tool.execute("raw", { action_id: "demo/absorb", target_ref: "entity:9" } as never);
	expect(f.manipulate.mock.calls[2]?.[0]).toBe("entity:9");
});

it.each([
	["move", { target: "east", edge_id: "1" }],
	["move", { target: "east", rev: "old", handle: "s:exit:1" }],
	["manipulate", { action_id: "demo/absorb" }],
	["manipulate", { action_id: "demo/absorb", target: "self", target_ref: "entity:1" }],
	["sense", { query_kind: "smell:shallow", visibility: "Local", target: "Shaded Shallow" }],
] as const)("refuses mixed or absent %s addressing without dispatch", async (verb, params) => {
	const f = fixture(verb, "success");
	expect((await f.tool.execute("conflict", params as never)).details).toMatchObject({ receipt: { host_code: "malformed_args", outcome: "rejected" } });
	expect(f[verb]).not.toHaveBeenCalled();
});
