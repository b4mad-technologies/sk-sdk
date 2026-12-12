import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, parse as parsePath, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { appConfigFile } from "@spellkave/world-client";
import { resolveCliPaths } from "@spellkave/world-client/node";
import { parse, stringify, type TomlTable } from "smol-toml";
import { TOOL_LOADING_MODES, type ToolLoadingMode } from "@spellkave/tool-contracts";

import { CORE_CONFIG_KEYS as CONFIG_KEYS, NO_PLUGIN_CONFIG, readPluginValues, editPluginValue, validatePluginValue, type PluginConfigRegistry } from "./plugin-config.ts";
import { UsageError } from "./args.ts";
import { SK_SCRATCH_DIR } from "./workspace.ts";
import { cliEnvironment } from "./program-config.ts";

const AUTHOR_WORKSPACE_ENV = cliEnvironment.authorWorkspace.name;
const AUTHOR_TARGET_ENV = cliEnvironment.authorTarget.name;
const AUTHOR_BUNDLE_ENV = cliEnvironment.authorBundle.name;
const AUTHOR_TOOL_LOADING_ENV = cliEnvironment.authorToolLoading.name;

export type ConfigSource = "built-in" | "defaults" | "global" | "project" | "environment" | "flag";
export type ConfigKey =
	| "author.workspace"
	| "author.target"
	| "author.default-bundle"
	| "author.tool-loading"
	| `author.dependencies.${string}`
	| "output.format"
	| "plugins.manifest";

export interface SkConfigPaths {
	global: string;
	project: string;
	/** Tracked repository defaults (`.spellkave/defaults.toml`): author.dependencies only. */
	defaults: string;
	projectRoot: string;
}

export interface ResolvedConfigValue<T> {
	value: T;
	source: ConfigSource;
	display: string;
}

export interface ResolvedSkConfig {
	manifest: ResolvedConfigValue<string>;
	registry: PluginConfigRegistry;
	pluginValues: Record<string, ResolvedConfigValue<string | undefined>>;
	paths: SkConfigPaths;
	dependencies: Record<string, ResolvedConfigValue<string>>;
	format: ResolvedConfigValue<"auto" | "text" | "human" | "json" | "jsonl" | "toon">;
	workspace: ResolvedConfigValue<string>;
	target: ResolvedConfigValue<string | undefined>;
	defaultBundle: ResolvedConfigValue<string | undefined>;
	/**
	 * How `sk agent dm` asks pi to present grouped AUTHOR tools, as written. Only its
	 * consumers validate it (see `checkedToolLoading`), so a bad value never breaks other commands.
	 */
	toolLoading: ResolvedConfigValue<string>;
}

interface SkConfigFile {
	plugins?: { manifest?: string };
	pluginValues?: Record<string, string>;
	author?: {
		workspace?: string;
		target?: string;
		default_bundle?: string;
		tool_loading?: string;
		dependencies?: Record<string, string>;
	};
	output?: {
		format?: "auto" | "text" | "human" | "json" | "jsonl" | "toon";
	};
}

function findProjectRoot(cwd: string): { root: string; config?: string } {
	let current = resolve(cwd);
	let repositoryRoot: string | undefined;
	while (true) {
		const candidate = join(current, ".spellkave", "config.toml");
		if (existsSync(candidate)) return { root: current, config: candidate };
		if (repositoryRoot === undefined && existsSync(join(current, ".git"))) {
			repositoryRoot = current;
		}
		const parent = dirname(current);
		if (parent === current) break;
		current = parent;
	}
	const root = repositoryRoot ?? resolve(cwd);
	return { root, config: undefined };
}

export function resolveSkConfigPaths(
	cwd = process.cwd(),
	env: NodeJS.ProcessEnv = process.env,
): SkConfigPaths {
	const project = findProjectRoot(cwd);
	return {
		global: appConfigFile(resolveCliPaths({ env })),
		project: project.config ?? join(project.root, ".spellkave", "config.toml"),
		defaults: join(project.root, ".spellkave", "defaults.toml"),
		projectRoot: project.root,
	};
}

function table(value: unknown, label: string, path: string): TomlTable | undefined {
	if (value === undefined) return undefined;
	if (typeof value !== "object" || value === null || Array.isArray(value)) {
		throw new UsageError(`${path}: ${label} must be a TOML table.`);
	}
	return value as TomlTable;
}

