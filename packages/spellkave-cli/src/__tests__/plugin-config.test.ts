import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Type } from "typebox";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { runCli } from "../cli.ts";
import { configValues, loadSkConfig, setConfigValue, unsetConfigValue } from "../config.ts";
import { pluginConfigRegistry } from "../plugin-config.ts";
import type { PluginSource } from "../plugins.ts";
import sample, { invocations, resetInvocations } from "./fixtures/config-plugin.ts";
import { collect } from "./helpers.ts";

let root: string, project: string, home: string;
let source: PluginSource & { load: ReturnType<typeof vi.fn> };
beforeEach(() => {
	root = mkdtempSync(join(tmpdir(), "sk-plugin-config-")); project = join(root, "repo"); home = join(root, "home");
	mkdirSync(join(project, ".git"), { recursive: true }); mkdirSync(join(project, ".spellkave")); mkdirSync(join(home, "config"), { recursive: true });
	vi.stubEnv("SPELLKAVE_HOME", home); vi.spyOn(process, "cwd").mockReturnValue(project);
	resetInvocations(); source = { entries: [{ package: sample.package, group: sample.root.name }], load: vi.fn(async () => ({ default: sample })) };
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); rmSync(root, { recursive: true, force: true }); });
const globalPath = () => join(home, "config", "config.toml");
const projectPath = () => join(project, ".spellkave", "config.toml");
async function invoke(args: string[], plugins: PluginSource = source) {
	const captured = collect();
	const code = await runCli(["--format", "jsonl", ...args], captured.io, undefined, undefined, { plugins });
	return { ...captured, code, json: () => captured.out.map(line => JSON.parse(line)) };
}

it("passes original Integer/union strings and global/project provenance through a native operation", async () => {
	writeFileSync(globalPath(), '[sample]\nbackend = "local"\ntimeout-ms = "100"\n');
	writeFileSync(projectPath(), '[sample]\ntimeout-ms = "2e2"\n');
	const delivered = await invoke(["sample", "read"]);
	expect(delivered.code).toBe(0);
	expect(delivered.json()[0].outcome.value).toEqual({ backend: { value: "local", source: "global" }, timeout: { value: "2e2", source: "project" } });
	expect(source.load).toHaveBeenCalledOnce(); expect(invocations).toBe(1);
});

it("writes and unsets declared keys without losing unrelated TOML; unset restores the next layer", async () => {
	writeFileSync(globalPath(), 'default_profile = "scout"\n[sample]\nbackend = "local"\nforeign = "keep"\n');
	expect((await invoke(["config", "set", "--project", "sample.backend", "pool"])).code).toBe(0);
	expect(readFileSync(projectPath(), "utf8")).toContain('backend = "pool"');
	expect((await invoke(["sample", "read"])).json()[0].outcome.value.backend).toEqual({ value: "pool", source: "project" });
	expect((await invoke(["config", "unset", "--project", "sample.backend"])).json()[0].removed).toBe(true);
	expect((await invoke(["sample", "read"])).json()[0].outcome.value.backend).toEqual({ value: "local", source: "global" });
	expect((await invoke(["config", "set", "--global", "sample.timeout-ms", "350"])).code).toBe(0);
	expect(readFileSync(globalPath(), "utf8")).toContain('default_profile = "scout"');
	expect(readFileSync(globalPath(), "utf8")).toContain('foreign = "keep"');
	expect((await invoke(["config", "unset", "--project", "sample.backend"])).json()[0].removed).toBe(false);
	expect(readFileSync(projectPath(), "utf8")).not.toContain("[sample]");
});

it("shows registered unset keys without inventing a value or applying a schema default", async () => {
	const registry = pluginConfigRegistry([sample]);
	const values = configValues(loadSkConfig({ SPELLKAVE_HOME: home }, project, registry));
	expect(values["sample.backend"]).toEqual({ value: undefined, source: "built-in" });
	const shown = (await invoke(["config", "show"])).json()[0].values;
	expect(shown.filter((row: { key: string }) => row.key.startsWith("sample."))).toEqual([
		{ key: "sample.backend", value: "none", source: "built-in" }, { key: "sample.timeout-ms", value: "none", source: "built-in" },
	]);
});

