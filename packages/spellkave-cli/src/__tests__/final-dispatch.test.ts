import { afterEach, expect, it, vi } from "vitest";
import { Type } from "typebox";
import { previewRestore, restoreGrants } from "@spellkave/author-tools";
import { OperationError, defineOperation } from "@spellkave/tool-contracts/operation";
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import { defineGroup, operationVerb } from "@spellkave/cli-plugin";
import { runCli, type ConnectLive } from "../cli.ts";
import { projectCliFailure } from "../cli-errors.ts";
import { createRecordIo } from "../output.ts";
import { grantRestoreOperation, grantRestoreValue } from "../orchestration-operations.ts";
import { collect } from "./helpers.ts";

vi.mock("@spellkave/author-tools", async original => ({ ...await original<object>(), previewRestore: vi.fn(), restoreGrants: vi.fn() }));

function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done; }); return { promise, resolve }; }
const host = createMemoryOperationHost();
afterEach(() => vi.unstubAllEnvs());
function environment() {
	vi.stubEnv("SPELLKAVE_URL", "http://offline.invalid"); vi.stubEnv("SPELLKAVE_DB", "fixture");
	vi.stubEnv("SPELLKAVE_ACTOR", "hero"); vi.stubEnv("SPELLKAVE_CONNECT_TOKEN", "");
}

it.each(["scene", "spellkave_scene", "tool scene", "tool spellkave_scene"])("delegates %s to exactly one native PLAYER request and closes before stdout", async spelling => {
	environment(); const capture = collect(), closed = deferred<void>(), entered = deferred<void>();
	const invoke = vi.fn(async () => ({ id: 1, ok: true as const, result: { content: [{ type: "text" as const, text: "Complete" }], details: { ok: true } } }));
	const close = vi.fn(async () => { entered.resolve(); await closed.promise; });
	const result = runCli(["--format", "jsonl", ...spelling.split(" ")], capture.io, undefined, undefined, { host, openPlayerSession: async () => ({ invoke, close }) });
	await entered.promise; expect(capture.out).toEqual([]); closed.resolve(); expect(await result).toBe(0);
	expect(invoke).toHaveBeenCalledOnce(); expect(close).toHaveBeenCalledOnce(); expect(capture.out.map(line => JSON.parse(line).kind)).toEqual(["tool_result"]);
});

it.each(["pre-aborted", "acquisition", "body"] as const)("cancels PLAYER %s and disposes only its local attachment", async phase => {
	environment(); const controller = new AbortController(), entered = deferred<void>(), ready = deferred<void>(), capture = collect();
	let interrupt!: () => void; const unsubscribe = vi.fn(), close = vi.fn();
	const invoke = vi.fn(async (_tool: string, _params: unknown, signal: AbortSignal) => {
		entered.resolve(); await new Promise<void>(resolve => signal.addEventListener("abort", () => resolve(), { once: true }));
		throw new OperationError("aborted", "Cancelled");
	});
	const open = vi.fn(async () => { if (phase === "acquisition") { entered.resolve(); await ready.promise; } return { invoke, close }; });
	if (phase === "pre-aborted") controller.abort();
	const result = runCli(["--format", "json", "scene"], capture.io, undefined, undefined, { host, openPlayerSession: open,
		invocation: { signal: controller.signal, interrupts: { subscribe(listener) { interrupt = listener; return unsubscribe; } } } });
	if (phase !== "pre-aborted") { await entered.promise; interrupt(); ready.resolve(); }
	expect(await result).toBe(1); expect(unsubscribe).toHaveBeenCalledOnce();
	expect(close).toHaveBeenCalledTimes(phase === "pre-aborted" ? 0 : 1);
	if (phase !== "body") expect(invoke).not.toHaveBeenCalled();
});

it.each(["scene", "tool scene", "query", "tool query"])("invalid schema arguments for %s acquire no world", async spelling => {
	const capture = collect(), open = vi.fn(), connect = vi.fn();
	expect(await runCli(["--format", "json", ...spelling.split(" "), "--json", spelling.includes("query") ? '{"kind":17}' : '{"limit":"wrong"}'], capture.io, connect, undefined, { host, openPlayerSession: open })).toBe(1);
	expect(open).not.toHaveBeenCalled(); expect(connect).not.toHaveBeenCalled(); expect(capture.out.map(line => JSON.parse(line))[0]).toMatchObject({ kind: "error", scope: "usage" });
});

it.each([
	{ error: new OperationError("configuration", "Configuration detail"), scope: "usage" },
	{ error: new OperationError("connection", "Transport detail"), scope: "infra" },
	{ error: new Error("Unexpected detail"), scope: "infra" },
])("projects dispatch errors through the typed shared boundary: $scope", async ({ error, scope }) => {
	const capture = collect(); expect(await projectCliFailure(createRecordIo(capture.io, "jsonl"), error)).toBe(1);
	expect(capture.out.map(line => JSON.parse(line))).toEqual([{ kind: "error", scope, message: error.message }]);
});