function optionalString(value: unknown, label: string, path: string): string | undefined {
	if (value === undefined) return undefined;
	if (typeof value !== "string" || value.length === 0) {
		throw new UsageError(`${path}: ${label} must be a non-empty string.`);
	}
	return value;
}

/**
 * Tracked repository defaults: only dependency manifests, relative to the repository
 * root. Personal settings (target, workspace, output) never come from a tracked file.
 */
function readDefaults(path: string): SkConfigFile {
	const document = readDocument(path);
	const authorTable = table(document.author, "[author]", path);
	const extra = Object.keys(document).filter((key) => key !== "author");
	const author = Object.keys(authorTable ?? {}).filter((key) => key !== "dependencies");
	if (extra.length || author.length)
		throw new UsageError(
			`${path}: tracked defaults may only set author.dependencies (found ${[...extra, ...author.map((key) => `author.${key}`)].join(", ")}).`,
		);
	const config = readConfig(path);
	for (const [id, value] of Object.entries(config.author?.dependencies ?? {}))
		if (isAbsolute(value) || value.startsWith("~"))
			throw new UsageError(
				`${path}: author.dependencies.${id} must be relative to the repository root.`,
			);
	return config;
}

function readDocument(path: string): TomlTable {
	if (!existsSync(path)) return {};
	let parsed: TomlTable;
	try {
		parsed = parse(readFileSync(path, "utf8"));
	} catch (error) {
		throw new UsageError(
			`${path}: invalid TOML (${error instanceof Error ? error.message : String(error)}).`,
		);
	}
	return parsed;
}

function readConfig(path: string, registry: PluginConfigRegistry = NO_PLUGIN_CONFIG): SkConfigFile {
	const parsed = readDocument(path);
	const author = table(parsed.author, "[author]", path);
	const output = table(parsed.output, "[output]", path);
	const plugins = table(parsed.plugins, "[plugins]", path);
	const manifest = optionalString(plugins?.manifest, "plugins.manifest", path);
	const dependencyTable = table(author?.dependencies, "author.dependencies", path);
	const dependencies: Record<string, string> = Object.create(null);
	for (const [id, value] of Object.entries(dependencyTable ?? {})) {
		if (!id.trim()) throw new UsageError(`${path}: dependency bundle ID must not be empty.`);
		if (typeof value !== "string" || !value.trim()) {
			throw new UsageError(`${path}: author.dependencies.${id} must be a non-empty manifest path.`);
		}
		dependencies[id] = value;
	}
	const workspace = optionalString(author?.workspace, "author.workspace", path);
	const target = optionalString(author?.target, "author.target", path);
	const defaultBundle = optionalString(author?.default_bundle, "author.default_bundle", path);
	const format = optionalString(output?.format, "output.format", path);
	// Kept as written; `sk agent dm` and `sk config show` judge it.
	const toolLoading = author?.tool_loading === undefined ? undefined
		: typeof author.tool_loading === "string" ? author.tool_loading : JSON.stringify(author.tool_loading);
	if (
		format !== undefined &&
		format !== "auto" &&
		format !== "text" &&
		format !== "json" &&
		format !== "human" &&
		format !== "jsonl" &&
		format !== "toon"
	) {
		throw new UsageError(
			`${path}: output.format must be text, human, json, jsonl, or toon; received ${JSON.stringify(format)}.`,
		);
	}
	return {
		plugins: { manifest },
		pluginValues: readPluginValues(parsed, registry, path),
		...(author === undefined
			? {}
			: {
					author: {
						dependencies,
						...(workspace === undefined ? {} : { workspace }),
						...(target === undefined ? {} : { target }),
						...(defaultBundle === undefined ? {} : { default_bundle: defaultBundle }),
						...(toolLoading === undefined ? {} : { tool_loading: toolLoading }),
					},
				}),
		...(output === undefined || format === undefined
			? {}
			: { output: { format: format as "auto" | "text" | "human" | "json" | "jsonl" | "toon" } }),
	};
}

function isToolLoading(value: string): value is ToolLoadingMode {
	return (TOOL_LOADING_MODES as readonly string[]).includes(value);
}

const toolLoadingDisplay = (value: string) =>
	isToolLoading(value) ? value : `${value} (invalid: expected ${TOOL_LOADING_MODES.join(" or ")})`;

