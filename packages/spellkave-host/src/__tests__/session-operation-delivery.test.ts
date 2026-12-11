// embedded-manifest: {"category":"exact_text_oracle","rationale":"A row-free schema header reaches the supplied baseline-refusal port without a server or manifest admission."}
// embedded-manifest: {"category":"schema_object_oracle","rationale":"A typed scratch entity shows removal through caller delivery without a Node capability."}
import { afterEach, expect, it, vi } from "vitest";
import { createPlayerFacingOperations, createDmExtensionOperations } from "@spellkave/play-tools";
import { createAuthorFacingOperations } from "@spellkave/author-tools";
import { getToolContract } from "@spellkave/tool-contracts";
import { defineTool, operationFromTool, projectRosterResult } from "@spellkave/tool-contracts/runtime";
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import type { OperationContext } from "@spellkave/tool-contracts/operation";
import { snapshotDbFromRows } from "@spellkave/world-client/testing";
import { renderSchemaManifest } from "@spellkave/world-manifest";
import { bindCallerOperations, type CallerOperationPorts } from "../authoring/session-operation-tools.ts";

vi.mock("@spellkave/play-tools", async original => ({ ...await original<object>(), createPlayerFacingOperations: vi.fn(), createDmExtensionOperations: vi.fn(), createPaceTimeOperations: vi.fn(() => []) }));
vi.mock("@spellkave/author-tools", async original => ({ ...await original<object>(), createAuthorFacingOperations: vi.fn(() => []) }));
vi.mock("../acting-context.ts", async original => ({ ...await original<object>(), createActingContextOperations: vi.fn(() => []) }));
afterEach(() => vi.clearAllMocks());
const result = { content: [{ type: "text" as const, text: "Original bytes" }, { type: "image" as const, data: "aW1hZ2U=", mimeType: "image/png" }], details: { ok: true, consequences: [{ kind: "consequence" }], extra: { retained: true } }, terminate: true, addedToolNames: ["added"] };
function fixture(body: (ctx: OperationContext<"session">, id: string) => Promise<typeof result>) {
	const ports = { player: { db: snapshotDbFromRows({}), act: { actorId: "1" } }, author: { workspace: { readToml: () => null, writeToml: () => "scratch" } }, pace: { connection: {} }, acting: { authority: () => ({}), selector: () => ({}) } } as unknown as CallerOperationPorts;
	const invocation = { host: createMemoryOperationHost(), config: { fixture: { value: "supplied", source: "test" } }, signal: new AbortController().signal, progress: vi.fn() };
	vi.mocked(createDmExtensionOperations).mockReturnValue([]);
	vi.mocked(createPlayerFacingOperations).mockImplementation((context, options) => {
		const contract = getToolContract("spellkave_self_summary");
		const definition = defineTool({ contract: contract.name, schema: contract.parameters,
			run: async (ctx: OperationContext<"session">, _params, id) => body(ctx, id) });
		return [operationFromTool(definition, {
			world: "session", ports: ctx => ({ context: ctx, capabilities: {} }),
			toolCallId: options.toolCallId, outcome: projectRosterResult,
		})] as ReturnType<typeof createPlayerFacingOperations>;
	});
	const tools = bindCallerOperations(ports, { url: "offline", db: "fixture", profile: undefined }, invocation);
	return { ports, invocation, tool: tools[0]! };
}

it.each([true, false])("retains the complete result on native delivery (accepted %s)", async accepted => {
	const raw = { ...result, details: { ...result.details, ok: accepted } };
	const f = fixture(async (ctx, id) => {
		expect(id).toBe("supplied-id"); expect(ctx.host).toBe(f.invocation.host); expect(ctx.config).toBe(f.invocation.config);
		expect(ctx.world.client).toBe(f.ports.player); expect(ctx.world.kind).toBe("session");
		ctx.progress?.({ message: "Progress" }); return raw;
	});
	expect(await f.tool.execute("supplied-id", {})).toBe(raw);
	expect(f.invocation.progress).toHaveBeenCalledWith({ message: "Progress" });
	const playerOptions = vi.mocked(createPlayerFacingOperations).mock.calls[0]![1];
	expect(vi.mocked(createDmExtensionOperations).mock.calls[0]![1].state).toBe(playerOptions.state);
	expect(createPlayerFacingOperations).toHaveBeenCalledOnce(); expect(createDmExtensionOperations).toHaveBeenCalledOnce();
});

it("uses invocation-local IDs while two calls overlap", async () => {
	let finish!: () => void;
	const release = new Promise<void>(resolve => { finish = resolve; });
	const seen: string[] = [];
	const f = fixture(async (_ctx, id) => { seen.push(id); if (id === "first") await release; return result; });
	const first = f.tool.execute("first", {}), second = f.tool.execute("second", {});
	await second; finish(); await first;
	expect(seen).toEqual(["first", "second"]); expect(createPlayerFacingOperations).toHaveBeenCalledOnce();
});

it("propagates supplied infrastructure errors without converting them into rejections", async () => {
	const error = new Error("Supplied transport failure"), f = fixture(async () => { throw error; });
	await expect(f.tool.execute("failure", {})).rejects.toBe(error);
});