it.each(["--unknown", "unknown-root", "tool", "tool unknown-tool", "plugin unknown", "events", "session unknown"])("parser route %s reports exit 1", async command => {
	const capture = collect(); expect(await runCli(["--format", "json", ...command.split(" ")], capture.io, undefined, undefined, { host })).toBe(1);
	expect(capture.out.map(line => JSON.parse(line))[0]).toMatchObject({ kind: "error", scope: "usage" });
});

it.each([
	{ kind: "ok", finding: false, fail: true, exit: 0 }, { kind: "ok", finding: true, fail: false, exit: 0 },
	{ kind: "ok", finding: true, fail: true, exit: 3 }, { kind: "rejected", finding: true, fail: true, exit: 2 },
] as const)("retains the single native exit policy $kind/$finding/$fail -> $exit", async test => {
	const run = vi.fn(async () => test.kind === "rejected" ? { kind: "rejected" as const, code: "refused" as const, message: "No" }
		: { kind: "ok" as const, value: "Complete", ...(test.finding ? { findings: [{ code: "difference", message: "Changed" }] } : {}) });
	const operation = defineOperation({ world: "none", name: "run", description: "Run", parameters: Type.Object({}), rejections: ["refused"], run });
	const plugin = { package: "@example/final", root: defineGroup({ name: "example", description: "Example", children: [operationVerb(operation, { failOnFindings: test.fail })] }) };
	const capture = collect();
	expect(await runCli(["--format", "json", "example", "run"], capture.io, undefined, undefined, { host, plugins: { entries: [{ package: plugin.package, group: "example" }], load: async () => ({ default: plugin }) } })).toBe(test.exit);
	expect(run).toHaveBeenCalledOnce();
});

it("grant artifact parse failures use a native per-call operation and never call grant effects", async () => {
	const local = createMemoryOperationHost({ files: { "/artifact.json": "broken JSON" } }), author = { workspace: { readToml: () => null, writeToml: () => "unused" } };
	await expect(grantRestoreOperation.run({ path: "/artifact.json", rebase: false, apply: false }, { host: local, config: {}, signal: new AbortController().signal,
		world: { kind: "per-call", connection: { url: "offline", db: "fixture", profile: undefined }, client: author } })).rejects.toMatchObject({ reason: "filesystem" });
	expect(grantRestoreValue({ kind: "rejected", code: "grant_restore_refused", message: "Refused", result: { ok: false } } as never)).toEqual({ ok: false });
});

it.each(["preview", "apply", "refused"] as const)("grant restore %s uses one caller grant, closes before rendering and preserves the value", async mode => {
	environment(); const path = "/artifact.json", capture = collect(), local = createMemoryOperationHost({ files: { [path]: '{"format":"supplied"}' } });
	const preview = { opaque: "prepared by the existing grant body" }; vi.mocked(previewRestore).mockResolvedValue(preview as never);
	const applied = mode === "refused" ? { ok: false as const, detail: "refused" } : { ok: true as const };
	vi.mocked(restoreGrants).mockResolvedValue(applied as never);
	const close = vi.fn(() => { expect(capture.out).toEqual([]); });
	const connect: ConnectLive = vi.fn(async () => ({ target: { kind: "live" as const, resolveRef: () => false, lookup: () => [], applyBatch: async () => ({ ok: true as const }) }, readsAsPublisher: false, connectedIdentity: "caller", close }));
	expect(await runCli(["--format", "jsonl", "grants", "restore", path, ...(mode === "preview" ? [] : ["--apply"])], capture.io, connect, undefined, { host: local })).toBe(mode === "refused" ? 2 : 0);
	expect(connect).toHaveBeenCalledOnce(); expect(close).toHaveBeenCalledOnce();
	expect(capture.out.map(line => JSON.parse(line))).toEqual([{ kind: "grants_restore", ...(mode === "preview" ? { ok: true, preview } : applied) }]);
});

it("pre-aborted grant restore acquires no connection", async () => {
	const controller = new AbortController(); controller.abort(); const connect = vi.fn(), capture = collect();
	expect(await runCli(["--format", "json", "grants", "restore", "/unused.json"], capture.io, connect, undefined, { host, invocation: { signal: controller.signal } })).toBe(1);
	expect(connect).not.toHaveBeenCalled();
});

it("retains PLAYER notices and pushes when local attachment cleanup fails", async () => {
	environment(); const capture = collect(), close = vi.fn(() => { throw new Error("local cleanup failed"); });
	const event = { kind: "xp_gained", amount: 1, new_value: 1, observed_at_tick: 1 }, notice = { kind: "world_reset" as const, text: "Reset" };
	expect(await runCli(["--format", "json", "scene"], capture.io, undefined, undefined, { host, openPlayerSession: async () => ({ close,
		invoke: async () => ({ id: 1, ok: true, result: { content: [], details: { ok: true } }, pushes: [event], notices: [notice] }) }) })).toBe(1);
	expect(close).toHaveBeenCalledOnce(); expect(capture.out.map(line => JSON.parse(line).kind)).toEqual(["notice", "error", "push"]);
});
