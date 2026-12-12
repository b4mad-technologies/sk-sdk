import { expect, it, vi } from "vitest";
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import { createConfigOperations, type ConfigManagementServices } from "../index.ts";
import { runCli } from "../cli.ts";
import { UsageError } from "../args.ts";
import { createRecordIo } from "../output.ts";
import { collect } from "./helpers.ts";

function services(): ConfigManagementServices {
	return {
		show: vi.fn(() => ({ values: [{ key: "output.format", value: "auto", source: "built-in" as const }], current_context: null })),
		paths: vi.fn(() => ({ paths: [{ scope: "project", path: "/project/config.toml", exists: false }] })),
		contexts: vi.fn(() => ({ current: null, contexts: [] })),
		useContext: vi.fn(name => ({ context: name, path: "/state/current_context" })),
		currentContext: vi.fn(() => ({ context: null })),
		view: vi.fn(() => ({ url: "offline", db: "test", source: "environment", profile: null, context: null, credential: "resolved" })),
		set: vi.fn((scope, key, value) => ({ scope, key, value, path: "/project/config.toml" })),
		unset: vi.fn((scope, key) => ({ scope, key, value: null, removed: false, path: "/project/config.toml" })),
	};
}
const context = { host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal };
const common = `Common changes:
  Use another bundle once:
    sk --target ./adventure/manifest.toml inspect

  Make that bundle the project default:
    sk config set --project author.target ./adventure/manifest.toml
    sk config set --project author.default-bundle kavemouth

  Override a dependency (this checkout's .spellkave/defaults.toml maps srd and dm):
    sk config set --project author.dependencies.srd ./rules/manifest.toml

  Choose a global output default:
    sk config set --global output.format text

  Find the files:
    sk config path`;

it("read-only operations return values and never call mutation ports", async () => {
	const source = services(), operations = createConfigOperations(source);
	for (const operation of [operations.show, operations.path, operations.contexts, operations.currentContext, operations.view]) {
		expect((await operation.run({}, context)).kind).toBe("ok"); expect(operation.world).toBe("none");
	}
	expect(source.set).not.toHaveBeenCalled(); expect(source.unset).not.toHaveBeenCalled(); expect(source.useContext).not.toHaveBeenCalled();
	const controller = new AbortController(); controller.abort(); vi.mocked(source.set).mockClear();
	await expect(operations.set.run({ scope: "project", key: "x", value: "y" }, { ...context, signal: controller.signal })).rejects.toMatchObject({ reason: "aborted" });
	expect(source.set).not.toHaveBeenCalled();
});

it.each(["human", "jsonl", "toon"] as const)("keeps configuration records, field order and hints in %s", async format => {
	const cases = [
		{ argv: ["show"], record: { kind: "config", values: [{ key: "output.format", value: "auto", source: "built-in" }], current_context: null }, hints: ["World connection: context none (details: sk config view)", common] },
		{ argv: ["path"], record: { kind: "config_paths", paths: [{ scope: "project", path: "/project/config.toml", exists: false }] }, hints: ["Next: run sk config set --project <key> <value> for repository defaults."] },
		{ argv: ["get-contexts"], record: { kind: "config_contexts", current: null, contexts: [] }, hints: ["No profiles yet. Configure one with `sk profile`."] },
		{ argv: ["current-context"], record: { kind: "config_current_context", context: null }, hints: ["No context set. Select one with sk config use-context <name>."] },
		{ argv: ["view"], record: { kind: "config_view", url: "offline", db: "test", source: "environment", profile: null, context: null, credential: "resolved" }, hints: [] },
		{ argv: ["use-context", "author"], record: { kind: "config_context_change", context: "author", path: "/state/current_context" }, hints: ["Next: run sk config view to see the connection the author path now uses."] },
		{ argv: ["set", "--project", "output.format", "human"], record: { kind: "config_change", scope: "project", key: "output.format", value: "human", path: "/project/config.toml" }, hints: ["Next: run sk config show to verify the effective value and source."] },
		{ argv: ["unset", "--project", "output.format"], record: { kind: "config_change", scope: "project", key: "output.format", value: null, removed: false, path: "/project/config.toml" }, hints: ["Next: run sk config show to verify the effective value and source."] },
	];
	for (const test of cases) {
		const actual = collect(), expected = collect(), sink = createRecordIo(expected.io, format);
		sink.record(test.record); for (const hint of test.hints) sink.hint(hint);
		expect(await runCli(["--format", format, "config", ...test.argv], actual.io, undefined, undefined, { configManagement: () => services() })).toBe(0);
		expect(actual.out).toEqual(expected.out); expect(actual.err).toEqual(expected.err);
	}
});

it("preserves usage refusal and prevents the mutation service on invalid input", async () => {
	const source = services(); vi.mocked(source.set).mockImplementation(() => { throw new UsageError("unknown key"); });
	const operations = createConfigOperations(source);
	await expect(operations.set.run({ scope: "project", key: "bad", value: "x" }, context)).rejects.toMatchObject({ reason: "configuration", message: "unknown key" });
	const io = collect();
	expect(await runCli(["--format", "jsonl", "config", "set", "--project", "bad", "x"], io.io, undefined, undefined, { configManagement: () => source })).toBe(1);
	expect(io.out.map(line => JSON.parse(line))).toEqual([{ kind: "error", scope: "usage", message: "unknown key" }]);
	vi.mocked(source.set).mockClear();
	await expect(operations.set.run({ scope: "invalid", key: "bad", value: "x" } as never, context)).rejects.toMatchObject({ toolName: "config-set" });
	expect(source.set).not.toHaveBeenCalled();
});


it("retains canonical typed service errors for native callers", async () => {
	const { ToolArgumentValidationError, ToolCapabilityUnavailableError } = await import("@spellkave/tool-contracts/operation");
	for (const error of [new ToolArgumentValidationError("config-set", [{ path: "/value", message: "invalid" }]), new ToolCapabilityUnavailableError("config-set", "files")]) {
		const source = services(); vi.mocked(source.set).mockImplementation(() => { throw error; });
		await expect(createConfigOperations(source).set.run({ scope: "project", key: "x", value: "y" }, context)).rejects.toBe(error);
		const io = collect();
		expect(await runCli(["--format", "json", "config", "set", "--project", "x", "y"], io.io, undefined, undefined, { configManagement: () => source })).toBe(1);
		expect(JSON.parse(io.out[0]!)).toMatchObject({ kind: "error", scope: error instanceof ToolArgumentValidationError ? "usage" : "infra" });
	}
});
