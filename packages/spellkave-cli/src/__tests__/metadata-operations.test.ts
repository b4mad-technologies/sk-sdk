import { afterEach, expect, it, vi } from "vitest";
import { Type } from "typebox";
import { defineOperation } from "@spellkave/tool-contracts/operation";
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import { defineGroup, operationVerb } from "@spellkave/cli-plugin";
import { createMetadataOperations, type MetadataServices } from "../index.ts";
import { cliReference, runCli } from "../cli.ts";
import * as config from "../config.ts";
import { createRecordIo } from "../output.ts";
import { collect } from "./helpers.ts";

const context = { host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal };
const plugins = { entries: [], load: vi.fn() };
function services(): MetadataServices {
	return {
		tools: vi.fn(() => [{ name: "example", facing: "author", available: true }]),
		plugins: vi.fn(() => [{ kind: "plugin", package: "@example/read-only", group: "example", verbs: [["example", "show"]] }]),
		help: vi.fn(path => [`Help ${path.join(" ")}`]), quickStart: vi.fn(async () => ({ lines: ["Current context:", "offline quick start"], record: { kind: "overview", areas: [] } })),
	};
}
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

it("returns read-only metadata values with no numeric result or output port", async () => {
	const ports = services(), operations = createMetadataOperations(ports);
	for (const operation of [operations.list, operations.pluginList, operations.quickStart]) {
		expect(operation.world).toBe("none"); expect(await operation.run({}, context)).toMatchObject({ kind: "ok", value: expect.any(Object) });
	}
	expect(await operations.help.run({ path: ["example"] }, context)).toEqual({ kind: "ok", value: { lines: ["Help example"] } });
	for (const port of Object.values(ports)) expect(port).toHaveBeenCalledOnce();
});

it.each([
	{ argv: [], port: "quickStart" }, { argv: ["list"], port: "tools" }, { argv: ["tools"], port: "tools" },
	{ argv: ["plugin", "list"], port: "plugins" }, { argv: ["help"], port: "help" },
	{ argv: ["help", "scene"], port: "help" }, { argv: ["scene", "--help"], port: "help" },
	{ argv: ["validate", "missing.toml", "--help"], port: "help" }, { argv: ["get", "entities", "--help"], port: "help" },
	{ argv: ["explore"], port: "help" }, { argv: ["explore", "help"], port: "help" },
	{ argv: ["explore", "search", "--help"], port: "help" },
] as const)("executes exactly one metadata read for $argv and no target command", async ({ argv, port }) => {
	const metadata = services(), capture = collect(), connect = vi.fn(), ensure = vi.fn(), host = createMemoryOperationHost();
	const run = vi.spyOn(host, "run"), provision = vi.fn();
	expect(await runCli(["--format", "json", ...argv], capture.io, connect, ensure, { host, plugins, metadataServices: metadata, openPlayerProvisioning: provision })).toBe(0);
	for (const [name, read] of Object.entries(metadata)) expect(read).toHaveBeenCalledTimes(name === port ? 1 : 0);
	expect(connect).not.toHaveBeenCalled(); expect(ensure).not.toHaveBeenCalled(); expect(run).not.toHaveBeenCalled(); expect(provision).not.toHaveBeenCalled();
	if (argv.length === 0) { expect(capture.out.map(line => JSON.parse(line))).toEqual([{ kind: "overview", areas: [] }]); expect(capture.err).toEqual([]); }
});

it.each(["human", "jsonl", "toon"] as const)("retains list records, hints and plain help stdout in %s", async format => {
	const metadata = services(), actual = collect(), expected = collect(), out = createRecordIo(expected.io, format);
	out.record({ kind: "tool_list", tools: metadata.tools() }); out.hint("Next: run sk help <tool> to see one tool's purpose and flags.");
	expect(await runCli(["--format", format, "tools"], actual.io, undefined, undefined, { plugins, metadataServices: metadata, host: context.host })).toBe(0);
	expect(actual.out).toEqual(expected.out);
	const help = collect();
	expect(await runCli(["--format", format, "help", "scene"], help.io, undefined, undefined, { plugins, metadataServices: metadata, host: context.host })).toBe(0);
	expect(help.out).toEqual(["Help scene"]); expect(help.err).toEqual([]);
});

