// embedded-manifest: {"category":"exact_text_oracle","rationale":"A minimal row-free scratch manifest verifies invocation-local persistence without a server."}
import { expect, it, vi } from "vitest";
import { AUTHOR_TOOL_NAMES } from "@spellkave/tool-contracts";
import { OperationError, type OperationContext } from "@spellkave/tool-contracts/operation";
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import { inspectManifest } from "@spellkave/world-manifest";
import { createAuthorFacingOperations, createAuthorFacingBoundTools, authorFacingToolDefinitions, type AuthorToolContext, type AuthorTarget } from "../index.ts";
import { createAuthorFacingOperations as browserOperations } from "../browser.ts";

const initial = '#:schema https://spellkave.dev/schema/world-manifest-1.0.0.json\nschema_version = "1.0.0"\n[metadata]\nprofile = "srd"\n';
function fixture() {
	const host = createMemoryOperationHost({ files: { scratch: initial } });
	const write = vi.fn((toml: string) => { host.writeFile("scratch", toml); return "scratch"; });
	const author: AuthorToolContext = { workspace: { readToml: () => host.readFile("scratch"), writeToml: write } };
	const context: OperationContext = { host, config: { fixture: { value: "supplied", source: "test" } }, signal: new AbortController().signal };
	return { host, write, author, context };
}
function find<W extends "none" | "per-call", Client>(operations: ReturnType<typeof createAuthorFacingOperations<W, Client>>, name: string) {
	const operation = operations.find(candidate => candidate.name === name);
	if (!operation) throw new Error(`Missing operation ${name}`);
	return operation;
}
const connection = { url: "offline", db: "fixture", profile: undefined };

it.each(["none", "per-call"] as const)("derives all 52 AUTHOR operations in canonical order for %s", world => {
	const { author, context: invocation } = fixture();
	const context = vi.fn(() => author), capabilities = vi.fn(() => ({})), toolCallId = vi.fn(() => "test");
	const operations = createAuthorFacingOperations({ world, context, capabilities, toolCallId });
	const bound = createAuthorFacingBoundTools(author, invocation);
	expect(operations).toHaveLength(52);
	expect(new Set(operations.map(operation => operation.name)).size).toBe(52);
	expect(operations.map(operation => operation.name)).toEqual(AUTHOR_TOOL_NAMES);
	expect(bound.map(tool => tool.name)).toEqual(operations.map(operation => operation.name));
	operations.forEach((operation, index) => {
		const definition = authorFacingToolDefinitions[index]!;
		expect(operation.world).toBe(world);
		expect(operation.roster).toBe(definition);
		expect(operation.name).toBe(definition.name);
		expect(operation.description).toBe(definition.description);
		expect(operation.parameters).toBe(definition.parameters);
		expect(bound[index]!.parameters).toBe(operation.parameters);
		expect(operation.roster.roles).toEqual(bound[index]!.roles);
		expect(operation.roster.cli).toBe(definition.cli);
		expect(operation.roster.cli?.positionals).toEqual(bound[index]!.cli?.positionals);
		expect(operation.roster.cli?.examples).toEqual(bound[index]!.cli?.examples);
	});
	expect(context).not.toHaveBeenCalled(); expect(capabilities).not.toHaveBeenCalled(); expect(toolCallId).not.toHaveBeenCalled();
	expect(browserOperations).toBe(createAuthorFacingOperations);
	if (false) {
		// @ts-expect-error AUTHOR execution never takes a held PLAYER session
		createAuthorFacingOperations({ world: "session", context, toolCallId });
	}
});