/** The configured AUTHOR tool loading mode; a usage error naming where a bad value came from. */
export function checkedToolLoading(entry: ResolvedConfigValue<string>): ToolLoadingMode {
	if (isToolLoading(entry.value)) return entry.value;
	const where = entry.source === "environment" ? AUTHOR_TOOL_LOADING_ENV : `${entry.source} config author.tool-loading`;
	throw new UsageError(`${where} must be ${TOOL_LOADING_MODES.join(" or ")}; received ${JSON.stringify(entry.value)}.`);
}

function configuredPath(value: string, source: ConfigSource, paths: SkConfigPaths): string {
	if (isAbsolute(value)) return value;
	if (source === "project") return resolve(paths.projectRoot, value);
	return value;
}

/** The manifest is resolved before plugin declarations are imported. */
function manifestValue(
	env: NodeJS.ProcessEnv,
	cwd: string,
	paths: SkConfigPaths,
	global: SkConfigFile,
	project: SkConfigFile,
): ResolvedConfigValue<string> {
	const override = env[cliEnvironment.pluginManifest.name];
	if (override) {
		const value = resolve(cwd, override);
		return { value, display: value, source: "environment" };
	}
	for (const [source, config] of [["project", project], ["global", global]] as const) {
		const path = config.plugins?.manifest;
		if (path === undefined) continue;
		if (path.startsWith("~")) {
			throw new UsageError(
				`${source} config ${paths[source]}: plugins.manifest ${JSON.stringify(path)}: literal ~ paths are not expanded; use an absolute path instead.`,
			);
		}
		const value = resolve(source === "project" ? paths.projectRoot : dirname(paths.global), path);
		return { value, display: value, source };
	}
	const value = fileURLToPath(new URL("../package.json", import.meta.url));
	return { value, display: value, source: "built-in" };
}

export function resolvePluginManifest(env = process.env, cwd = process.cwd()): ResolvedConfigValue<string> {
	const paths = resolveSkConfigPaths(cwd, env);
	// The historical environment override bypasses configured manifest selection.
	if (env[cliEnvironment.pluginManifest.name]) return manifestValue(env, cwd, paths, {}, {});
	return manifestValue(env, cwd, paths, readConfig(paths.global), readConfig(paths.project));
}

export function loadSkConfig(env = process.env, cwd = process.cwd(), registry: PluginConfigRegistry = NO_PLUGIN_CONFIG): ResolvedSkConfig {
	const paths = resolveSkConfigPaths(cwd, env);
	const global = readConfig(paths.global, registry);
	const project = readConfig(paths.project, registry);
	const defaults = readDefaults(paths.defaults);
	const dependencies: ResolvedSkConfig["dependencies"] = Object.create(null);
	const pluginValues: ResolvedSkConfig["pluginValues"] = Object.create(null);
	for (const [name] of registry) pluginValues[name] = { value: undefined, display: "none", source: "built-in" };
	for (const [source, config] of [["global", global], ["project", project]] as const) {
		for (const [name, value] of Object.entries(config.pluginValues ?? {})) pluginValues[name] = { value, display: value, source };
	}

	let format: ResolvedSkConfig["format"] = {
		value: "text",
		display: "text",
		source: "built-in",
	};
	let workspace: ResolvedSkConfig["workspace"] = {
		value: SK_SCRATCH_DIR,
		display: SK_SCRATCH_DIR,
		source: "built-in",
	};
	let target: ResolvedSkConfig["target"] = {
		value: undefined,
		display: "none",
		source: "built-in",
	};
	let defaultBundle: ResolvedSkConfig["defaultBundle"] = {
		value: undefined,
		display: "none",
		source: "built-in",
	};
	let toolLoading: ResolvedSkConfig["toolLoading"] = {
		value: "all",
		display: "all",
		source: "built-in",
	};
	for (const [source, config] of [
		["defaults", defaults],
		["global", global],
		["project", project],
	] as const) {
		for (const [id, path] of Object.entries(config.author?.dependencies ?? {})) {
			dependencies[id] = {
				// Preserve a literal tilde until the dependency is used, so a per-call
				// fixture-root override can bypass an invalid stored mapping.
				value: path.startsWith("~")
					? path
					: resolve(source === "global" ? dirname(paths.global) : paths.projectRoot, path),
				display: path,
				source,
			};
		}
		if (config.output?.format !== undefined) {
			format = { value: config.output.format, display: config.output.format, source };
		}
		if (config.author?.workspace !== undefined) {
			workspace = {
				value: configuredPath(config.author.workspace, source, paths),
				display: config.author.workspace,
				source,
			};
		}
		if (config.author?.target !== undefined) {
			target = {
				value: configuredPath(config.author.target, source, paths),
				display: config.author.target,
				source,
			};
		}
		if (config.author?.default_bundle !== undefined) {
			defaultBundle = {
				value: config.author.default_bundle,
				display: config.author.default_bundle,
				source,
			};
		}
		if (config.author?.tool_loading !== undefined) {
			toolLoading = { value: config.author.tool_loading, display: toolLoadingDisplay(config.author.tool_loading), source };
		}
	}

	if (env[AUTHOR_WORKSPACE_ENV]) {
		workspace = {
			value: env[AUTHOR_WORKSPACE_ENV],
			display: env[AUTHOR_WORKSPACE_ENV],
			source: "environment",
		};
	}
	if (env[AUTHOR_TARGET_ENV]) {
		target = {
			value: env[AUTHOR_TARGET_ENV],
			display: env[AUTHOR_TARGET_ENV],
			source: "environment",
		};
	}
	if (env[AUTHOR_BUNDLE_ENV]) {
		defaultBundle = {
			value: env[AUTHOR_BUNDLE_ENV],
			display: env[AUTHOR_BUNDLE_ENV],
			source: "environment",
		};
	}

	const envToolLoading = env[AUTHOR_TOOL_LOADING_ENV];
	if (envToolLoading) {
		toolLoading = { value: envToolLoading, display: toolLoadingDisplay(envToolLoading), source: "environment" };
	}

	return {
		paths, registry, pluginValues,
		manifest: manifestValue(env, cwd, paths, global, project),
		dependencies,
		format,
		workspace,
		target,
		defaultBundle,
		toolLoading,
	};
}

