// Manifest registration and discovery use temporary config trees only; no server or subprocess.
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { PLUGIN_CONTRACT_VERSION } from "@spellkave/cli-plugin";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { EXIT_OK, EXIT_USAGE, runCli } from "../cli.ts";
import { UsageError } from "../args.ts";
import { configRows, loadSkConfig, resolveSkConfigPaths, setConfigValue, unsetConfigValue } from "../config.ts";
import { defaultPluginSource, cachePluginSource } from "../plugins.ts";
import { pluginConfigRegistry } from "../plugin-config.ts";
import demo from "./fixtures/demo-plugin.ts";
import { collect } from "./helpers.ts";

let root: string, project: string, home: string;
const originalCwd = process.cwd();
beforeEach(() => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "sk-manifest-")));
	project = join(root, "repo"); home = join(root, "home");
	mkdirSync(join(project, ".git"), { recursive: true });
	mkdirSync(join(project, "nested"));
	vi.stubEnv("SPELLKAVE_HOME", home);
	vi.stubEnv("SPELLKAVE_PLUGIN_MANIFEST", "");
	process.chdir(join(project, "nested"));
});
afterEach(() => {
	process.chdir(originalCwd); vi.unstubAllEnvs(); vi.restoreAllMocks();
	rmSync(root, { recursive: true, force: true });
});
function manifest(path: string) {
	mkdirSync(dirname(path), { recursive: true });
	writeFileSync(path, '{"sk":{"plugins":[]}}');
	return path;
}
function register(scope: "global" | "project", value: string) {
	return setConfigValue(scope, "plugins.manifest", value, resolveSkConfigPaths());
}
async function invoke(...argv: string[]) {
	const io = collect({ stdoutColumns: 500 });
	const code = await runCli(["--format", "json", ...argv], io.io);
	return { code, text: io.out.join("\n"), records: () => io.out.map(line => JSON.parse(line)) };
}

it("selects environment over project over global over builtin and preserves empty env fallback", () => {
	const builtin = defaultPluginSource().manifest!;
	expect(builtin).toMatchObject({ source: "built-in", value: fileURLToPath(new URL("../../package.json", import.meta.url)) });
	const globalPath = manifest(join(home, "config", "plugins", "package.json"));
	register("global", "plugins/package.json");
	expect(defaultPluginSource().manifest).toMatchObject({ source: "global", value: globalPath });
	const projectPath = manifest(join(project, "plugins", "package.json"));
	register("project", "plugins/package.json");
	expect(defaultPluginSource().manifest).toMatchObject({ source: "project", value: projectPath });
	const envPath = manifest(resolve("env-package.json"));
	vi.stubEnv("SPELLKAVE_PLUGIN_MANIFEST", "env-package.json");
	expect(defaultPluginSource().manifest).toMatchObject({ source: "environment", value: envPath });
	expect(loadSkConfig().manifest).toEqual(defaultPluginSource().manifest);
	vi.stubEnv("SPELLKAVE_PLUGIN_MANIFEST", "");
	expect(defaultPluginSource().manifest?.source).toBe("project");
	unsetConfigValue("project", "plugins.manifest", resolveSkConfigPaths());
	expect(defaultPluginSource().manifest?.source).toBe("global");
	unsetConfigValue("global", "plugins.manifest", resolveSkConfigPaths());
	expect(defaultPluginSource().manifest).toEqual(builtin);
});

it.each(["project", "global"] as const)("accepts absolute %s paths and rejects literal tilde in set and stored config", scope => {
	const path = manifest(join(root, "package.json"));
	const configPath = register(scope, path);
	expect(defaultPluginSource().manifest).toMatchObject({ source: scope, value: path });
	expect(() => register(scope, "~/package.json")).toThrow(/plugins.manifest: literal ~ paths are not expanded/);
	writeFileSync(configPath, '[plugins]\nmanifest = "~/package.json"\n');
	expect(() => defaultPluginSource()).toThrow(`${scope} config ${configPath}: plugins.manifest "~/package.json": literal ~ paths are not expanded`);
	vi.stubEnv("SPELLKAVE_PLUGIN_MANIFEST", path);
	expect(defaultPluginSource().manifest?.source).toBe("environment");
	expect(loadSkConfig().manifest.source).toBe("environment");
});