it("uses explicit host/config/signal and writes only the invocation's fake workspace", async () => {
	const h = fixture();
	const context = vi.fn((ctx: OperationContext) => {
		expect(ctx.host).toBe(h.host); expect(ctx.config).toBe(h.context.config); expect(ctx.signal).toBe(h.context.signal);
		expect("world" in ctx).toBe(false);
		return h.author;
	});
	const toolCallId = vi.fn(() => "supplied-call");
	const operation = find(createAuthorFacingOperations({ world: "none", context, toolCallId }), "spellkave_set_metadata");
	const outcome = await operation.run({ target: "manifest", key: "editor", value: { note: "supplied" } }, h.context);
	expect(outcome.kind).toBe("ok"); expect(h.write).toHaveBeenCalledOnce();
	expect(inspectManifest(h.host.readFile("scratch")!).manifest).toMatchObject({ metadata: { profile: "srd", editor: { note: "supplied" } } });
	expect(context).toHaveBeenCalledOnce(); expect(toolCallId).toHaveBeenCalledOnce();
	expect(h.host.files.size).toBe(1);
});

it("projects real tool rejection content/details losslessly and does not persist it", async () => {
	const h = fixture();
	const operation = find(createAuthorFacingOperations({ world: "none", context: () => h.author, toolCallId: () => "test" }), "spellkave_set_metadata");
	const params = { target: "manifest" as const, key: "profile", value: { invalid: true } };
	const outcome = await operation.run(params, h.context);
	if (outcome.kind !== "rejected") throw new Error("Expected rejected metadata");
	const bound = createAuthorFacingBoundTools(h.author, h.context).find(tool => tool.name === operation.name)!;
	expect(outcome.result).toEqual(await bound.execute("test", params));
	expect(outcome.result.content[0]).toMatchObject({ type: "text" });
	expect(outcome.result.details).toMatchObject({ ok: false });
	expect(h.write).not.toHaveBeenCalled(); expect(h.host.readFile("scratch")).toBe(initial);
});

it("checks arguments and pre-aborted invocations before resolving any AUTHOR ports", async () => {
	const h = fixture(), context = vi.fn(() => h.author), capabilities = vi.fn(() => ({})), toolCallId = vi.fn(() => "test");
	const operation = find(createAuthorFacingOperations({ world: "none", context, capabilities, toolCallId }), "spellkave_set_metadata");
	await expect(operation.run({ target: "manifest", key: 7 }, h.context)).rejects.toMatchObject({ name: "ToolArgumentValidationError" });
	await expect(operation.run({}, { ...h.context, signal: AbortSignal.abort() })).rejects.toMatchObject({ reason: "aborted" });
	expect(context).not.toHaveBeenCalled(); expect(capabilities).not.toHaveBeenCalled(); expect(toolCallId).not.toHaveBeenCalled(); expect(h.write).not.toHaveBeenCalled();
});

it("requires a per-call grant and resolves each caller's context anew", async () => {
	const h = fixture();
	const alice = { ok: true as const, kind: "entities", bundle: "fixture", tick: "1", labels: ["authored_entities_only"] as const, row: { entity_key: "alice" } };
	const bob = { ok: true as const, kind: "entities", bundle: "fixture", tick: "1", labels: ["authored_entities_only"] as const, row: { entity_key: "bob" } };
	const client = (answer: typeof alice): AuthorToolContext => ({ ...h.author, readInstance: { get: () => answer, describe() { throw new Error("unused"); } } });
	const context = vi.fn((ctx: OperationContext<"per-call", AuthorToolContext>) => ctx.world.client);
	const operation = find(createAuthorFacingOperations({ world: "per-call", context, toolCallId: () => "test" }), "spellkave_get");
	await expect(operation.run({ kind: "entities", key: "fixture" }, h.context as never)).rejects.toMatchObject({ capability: "world" });
	await expect(operation.run({ kind: "entities" }, { ...h.context, world: { kind: "session", connection, client: client(alice) } } as never)).rejects.toMatchObject({ capability: "world" });
	expect(context).not.toHaveBeenCalled();
	for (const answer of [alice, bob]) {
		const outcome = await operation.run({ kind: "entities", key: "fixture" }, { ...h.context, world: { kind: "per-call", connection, client: client(answer) } });
		if (outcome.kind !== "ok") throw new Error("Expected supplied answer");
		expect(outcome.value.details).toBe(answer);
		expect(outcome.value.content[0]).toEqual({ type: "text", text: JSON.stringify(answer) });
	}
	expect(context).toHaveBeenCalledTimes(2);
});