export function configRows(config: ResolvedSkConfig): Array<{
	key: string;
	value: string;
	source: ConfigSource;
}> {
	return [
		{ key: "plugins.manifest", value: config.manifest.value, source: config.manifest.source },
		{ key: "author.workspace", value: config.workspace.display, source: config.workspace.source },
		{ key: "author.target", value: config.target.display, source: config.target.source },
		{
			key: "author.default-bundle",
			value: config.defaultBundle.display,
			source: config.defaultBundle.source,
		},
		{ key: "author.tool-loading", value: config.toolLoading.display, source: config.toolLoading.source },
		{ key: "output.format", value: config.format.display, source: config.format.source },
		...Object.entries(config.dependencies)
			.sort(([a], [b]) => a.localeCompare(b))
			.map(([id, entry]) => ({
				key: `author.dependencies.${id}` as ConfigKey,
				value: entry.display,
				source: entry.source,
			})),
		...Object.entries(config.pluginValues).map(([key, entry]) => ({ key, value: entry.display, source: entry.source })),
	];
}

/**
 * The effective values as plugins see them (`SkContext.config`): the resolved
 * value, `undefined` when unset — never the `"none"` display text that
 * `configRows` prints.
 */
export function configValues(
	config: ResolvedSkConfig,
): Record<string, { value: string | undefined; source: ConfigSource }> {
	return {
		"plugins.manifest": { value: config.manifest.value, source: config.manifest.source },
		"author.workspace": { value: config.workspace.value, source: config.workspace.source },
		"author.target": { value: config.target.value, source: config.target.source },
		"author.default-bundle": {
			value: config.defaultBundle.value,
			source: config.defaultBundle.source,
		},
		"author.tool-loading": { value: config.toolLoading.value, source: config.toolLoading.source },
		"output.format": { value: config.format.value, source: config.format.source },
		...Object.fromEntries(
			Object.entries(config.dependencies).map(([id, entry]) => [
				`author.dependencies.${id}`,
				{ value: entry.value, source: entry.source },
			]),
		),
		...Object.fromEntries(Object.entries(config.pluginValues).map(([key, entry]) => [key, { value: entry.value, source: entry.source }])),
	};
}

