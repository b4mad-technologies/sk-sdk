// Imported modules and a memory host keep version discovery and dispatch offline.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PLUGIN_CONTRACT_VERSION } from "@spellkave/cli-plugin";
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { EXIT_OK, EXIT_USAGE, runCli } from "../cli.ts";
import type { PluginSource } from "../plugins.ts";
import demo from "./fixtures/demo-plugin.ts";
import { collect } from "./helpers.ts";

let root: string;
beforeEach(() => {
	root = mkdtempSync(join(tmpdir(), "sk-plugin-version-"));
	vi.stubEnv("SPELLKAVE_HOME", join(root, "home"));
	vi.spyOn(process, "cwd").mockReturnValue(root);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); rmSync(root, { recursive: true, force: true }); });
function source(plugin: unknown) {
	return { entries: [{ package: demo.package, group: demo.root.name }], load: vi.fn(async () => ({ default: plugin })) };
}
async function invoke(plugins: PluginSource, argv: string[], format = "jsonl") {
	const io = collect({ stdoutColumns: 500 });
	const code = await runCli(["--format", format, ...argv], io.io, undefined, undefined, { plugins, host: createMemoryOperationHost({ cwd: root }) });
	return { ...io, code, records: () => io.out.map(line => JSON.parse(line)), text: io.out.join("\n") };
}

it("lists and executes a matching plugin without warnings and imports it once per invocation", async () => {
	const plugins = source(demo);
	const listed = await invoke(plugins, ["plugin", "list"]);
	expect(listed.code).toBe(EXIT_OK);
	expect(listed.records()[0]).toMatchObject({ contract_version: PLUGIN_CONTRACT_VERSION, cli_contract_version: PLUGIN_CONTRACT_VERSION });
	expect(listed.records()[0]).not.toHaveProperty("warning");
	expect(listed.err).toEqual([]);
	plugins.load.mockClear();
	const run = await invoke(plugins, ["demo", "hello", "--name", "kira"]);
	expect(run.code).toBe(EXIT_OK); expect(run.records()[0]).toMatchObject({ text: "hello kira" });
	expect(run.err).toEqual([]); expect(plugins.load).toHaveBeenCalledOnce();
});

it.each([PLUGIN_CONTRACT_VERSION - 1, PLUGIN_CONTRACT_VERSION + 1, "1", null])("lists incompatible stamp %s without validating its descriptor, then refuses only its commands", async version => {
	const operation = vi.fn();
	const plugin = { package: demo.package, contractVersion: version, root: { run: operation }, configKeys: "obsolete shape" };
	const plugins = source(plugin);
	const listed = await invoke(plugins, ["plugin", "list"]);
	expect(listed.code).toBe(EXIT_OK);
	expect(listed.records()[0]).toMatchObject({ kind: "plugin", package: demo.package, group: "demo", contract_version: version, cli_contract_version: PLUGIN_CONTRACT_VERSION });
	const warning = listed.records()[0].warning;
	expect(warning).toContain(`plugin contract version ${JSON.stringify(version)}`);
	expect(warning).toContain(`CLI contract version ${PLUGIN_CONTRACT_VERSION}`);
	expect(listed.records()[0]).not.toHaveProperty("verbs");
	const human = await invoke(plugins, ["plugin", "list"], "human");
	expect(human.code).toBe(EXIT_OK); expect(human.text).toContain(warning);
	for (const argv of [["demo", "hello", "--name", "kira"], ["help", "demo"], ["demo", "--help"]]) {
		const blocked = await invoke(plugins, argv);
		expect(blocked.code).toBe(EXIT_USAGE);
		expect(blocked.records()[0]).toMatchObject({ kind: "error", scope: "usage", message: warning });
		expect(blocked.text).not.toContain("obsolete shape");
	}
	expect(operation).not.toHaveBeenCalled();
	expect((await invoke(plugins, ["config", "show"])).code).toBe(EXIT_OK);
	expect((await invoke(plugins, ["help"])).code).toBe(EXIT_OK);
});

it("warns for an unstamped plugin in both list formats and on command stderr while preserving execution", async () => {
	const { contractVersion: _stamp, ...legacy } = demo;
	const plugins = source(legacy);
	const listed = await invoke(plugins, ["plugin", "list"]);
	expect(listed.code).toBe(EXIT_OK);
	expect(listed.records()[0]).toMatchObject({ contract_version: null, cli_contract_version: PLUGIN_CONTRACT_VERSION, verbs: [["demo", "hello"], ["demo", "notes", "read"]] });
	const warning = listed.records()[0].warning;
	expect(warning).toContain("plugin contract version is missing");
	expect(warning).toContain(`CLI contract version is ${PLUGIN_CONTRACT_VERSION}`);
	const human = await invoke(plugins, ["plugin", "list"], "human");
	expect(human.code).toBe(EXIT_OK); expect(human.text).toContain(warning);
	plugins.load.mockClear();
	const run = await invoke(plugins, ["demo", "hello", "kira"]);
	expect(run.code).toBe(EXIT_OK); expect(run.records()[0]).toMatchObject({ text: "hello kira" });
	expect(run.err).toEqual([`Warning: ${warning}`]); expect(plugins.load).toHaveBeenCalledOnce();
	expect((await invoke(plugins, ["config", "show"])).err).toEqual([]);
});

it("keeps compatible commands usable alongside a mismatched plugin", async () => {
	const plugins: PluginSource = {
		entries: [{ package: "@example/old", group: "old" }, { package: demo.package, group: "demo" }],
		load: async name => ({ default: name === demo.package ? demo : { contractVersion: PLUGIN_CONTRACT_VERSION + 1 } }),
	};
	const listed = await invoke(plugins, ["plugin", "list"]);
	expect(listed.code).toBe(EXIT_OK); expect(listed.records()).toHaveLength(2);
	expect(listed.records()[0]).toHaveProperty("warning"); expect(listed.records()[1]).not.toHaveProperty("warning");
	const run = await invoke(plugins, ["demo", "hello", "kira"]);
	expect(run.code).toBe(EXIT_OK); expect(run.err).toEqual([]);
	expect(run.records()[0]).toMatchObject({ text: "hello kira" });
});