it("unwraps native AUTHOR usage errors back into the complete agent result", async () => {
	const raw = { ...result, details: { ok: false, code: "usage", message: "Supplied usage refusal" } };
	const f = fixture(async () => result);
	const actual = await vi.importActual<typeof import("@spellkave/author-tools")>("@spellkave/author-tools");
	vi.mocked(createAuthorFacingOperations).mockImplementation(actual.createAuthorFacingOperations);
	f.ports.author.readInstance = { get: () => raw.details, describe: () => raw.details } as never;
	const tools = bindCallerOperations(f.ports, { url: "offline", db: "fixture", profile: undefined }, f.invocation);
	const tool = tools.find(tool => tool.name === "spellkave_get")!;
	const value = await tool.execute("usage", { kind: "entities" });
	expect(value.details).toBe(raw.details);
	expect(value.content).toEqual([{ type: "text", text: JSON.stringify(raw.details) }]);
});

it("returns a structured native baseline refusal through the unchanged daemon response envelope", async () => {
	const actual = await vi.importActual<typeof import("@spellkave/author-tools")>("@spellkave/author-tools");
	vi.mocked(createAuthorFacingOperations).mockImplementation(actual.createAuthorFacingOperations);
	const f = fixture(async () => result);
	const error = Object.assign(new Error("Publisher baseline access required"), { code: "baseline_unavailable" });
	f.ports.author.target = { kind: "live", resolveRef: () => false, lookup: () => [], applyBatch: async () => { throw error; } };
	const tools = bindCallerOperations(f.ports, { url: "offline", db: "fixture", profile: undefined }, f.invocation);
	const { SessionDispatcher } = await import("../node/daemon.ts");
	const dispatcher = new SessionDispatcher({ binding: { url: "offline", db: "fixture", actorId: "1", identity: "mine" }, tools });
	const response = await dispatcher.handle({ id: 1, op: "invoke", tool: "spellkave_apply_manifest_delta", args: { toml: 'schema_version = "1.0.0"\n' } });
	expect(response).toEqual({ id: 1, ok: true, result: { content: [{ type: "text", text: error.message }], details: { ok: false, code: "baseline_unavailable", message: error.message } } });
});

it("removes a scratch-only entity through caller delivery, which supplies no Node capability", async () => {
	const actual = await vi.importActual<typeof import("@spellkave/author-tools")>("@spellkave/author-tools");
	vi.mocked(createAuthorFacingOperations).mockImplementation(actual.createAuthorFacingOperations);
	const f = fixture(async () => result);
	let scratch: string | null = renderSchemaManifest({
		schema_version: "1.0.0",
		entities: [{ entity_key: "v/torch", bundle_id: "v", name: "Torch", kind: "item", place_node_id: "" }],
		entity_tag: [{ entity_key: "v/torch", tag: "v.lit", bundle_id: "v" }],
	} as never);
	f.ports.author.workspace = { readToml: () => scratch, writeToml: next => { scratch = next; return "scratch"; } };
	f.ports.author.target = { kind: "live", resolveRef: () => false, lookup: () => [], applyBatch: async () => { throw new Error("no world write"); } };
	const tools = bindCallerOperations(f.ports, { url: "offline", db: "fixture", profile: undefined }, f.invocation);
	const tool = tools.find(tool => tool.name === "spellkave_remove_entity")!;
	const removed = (await tool.execute("remove", { entity_key: "v/torch" })).details;
	expect(removed).toMatchObject({
		ok: true, target: "scratch", sent: false, removed: { root: {}, workspace: { entities: 1, entity_tag: 1 } },
	});
	expect(scratch).not.toContain("v/torch");
	expect((await tool.execute("again", { entity_key: "v/torch" })).details).toMatchObject({ ok: false });
});

// MCP and Pi caller sessions reach AUTHOR tools through the session daemon.
// World API explain answers and schema answers come from the tool layer and
// cross the daemon unchanged.
it.each([
	["spellkave_explain", { kind: "table", id: "entity" }],
	["spellkave_explain", { kind: "view", id: "place_node" }],
	["spellkave_explain", { kind: "reducer", id: "r_manipulate" }],
	["spellkave_explain", { kind: "reducer", id: "manipulate" }],
	["spellkave_explain", { kind: "reducer", id: "r_apply_bundle_scoped", full: true }],
	["spellkave_query", { schema: true, kind: "entities,actors" }],
	["spellkave_query", { schema: true, kind: "entities,entitis" }],
])("daemon delivery of %s %j equals the tool's own answer", async (tool, args) => {
	const actual = await vi.importActual<typeof import("@spellkave/author-tools")>("@spellkave/author-tools");
	vi.mocked(createAuthorFacingOperations).mockImplementation(actual.createAuthorFacingOperations);
	const f = fixture(async () => result);
	const tools = bindCallerOperations(f.ports, { url: "offline", db: "fixture", profile: undefined }, f.invocation);
	const { SessionDispatcher } = await import("../node/daemon.ts");
	const dispatcher = new SessionDispatcher({ binding: { url: "offline", db: "fixture", actorId: "1", identity: "mine" }, tools });
	const response = await dispatcher.handle({ id: 1, op: "invoke", tool, args });
	const direct = await actual.createAuthorFacingBoundTools(f.ports.author, f.invocation).find(t => t.name === tool)!.execute("direct", args as never) as { content: unknown; details: unknown };
	expect(response).toEqual({ id: 1, ok: true, result: { content: direct.content, details: direct.details } });
});