it("plugin flag help executes only metadata and loads the module once", async () => {
	const execute = vi.fn(async () => ({ kind: "ok" as const, value: "unused" }));
	const operation = defineOperation({ world: "none", name: "show", description: "Read example", parameters: Type.Object({}), run: execute });
	const load = vi.fn(async () => ({ default: { package: "@example/metadata", root: defineGroup({ name: "example", description: "Example", children: [operationVerb(operation)] }) } }));
	const capture = collect();
	expect(await runCli(["--format", "json", "example", "show", "--help"], capture.io, undefined, undefined, { plugins: { entries: [{ package: "@example/metadata", group: "example" }], load }, host: context.host })).toBe(0);
	expect(capture.out.join("\n")).toContain("sk example show — Read example"); expect(execute).not.toHaveBeenCalled(); expect(load).toHaveBeenCalledOnce();
});

it("a pre-aborted metadata invocation reads nothing and restores interrupt subscription", async () => {
	const controller = new AbortController(); controller.abort(); const ports = services(), capture = collect(), unsubscribe = vi.fn();
	expect(await runCli(["--format", "json", "list"], capture.io, undefined, undefined, { plugins, metadataServices: ports, host: context.host,
		invocation: { signal: controller.signal, interrupts: { subscribe: () => unsubscribe } } })).toBe(1);
	for (const read of Object.values(ports)) expect(read).not.toHaveBeenCalled(); expect(unsubscribe).toHaveBeenCalledOnce();
});

it("quick-start cancellation reaches fake inventory requests without acquiring a daemon", async () => {
	let interrupt!: () => void, entered!: () => void; const ready = new Promise<void>(resolve => { entered = resolve; });
	const ensure = vi.fn(), capture = collect(), request = vi.fn((_socket: string, _op: string, signal: AbortSignal) => new Promise<never>((_resolve, reject) => {
		signal.addEventListener("abort", () => reject(signal.reason), { once: true }); entered();
	}));
	const result = runCli(["--format", "json", ], capture.io, undefined, ensure, { plugins, host: context.host,
		sessionManagement: { inventory: () => [{ hash: "a", socket: "/run/session-a.sock" }], request },
		invocation: { interrupts: { subscribe(listener) { interrupt = listener; return () => {}; } } } });
	await ready; expect(capture.out).toEqual([]); expect(capture.err).toEqual([]); interrupt();
	expect(await result).toBe(1); expect(ensure).not.toHaveBeenCalled(); expect(request).toHaveBeenCalledOnce();
	expect(capture.out.map(line => JSON.parse(line))).toEqual([{ kind: "error", scope: "infra", message: "Operation cancelled." }]);
});

it("static reference generation reads no user config or plugin manifest", () => {
	const expected = cliReference();
	const load = vi.spyOn(config, "loadSkConfig").mockImplementation(() => { throw new Error("must not read user configuration"); });
	vi.stubEnv("SPELLKAVE_PLUGIN_MANIFEST", "/missing/static-reference-plugin-manifest.json");
	vi.stubEnv("SPELLKAVE_HOME", "/missing/static-reference-config");
	expect(cliReference()).toEqual(expected); expect(load).not.toHaveBeenCalled();
});

it("unknown help topics use typed operation failure and preserve the usage record", async () => {
	const capture = collect();
	expect(await runCli(["--format", "json", "help", "unknown-topic"], capture.io, undefined, undefined, { plugins, host: context.host })).toBe(1);
	expect(capture.out.map(line => JSON.parse(line))).toEqual([{ kind: "error", scope: "usage", message: 'unknown tool "unknown-topic" — run `sk help` to browse commands.' }]);
});

it("quick-start orientation tolerates a failed inventory without acquiring a daemon", async () => {
	const capture = collect(), ensure = vi.fn(), request = vi.fn();
	expect(await runCli(["--format", "json", ], capture.io, undefined, ensure, { plugins, host: context.host,
		sessionManagement: { inventory() { throw new Error("unreadable runtime directory"); }, request } })).toBe(0);
	expect(capture.err).toEqual([]); expect(JSON.parse(capture.out.join("\n"))).toMatchObject({ kind: "overview", context: { player_sessions: [] } });
	expect(ensure).not.toHaveBeenCalled(); expect(request).not.toHaveBeenCalled();
});