it.each([["list"], ["plugin", "list"], ["help", "sample"], ["help", "config"], ["config", "show"], ["sample", "read"]])("imports configured modules once for %j", async (...args) => {
	const delivered = await invoke(args);
	expect(delivered.code, delivered.out.join("\n")).toBe(0); expect(source.load).toHaveBeenCalledOnce();
	if (args.join(" ") === "help config") {
		const help = delivered.out.join("\n");
		expect(help).toContain("sample.backend — World backend (@example/config)");
		expect(help.indexOf("sample.backend")).toBeLessThan(help.indexOf("sample.timeout-ms"));
	}
});

it.each(['backend = "other"', 'timeout-ms = "1.5"', 'timeout-ms = "0"', 'timeout-ms = 100'])("rejects invalid stored value before invocation: %s", async row => {
	writeFileSync(projectPath(), `[sample]\n${row}\n`);
	const delivered = await invoke(["sample", "read"]);
	expect(delivered.code).toBe(1); expect(delivered.out.join("\n")).toContain("@example/config"); expect(invocations).toBe(0);
});

it("rejects an invalid set before writing", async () => {
	const original = '[sample]\nbackend = "local"\n'; writeFileSync(projectPath(), original);
	expect((await invoke(["config", "set", "--project", "sample.backend", "other"])).code).toBe(1);
	expect(readFileSync(projectPath(), "utf8")).toBe(original); expect(invocations).toBe(0);
});

it.each(["author.workspace", "author.dependencies.rules", "author.dependencies", "author.default_bundle", "author"])("refuses core collision %s", async name => {
	source.load.mockResolvedValue({ default: { ...sample, configKeys: [{ name, description: "Collision", schema: Type.String() }] } });
	const delivered = await invoke(["sample", "read"]);
	expect(delivered.code).toBe(1); expect(delivered.out.join("\n")).toContain("collides with core"); expect(invocations).toBe(0);
});

it.each(["sample.backend", "sample.backend.child", "sample"])("names both owners on duplicate/prefix key %s", async name => {
	const second = { ...sample, package: "@example/second", root: { ...sample.root, name: "second" }, configKeys: [{ name, description: "Duplicate", schema: Type.String() }] };
	source = { ...source, entries: [...source.entries, { package: second.package, group: second.root.name }] };
	source.load.mockImplementation(async (name: string) => ({ default: name === sample.package ? sample : second }));
	const delivered = await invoke(["config", "show"]);
	expect(delivered.code).toBe(1); expect(delivered.out.join("\n")).toContain("@example/config"); expect(delivered.out.join("\n")).toContain("@example/second"); expect(invocations).toBe(0);
});

it("reports missing imports before reading configuration, with the package named", async () => {
	writeFileSync(projectPath(), 'broken = "'); source.load.mockRejectedValue(new Error("module absent"));
	const delivered = await invoke(["config", "show"]);
	expect(delivered.code).toBe(1); expect(delivered.out.join("\n")).toContain("sk plugin @example/config: module absent"); expect(invocations).toBe(0);
});

it("rejects unsupported declaration kinds before operation side effects", async () => {
	source.load.mockResolvedValue({ default: { ...sample, configKeys: [{ name: "sample.object", description: "Object", schema: Type.Object({}) }] } });
	expect((await invoke(["sample", "read"])).code).toBe(1); expect(invocations).toBe(0);
});

it("preserves unloaded/undeclared TOML but never exposes or writes it as a declared setting", async () => {
	writeFileSync(globalPath(), '[sample]\nbackend = "local"\nforeign = "keep"\n');
	const unloaded: PluginSource = { entries: [], load: async () => { throw new Error("must not load"); } };
	const values = (await invoke(["config", "show"], unloaded)).json()[0].values;
	expect(values.some((row: { key: string }) => row.key.startsWith("sample."))).toBe(false);
	expect((await invoke(["config", "set", "--global", "sample.backend", "pool"], unloaded)).code).toBe(1);
	expect((await invoke(["config", "unset", "--global", "sample.foreign"])).code).toBe(1);
	expect(readFileSync(globalPath(), "utf8")).toContain('foreign = "keep"');
});