it.each(["project", "global"] as const)("reports missing and unreadable %s manifests as usage errors with origin and path", async scope => {
	const path = join(root, "missing.json"); register(scope, path);
	for (const unreadable of [false, true]) {
		if (unreadable) mkdirSync(path); // A directory cannot be read as a manifest, even when running as root.
		expect(() => defaultPluginSource()).toThrow(UsageError);
		expect(() => defaultPluginSource()).toThrow(`plugins.manifest from ${scope} config: cannot read manifest ${path}:`);
		const result = await invoke("--format", "jsonl", "plugin", "list");
		expect(result.code).toBe(EXIT_USAGE);
		expect(result.records()[0]).toMatchObject({ kind: "error", scope: "usage" });
		expect(result.text).toContain(path);
	}
	const override = manifest(join(root, "override.json"));
	vi.stubEnv("SPELLKAVE_PLUGIN_MANIFEST", override);
	expect(defaultPluginSource().entries).toEqual([]);
});

it("keeps environment relative paths, literal tilde handling and read errors unchanged", () => {
	const path = manifest(resolve("~", "package.json"));
	vi.stubEnv("SPELLKAVE_PLUGIN_MANIFEST", "~/package.json");
	expect(defaultPluginSource().manifest?.value).toBe(path);
	vi.stubEnv("SPELLKAVE_PLUGIN_MANIFEST", "missing.json");
	expect(() => defaultPluginSource()).toThrow(/ENOENT/);
	try { defaultPluginSource(); } catch (error) { expect(error).not.toBeInstanceOf(UsageError); }
});

it.each(["built-in", "global", "project", "environment"])("reports %s source and resolved path in config show and plugin list, including empty manifests", async source => {
	const path = manifest(join(root, "empty.json"));
	if (source === "global" || source === "project") register(source, path);
	if (source === "environment") vi.stubEnv("SPELLKAVE_PLUGIN_MANIFEST", path);
	const effective = defaultPluginSource().manifest!;
	expect(effective.source).toBe(source);
	expect(cachePluginSource(defaultPluginSource()).manifest).toEqual(effective);
	expect(configRows(loadSkConfig())).toContainEqual({ key: "plugins.manifest", value: effective.value, source });
	const shown = await invoke("--format", "jsonl", "config", "show");
	expect(shown.code).toBe(EXIT_OK);
	expect(shown.records()[0].values).toContainEqual({ key: "plugins.manifest", value: effective.value, source });
	const listed = await invoke("--format", "jsonl", "plugin", "list");
	expect(listed.code).toBe(EXIT_OK);
	expect(listed.records()).toEqual([{ kind: "plugin_manifest", path: effective.value, source }]);
	for (const command of [["plugin", "list"], ["config", "show"]]) {
		const human = await invoke("--format", "human", ...command);
		expect(human.code).toBe(EXIT_OK); expect(human.text).toContain(effective.value); expect(human.text).toContain(source);
	}
});

it("registers through config set and resolves modules relative to the selected manifest", async () => {
	const path = manifest(join(root, "workspace", "package.json"));
	const result = await invoke("--format", "jsonl", "config", "set", "--global", "plugins.manifest", path);
	expect(result.code).toBe(EXIT_OK);
	const moduleDir = join(dirname(path), "node_modules", "example-plugin");
	mkdirSync(moduleDir, { recursive: true });
	writeFileSync(join(moduleDir, "package.json"), '{"type":"module","exports":"./index.js"}');
	writeFileSync(join(moduleDir, "index.js"), `export const marker = "manifest-relative";
export default { contractVersion: ${PLUGIN_CONTRACT_VERSION}, package: "example-plugin", root: { kind: "group", name: "example", description: "Example commands", children: [] },
configKeys: [{ name: "example.endpoint", description: "Service endpoint", schema: { type: "string" } }] };`);
	writeFileSync(path, '{"sk":{"plugins":[{"package":"example-plugin","group":"example"}]}}');
	expect(await defaultPluginSource().load("example-plugin")).toMatchObject({ marker: "manifest-relative" });
	const listed = await invoke("--format", "jsonl", "plugin", "list");
	expect(listed.code).toBe(EXIT_OK);
	expect(listed.records()).toContainEqual({ kind: "plugin", package: "example-plugin", group: "example", contract_version: PLUGIN_CONTRACT_VERSION, cli_contract_version: PLUGIN_CONTRACT_VERSION, description: "Example commands", verbs: [] });
	const help = await invoke("help", "example");
	expect(help.code).toBe(EXIT_OK); expect(help.text).toContain("Example commands");
	expect((await invoke("config", "set", "--project", "example.endpoint", "https://service.example")).code).toBe(EXIT_OK);
	const shown = await invoke("--format", "jsonl", "config", "show");
	expect(shown.records()[0].values).toContainEqual({ key: "example.endpoint", value: "https://service.example", source: "project" });
});

it("reserves plugins.manifest and its table for core configuration", () => {
	for (const name of ["plugins", "plugins.manifest", "plugins.manifest.path"]) {
		expect(() => pluginConfigRegistry([{ ...demo, configKeys: [{ name, description: "conflict", schema: { type: "string" } }] }])).toThrow(/collides with core plugins.manifest/);
	}
});