export function setConfigValue(
	scope: "project" | "global",
	key: string,
	value: string,
	paths: SkConfigPaths,
	registry: PluginConfigRegistry = NO_PLUGIN_CONFIG,
): string {
	if (registry.has(key)) {
		validatePluginValue(key, value, registry, "sk config set");
		const path = scope === "project" ? paths.project : paths.global;
		const document = readDocument(path);
		editPluginValue(document, key, value, path); writeConfig(path, document); return path;
	}
	if (!CONFIG_KEYS.has(key as ConfigKey) && dependencyId(key) === undefined) {
		throw new UsageError(
			`sk config set: unknown key ${JSON.stringify(key)} — expected ${[...CONFIG_KEYS, ...registry.keys()].join(", ")}.`,
		);
	}
	if (!value.trim()) throw new UsageError("sk config set: value must not be empty.");
	if (
		key === "output.format" &&
		value !== "auto" &&
		value !== "text" &&
		value !== "json" &&
		value !== "human" &&
		value !== "jsonl" &&
		value !== "toon"
	) {
		throw new UsageError("sk config set: output.format must be text, human, json, jsonl, or toon.");
	}
	if (key === "author.tool-loading" && !isToolLoading(value)) {
		throw new UsageError(`sk config set: author.tool-loading must be ${TOOL_LOADING_MODES.join(" or ")}.`);
	}

	const path = scope === "project" ? paths.project : paths.global;
	if ((dependencyId(key) !== undefined || key === "plugins.manifest") && value.startsWith("~")) {
		throw new UsageError(`${key}: literal ~ paths are not expanded; use an absolute path instead.`);
	}
	const document = existsSync(path) ? parse(readFileSync(path, "utf8")) : {};
	const [sectionName, rawName] = tomlLocation(key as ConfigKey);
	const parent = configParent(document, key, path, true);
	const section = table(parent[sectionName], `[${sectionName}]`, path) ?? {};
	section[rawName] = value;
	parent[sectionName] = section;
	writeConfig(path, document);
	return path;
}

function dependencyId(key: string): string | undefined {
	const prefix = "author.dependencies.";
	return key.startsWith(prefix) && key.slice(prefix.length).trim().length > 0
		? key.slice(prefix.length)
		: undefined;
}

function configParent(document: TomlTable, key: string, path: string, create: boolean): TomlTable {
	if (dependencyId(key) === undefined) return document;
	const author = table(document.author, "[author]", path) ?? {};
	if (create) document.author = author;
	return author;
}

/** Where a key lives inside its parent table. */
function tomlLocation(key: ConfigKey): [string, string] {
	const id = dependencyId(key);
	if (id !== undefined) return ["dependencies", id];
	if (key === "author.default-bundle") return ["author", "default_bundle"];
	if (key === "author.tool-loading") return ["author", "tool_loading"];
	return key.split(".") as [string, string];
}

function writeConfig(path: string, document: TomlTable): void {
	mkdirSync(dirname(path), { recursive: true });
	const temporary = join(dirname(path), `.${parsePath(path).base}.${process.pid}.tmp`);
	writeFileSync(temporary, stringify(document), { encoding: "utf8", mode: 0o600 });
	renameSync(temporary, path);
}

/**
 * Remove one key from a scope's file so the next layer (or the built-in
 * default) applies again. An emptied table is dropped; other keys and
 * unrelated top-level values stay. Removing an absent key is not an error.
 */
export function unsetConfigValue(
	scope: "project" | "global",
	key: string,
	paths: SkConfigPaths,
	registry: PluginConfigRegistry = NO_PLUGIN_CONFIG,
): { path: string; removed: boolean } {
	if (registry.has(key)) {
		const path = scope === "project" ? paths.project : paths.global;
		const document = readDocument(path);
		const removed = editPluginValue(document, key, undefined, path);
		if (removed) writeConfig(path, document);
		return { path, removed };
	}
	if (!CONFIG_KEYS.has(key as ConfigKey) && dependencyId(key) === undefined) {
		throw new UsageError(
			`sk config unset: unknown key ${JSON.stringify(key)} — expected ${[...CONFIG_KEYS, ...registry.keys()].join(", ")}.`,
		);
	}
	const path = scope === "project" ? paths.project : paths.global;
	if (!existsSync(path)) return { path, removed: false };
	const document = parse(readFileSync(path, "utf8"));
	const [sectionName, rawName] = tomlLocation(key as ConfigKey);
	const parent = configParent(document, key, path, false);
	const section = table(parent[sectionName], `[${sectionName}]`, path);
	if (section === undefined || !(rawName in section)) return { path, removed: false };
	delete section[rawName];
	if (Object.keys(section).length === 0) delete parent[sectionName];
	writeConfig(path, document);
	return { path, removed: true };
}