it.each(['[sample]\nbackend = "pool"\n', '[author]\nunknown = "value"\n'])("keeps tracked defaults dependency-only", async document => {
	writeFileSync(join(project, ".spellkave", "defaults.toml"), document);
	const delivered = await invoke(["sample", "read"]);
	expect(delivered.code).toBe(1); expect(delivered.out.join("\n")).toContain("tracked defaults may only set author.dependencies"); expect(invocations).toBe(0);
});

it("supports nested string paths and schema-valid empty strings without resolving paths", () => {
	const extra = { ...sample, configKeys: [{ name: "extra.nested.path", description: "Opaque string", schema: Type.String() }] };
	const registry = pluginConfigRegistry([extra]), config = loadSkConfig({ SPELLKAVE_HOME: home }, project, registry);
	setConfigValue("project", "extra.nested.path", "./data", config.paths, registry);
	expect(configValues(loadSkConfig({ SPELLKAVE_HOME: home }, project, registry))["extra.nested.path"]).toEqual({ value: "./data", source: "project" });
	setConfigValue("project", "extra.nested.path", "", config.paths, registry);
	expect(configValues(loadSkConfig({ SPELLKAVE_HOME: home }, project, registry))["extra.nested.path"]?.value).toBe("");
	expect(unsetConfigValue("project", "extra.nested.path", config.paths, registry).removed).toBe(true);
	expect(readFileSync(projectPath(), "utf8")).not.toContain("extra");
});


it("sorts declared help/show keys independently of declaration order", async () => {
	source.load.mockResolvedValue({ default: { ...sample, configKeys: [...sample.configKeys!].reverse() } });
	const keys = (await invoke(["config", "show"])).json()[0].values.filter((row: { key: string }) => row.key.startsWith("sample.")).map((row: { key: string }) => row.key);
	expect(keys).toEqual(["sample.backend", "sample.timeout-ms"]);
});

// These names are available only when an installed plugin declares their schema.
it.each(["dev.seed", "dev.backend", "dev.golden"])("requires a plugin declaration for former core key %s", async name => {
	const rejected = await invoke(["config", "set", "--project", name, "plugin-value"]);
	expect(rejected.code).toBe(1);
	expect(rejected.out.join("\n")).toContain("unknown key");
	const paths = loadSkConfig({ SPELLKAVE_HOME: home }, project).paths;
	expect(() => unsetConfigValue("project", name, paths)).toThrow(/unknown key/);
	source.load.mockResolvedValue({ default: { ...sample, configKeys: [{ name, description: "Plugin setting", schema: Type.String() }] } });
	expect((await invoke(["config", "set", "--project", name, "plugin-value"])).code).toBe(0);
	const registry = pluginConfigRegistry([{ ...sample, configKeys: [{ name, description: "Plugin setting", schema: Type.String() }] }]);
	const env = { SPELLKAVE_HOME: home, SPELLKAVE_DEV_SEED: "ignored", SPELLKAVE_DEV_BACKEND: "ignored" };
	expect(configValues(loadSkConfig(env, project, registry))[name]).toEqual({ value: "plugin-value", source: "project" });
	// Unloaded settings stay on disk but are not admitted as CLI config.
	expect(configValues(loadSkConfig(env, project))[name]).toBeUndefined();
});

it("validates stored plugin values once per layer and the proposed set value once", async () => {
	const contract = await import("@spellkave/cli-plugin");
	const validate = vi.spyOn(contract, "configValueMatchesSchema");
	writeFileSync(globalPath(), '[sample]\nbackend = "local"\n');
	writeFileSync(projectPath(), '[sample]\nbackend = "pool"\n');
	const shown = await invoke(["config", "show"]);
	expect(shown.code).toBe(0); expect(validate).toHaveBeenCalledTimes(2);
	expect(shown.json()[0].values).toContainEqual({ key: "sample.backend", value: "pool", source: "project" });
	validate.mockClear();
	expect((await invoke(["config", "set", "--project", "sample.backend", "local"])).code).toBe(0);
	expect(validate).toHaveBeenCalledTimes(3);
});