it("keeps absent Node and connected ports unavailable", async () => {
	const h = fixture(), capabilities = vi.fn(() => ({}));
	const operations = createAuthorFacingOperations({ world: "per-call", context: () => h.author, capabilities, toolCallId: () => "test" });
	const ctx = { ...h.context, world: { kind: "per-call" as const, connection, client: {} } };
	await expect(find(operations, "spellkave_export").run({ bundle: "fixture" }, ctx)).rejects.toMatchObject({ capability: "node" });
	await expect(find(operations, "spellkave_apply_manifest_delta").run({ toml: initial }, ctx)).rejects.toThrow("not connected");
	expect(capabilities).toHaveBeenCalledTimes(2);
	expect(h.write).not.toHaveBeenCalled();
});

it.each(["local", "live"] as const)("uses the explicit %s target and preserves its declared rejection", async kind => {
	const h = fixture(), applyBatch = vi.fn(async () => ({ ok: false, detail: "Explicit refusal" }));
	const target: AuthorTarget = { kind, resolveRef: () => false, lookup: () => [], applyBatch };
	if (kind === "local") {
		const operation = find(createAuthorFacingOperations({ world: "none", context: () => ({ ...h.author, target }), toolCallId: () => "local" }), "spellkave_apply_manifest_delta");
		expect(await operation.run({ toml: initial }, h.context)).toMatchObject({ kind: "rejected", result: { details: { ok: false, target: "local" } } });
	} else {
		const operation = find(createAuthorFacingOperations<"per-call", AuthorToolContext>({ world: "per-call", context: ctx => ctx.world.client, toolCallId: () => "live" }), "spellkave_apply_manifest_delta");
		expect(await operation.run({ toml: initial }, { ...h.context, world: { kind: "per-call", connection, client: { ...h.author, target } } })).toMatchObject({ kind: "rejected", result: { details: { ok: false, target: "live" } } });
	}
	expect(applyBatch).toHaveBeenCalledExactlyOnceWith(initial); expect(h.write).not.toHaveBeenCalled();
});

it("propagates typed infrastructure failures from supplied target ports unchanged", async () => {
	const h = fixture(), error = new OperationError("connection", "Supplied transport failed");
	const applyBatch = vi.fn(async () => { throw error; });
	const target: AuthorTarget = { kind: "live", resolveRef: () => false, lookup: () => [], applyBatch };
	const operation = find(createAuthorFacingOperations<"per-call", AuthorToolContext>({ world: "per-call", context: ctx => ctx.world.client, toolCallId: () => "test" }), "spellkave_apply_manifest_delta");
	await expect(operation.run({ toml: initial }, { ...h.context, world: { kind: "per-call", connection, client: { ...h.author, target } } })).rejects.toBe(error);
	expect(applyBatch).toHaveBeenCalledOnce(); expect(h.write).not.toHaveBeenCalled();
});

it("projects structured baseline refusals but propagates prefix-only errors", async () => {
	const h = fixture();
	let error = Object.assign(new Error("Publisher baseline access required"), { code: "baseline_unavailable" });
	const target: AuthorTarget = { kind: "live", resolveRef: () => false, lookup: () => [], applyBatch: async () => { throw error; } };
	const operation = find(createAuthorFacingOperations({ world: "none", context: () => ({ ...h.author, target }), toolCallId: () => "test" }), "spellkave_apply_manifest_delta");
	expect(await operation.run({ toml: initial }, h.context)).toMatchObject({ kind: "rejected", result: { content: [{ type: "text", text: error.message }], details: { ok: false, code: "baseline_unavailable", message: error.message } } });
	error = Object.assign(new Error("baseline_unavailable: prose alone"), { code: "unclassified" });
	await expect(operation.run({ toml: initial }, h.context)).rejects.toBe(error);
});
