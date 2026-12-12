// `sk config` lets a developer set defaults once (a target bundle, the
// output format) instead of passing flags on every call. These
// tests check where each value comes from (environment over project over
// global over built-in), that `show` names that source, and that `set` and
// `unset` change one key without losing the rest of the file. Each case
// writes real TOML into its own temp directory; no node.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
	checkedToolLoading,
	configRows,
	configValues,
	loadSkConfig,
	resolveSkConfigPaths,
	setConfigValue,
	unsetConfigValue,
} from "../config.ts";

const roots: string[] = [];

function tempRoot(): string {
	const root = mkdtempSync(join(tmpdir(), "sk-config-"));
	roots.push(root);
	return root;
}

afterEach(() => {
	for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("sk configuration", () => {
	it("layers environment over project, global, and built-in values", () => {
		const root = tempRoot();
		const project = join(root, "repo");
		const home = join(root, "home");
		mkdirSync(join(project, ".git"), { recursive: true });
		mkdirSync(join(project, ".spellkave"), { recursive: true });
		mkdirSync(join(home, "config"), { recursive: true });
		writeFileSync(
			join(home, "config", "config.toml"),
			'[author]\nworkspace = "global-work"\ntarget = "global-target"\n\n[output]\nformat = "human"\n',
		);
		writeFileSync(
			join(project, ".spellkave", "config.toml"),
			'[author]\ntarget = "world-fixtures/core"\ndefault_bundle = "core"\n',
		);

		const config = loadSkConfig(
			{
				SPELLKAVE_HOME: home,
				SPELLKAVE_AUTHOR_WORKSPACE: "env-work",
			},
			join(project, "packages"),
		);

		expect(config.workspace).toMatchObject({ display: "env-work", source: "environment" });
		expect(config.target).toMatchObject({
			value: join(project, "world-fixtures/core"),
			display: "world-fixtures/core",
			source: "project",
		});
		expect(config.defaultBundle).toMatchObject({ value: "core", source: "project" });
		expect(config.format).toMatchObject({ value: "human", source: "global" });
	});

	it("reads tracked repository defaults as the lowest layer, dependencies only", () => {
		const root = tempRoot();
		const project = join(root, "repo");
		const home = join(root, "home");
		mkdirSync(join(project, ".git"), { recursive: true });
		mkdirSync(join(project, ".spellkave"), { recursive: true });
		mkdirSync(join(home, "config"), { recursive: true });
		const defaults = join(project, ".spellkave", "defaults.toml");
		writeFileSync(
			defaults,
			'[author.dependencies]\nsrd = "rules/srd/manifest.toml"\ndm = "rules/dm/manifest.toml"\n',
		);
		writeFileSync(
			join(project, ".spellkave", "config.toml"),
			'[author.dependencies]\ndm = "mine/dm.toml"\n',
		);
		const config = loadSkConfig({ SPELLKAVE_HOME: home }, join(project, "packages"));
		expect(config.dependencies.srd).toEqual({
			value: join(project, "rules/srd/manifest.toml"),
			display: "rules/srd/manifest.toml",
			source: "defaults",
		});
		// A personal project mapping overrides the tracked default.
		expect(config.dependencies.dm).toMatchObject({ display: "mine/dm.toml", source: "project" });
		expect(resolveSkConfigPaths(project, { SPELLKAVE_HOME: home }).defaults).toBe(defaults);

		writeFileSync(defaults, '[author]\ntarget = "a.toml"\n');
		expect(() => loadSkConfig({ SPELLKAVE_HOME: home }, project)).toThrow(
			/tracked defaults may only set author\.dependencies \(found author\.target\)/,
		);
		writeFileSync(defaults, '[author.dependencies]\nsrd = "/abs/srd.toml"\n');
		expect(() => loadSkConfig({ SPELLKAVE_HOME: home }, project)).toThrow(
			/must be relative to the repository root/,
		);
	});

	it("reports every effective value with its source", () => {
		const root = tempRoot();
		const config = loadSkConfig({ SPELLKAVE_HOME: join(root, "home") }, root);

		expect(configRows(config)).toEqual([
			{ key: "plugins.manifest", value: config.manifest.value, source: "built-in" },
			{ key: "author.workspace", value: ".local/sk-author-scratch", source: "built-in" },
			{ key: "author.target", value: "none", source: "built-in" },
			{ key: "author.default-bundle", value: "none", source: "built-in" },
			{ key: "author.tool-loading", value: "all", source: "built-in" },
			{ key: "output.format", value: "text", source: "built-in" },
		]);
		// Plugins see the value, not the display text: unset stays undefined.
		expect(configValues(config)["author.target"]).toEqual({ value: undefined, source: "built-in" });
	});

	it("resolves author.tool-loading from project over global, then the environment, and refuses other modes", () => {
		const root = tempRoot();
		mkdirSync(join(root, ".git"));
		const env = { SPELLKAVE_HOME: join(root, "home") };
		const paths = resolveSkConfigPaths(root, env);
		setConfigValue("global", "author.tool-loading", "on-demand", paths);
		expect(loadSkConfig(env, root).toolLoading).toEqual({ value: "on-demand", display: "on-demand", source: "global" });
		setConfigValue("project", "author.tool-loading", "all", paths);
		expect(readFileSync(paths.project, "utf8")).toContain('tool_loading = "all"');
		expect(loadSkConfig(env, root).toolLoading.source).toBe("project");
		expect(loadSkConfig({ ...env, SPELLKAVE_AUTHOR_TOOL_LOADING: "on-demand" }, root).toolLoading)
			.toEqual({ value: "on-demand", display: "on-demand", source: "environment" });
		expect(loadSkConfig({ ...env, SPELLKAVE_AUTHOR_TOOL_LOADING: "" }, root).toolLoading.value).toBe("all");
		expect(() => setConfigValue("project", "author.tool-loading", "lazy", paths)).toThrow(/must be all or on-demand/);
		expect(unsetConfigValue("project", "author.tool-loading", paths).removed).toBe(true);
		expect(loadSkConfig(env, root).toolLoading.source).toBe("global");
		expect(checkedToolLoading(loadSkConfig(env, root).toolLoading)).toBe("on-demand");
		// A bad value loads, is shown as invalid, and fails only where it is used.
		const fromEnv = loadSkConfig({ ...env, SPELLKAVE_AUTHOR_TOOL_LOADING: "lazy" }, root);
		expect(configRows(fromEnv)).toContainEqual({ key: "author.tool-loading", value: "lazy (invalid: expected all or on-demand)", source: "environment" });
		expect(() => checkedToolLoading(fromEnv.toolLoading)).toThrow('SPELLKAVE_AUTHOR_TOOL_LOADING must be all or on-demand; received "lazy".');
		writeFileSync(paths.project, '[author]\ntool_loading = 3\n');
		const fromFile = loadSkConfig(env, root);
		expect(fromFile.toolLoading).toMatchObject({ value: "3", source: "project" });
		expect(() => checkedToolLoading(fromFile.toolLoading)).toThrow("project config author.tool-loading must be all or on-demand");
	});

	it("unsets one key, drops an emptied table, keeps the rest, and tolerates an absent key", () => {
		const root = tempRoot();
		mkdirSync(join(root, ".git"));
		const paths = resolveSkConfigPaths(root, { SPELLKAVE_HOME: join(root, "home") });
		setConfigValue("project", "author.target", "fixtures", paths);
		setConfigValue("project", "output.format", "human", paths);

		expect(unsetConfigValue("project", "author.target", paths)).toEqual({
			path: paths.project,
			removed: true,
		});
		const written = readFileSync(paths.project, "utf8");
		expect(written).not.toContain("[author]");
		expect(written).toContain('format = "human"');
		expect(loadSkConfig({ SPELLKAVE_HOME: join(root, "home") }, root).target.source).toBe(
			"built-in",
		);

		expect(unsetConfigValue("project", "author.target", paths).removed).toBe(false);
		expect(unsetConfigValue("global", "author.target", paths).removed).toBe(false);
		expect(() => unsetConfigValue("project", "nope", paths)).toThrow(/unknown key/);
	});

	it("updates one scoped key without discarding the existing profile config", () => {
		const root = tempRoot();
		mkdirSync(join(root, ".git"));
		const env = { SPELLKAVE_HOME: join(root, "home") };
		const paths = resolveSkConfigPaths(root, env);
		mkdirSync(join(paths.global, ".."), { recursive: true });
		writeFileSync(paths.global, 'default_profile = "scout"\n');

		setConfigValue("global", "output.format", "human", paths);

		const written = readFileSync(paths.global, "utf8");
		expect(written).toContain('default_profile = "scout"');
		expect(written).toContain("[output]");
		expect(written).toContain('format = "human"');
	});
});
