// Optional CLI extensions use the same typed contract as the built-in CLI.

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

import { type SkGroup, type SkNode, type SkPlugin, PLUGIN_CONTRACT_VERSION, validatePlugin, verbPaths } from "@spellkave/cli-plugin";

import { readPackageVersion } from "./package-version.ts";
import type { PackageVersion } from "./version-operation.ts";

import { UsageError } from "./args.ts";
import { resolvePluginManifest, type ResolvedConfigValue } from "./config.ts";

export interface PluginEntry {
	readonly package: string;
	readonly group: string;
}

/** Where plugin entries and modules come from. Tests inject their own. */
export interface PluginSource {
	readonly entries: readonly PluginEntry[];
	readonly manifest?: ResolvedConfigValue<string>;
	load(packageName: string): Promise<unknown>;
	packageVersion?(packageName: string): PackageVersion;
}

/** Parse the `sk.plugins` list out of a `package.json` text. */
export function readPluginEntries(packageJsonText: string): PluginEntry[] {
	const parsed = JSON.parse(packageJsonText) as { sk?: { plugins?: unknown } };
	const list = parsed.sk?.plugins ?? [];
	if (!Array.isArray(list)) throw new Error("package.json sk.plugins must be an array");
	return list.map((entry, index) => {
		const candidate = entry as Partial<PluginEntry> | null;
		if (
			candidate === null ||
			typeof candidate !== "object" ||
			typeof candidate.package !== "string" ||
			typeof candidate.group !== "string"
		) {
			throw new Error(
				`package.json sk.plugins[${index}] must be { "package": string, "group": string }`,
			);
		}
		return { package: candidate.package, group: candidate.group };
	});
}

export function defaultPluginSource(env = process.env, cwd = process.cwd()): PluginSource {
	const manifest = resolvePluginManifest(env, cwd);
	let entries: PluginEntry[];
	try {
		entries = readPluginEntries(readFileSync(manifest.value, "utf8"));
	} catch (error) {
		if (manifest.source === "project" || manifest.source === "global") {
			throw new UsageError(
				`plugins.manifest from ${manifest.source} config: cannot read manifest ${manifest.value}: ${error instanceof Error ? error.message : String(error)}`,
			);
		}
		throw error;
	}
	if (manifest.source === "built-in") return { manifest, entries, load: (packageName) => import(packageName),
		packageVersion: name => readPackageVersion(fileURLToPath(import.meta.resolve(name)), name) };
	const require = createRequire(manifest.value);
	return { manifest, entries, load: (packageName) => import(pathToFileURL(require.resolve(packageName)).href),
		packageVersion: name => readPackageVersion(require.resolve(name), name) };
}

/** One module load promise per package for this invocation, including failed imports. */
export function cachePluginSource(source: PluginSource): PluginSource {
	const pending = new Map<string, Promise<unknown>>();
	return { manifest: source.manifest, entries: source.entries, packageVersion: source.packageVersion?.bind(source), load(packageName) {
		let imported = pending.get(packageName);
		if (!imported) { imported = Promise.resolve().then(() => source.load(packageName)); pending.set(packageName, imported); }
		return imported;
	} };
}

/**
 * One namespace at the root: registry tools, file commands, core commands and
 * plugin groups. `reserved` maps every non-plugin root name to its owner
 * label. A plugin group that collides with it, or with another plugin, is a
 * load error naming both owners.
 */
export function checkRootCollisions(
	entries: readonly PluginEntry[],
	reserved: ReadonlyMap<string, string>,
	packageVersion?: (name: string) => PackageVersion,
): void {
	const seen = new Map<string, string>();
	for (const entry of entries) {
		const owner = reserved.get(entry.group) ?? seen.get(entry.group);
		if (owner !== undefined) {
			if (entry.package === "@spellkave/world-node" && entry.group === "world" && reserved.has("world")) {
				const version = packageVersion?.(entry.package).version ?? "unknown";
				throw new UsageError(`@spellkave/world-node ${version} still uses 'sk world'; upgrade to >= 4.3.0 (local verbs moved to sk node)`);
			}
			throw new UsageError(
				`sk plugin ${entry.package}: group ${JSON.stringify(entry.group)} collides with ${owner}.`,
			);
		}
		seen.set(entry.group, `plugin ${entry.package}`);
	}
}

/** Version metadata is read before descriptor validation, which may have changed. */
export interface PluginInspection {
	readonly entry: PluginEntry;
	readonly packageVersion?: PackageVersion;
	readonly contractVersion: unknown;
	readonly mismatch: boolean;
	readonly warning?: string;
	readonly plugin?: SkPlugin;
}

function contractInfo(entry: PluginEntry, imported: unknown): Omit<PluginInspection, "plugin"> {
	const candidate = imported !== null && typeof imported === "object" && "default" in imported ? imported.default : imported;
	const version = candidate !== null && typeof candidate === "object" && "contractVersion" in candidate ? candidate.contractVersion : undefined;
	const mismatch = version !== undefined && version !== PLUGIN_CONTRACT_VERSION;
	const warning = version === undefined
		? `sk plugin ${entry.package}: plugin contract version is missing; CLI contract version is ${PLUGIN_CONTRACT_VERSION}. Rebuild the plugin with the current SDK to stamp its version; attempting to load it.`
		: mismatch
			? `sk plugin ${entry.package}: plugin contract version ${JSON.stringify(version)} does not match CLI contract version ${PLUGIN_CONTRACT_VERSION}. Rebuild the plugin with a matching SDK.`
			: undefined;
	return { entry, contractVersion: version ?? null, mismatch, ...(warning ? { warning } : {}) };
}

async function importPlugin(source: PluginSource, entry: PluginEntry): Promise<unknown> {
	try { return await source.load(entry.package); }
	catch (error) { throw new UsageError(`sk plugin ${entry.package}: ${error instanceof Error ? error.message : String(error)}`); }
}

function validatedPlugin(entry: PluginEntry, imported: unknown): SkPlugin {
	const plugin = validatePlugin(entry.package, imported);
	if (plugin.root.name !== entry.group) {
		throw new UsageError(
			`sk plugin ${entry.package}: root group is ${JSON.stringify(plugin.root.name)}, ` +
				`but package.json sk.plugins mounts it as ${JSON.stringify(entry.group)}.`,
		);
	}
	return plugin;
}

/** A selected command must match the CLI contract before its tree is validated. */
export async function loadPlugin(source: PluginSource, entry: PluginEntry, warn?: (message: string) => void): Promise<SkPlugin> {
	const imported = await importPlugin(source, entry);
	const info = contractInfo(entry, imported);
	if (info.mismatch) throw new UsageError(info.warning!);
	if (info.warning) warn?.(info.warning);
	return validatedPlugin(entry, imported);
}

/** Keep mismatched plugins discoverable without interpreting their descriptor or config keys. */
export async function inspectPlugins(source: PluginSource): Promise<PluginInspection[]> {
	return Promise.all(source.entries.map(async entry => {
		const imported = await importPlugin(source, entry);
		const info = { ...contractInfo(entry, imported), packageVersion: source.packageVersion?.(entry.package) };
		return info.mismatch ? info : { ...info, plugin: validatedPlugin(entry, imported) };
	}));
}

/** A record for every manifest entry, including ones whose contract cannot be loaded. */
export function pluginInspectionRecord(info: PluginInspection): Record<string, unknown> {
	return {
		kind: "plugin", package: info.entry.package, group: info.entry.group,
		contract_version: info.contractVersion, cli_contract_version: PLUGIN_CONTRACT_VERSION,
		...(info.warning ? { warning: info.warning } : {}),
		...(info.plugin ? { description: info.plugin.root.description, verbs: verbPaths(info.plugin.root) } : {}),
	};
}

/**
 * Walk `tokens` down from `root`. Stops at the first verb, at the first token
 * that is a flag, or when the tokens run out. `consumed` counts the tokens
 * used to reach `node` (the root's own name included).
 */
export function resolveNode(
	root: SkGroup,
	tokens: readonly string[],
): { node: SkNode; path: string[]; consumed: number } {
	let node: SkNode = root;
	const path = [root.name];
	let consumed = 1;
	while (node.kind === "group") {
		const token = tokens[consumed];
		if (token === undefined || token.startsWith("-")) break;
		const child: SkNode | undefined = node.children.find((candidate) => candidate.name === token);
		if (child === undefined) {
			throw new UsageError(
				`sk ${path.join(" ")}: unknown command ${JSON.stringify(token)} — ` +
					`choose one of: ${node.children.map((candidate) => candidate.name).join(", ")}.`,
			);
		}
		node = child;
		path.push(child.name);
		consumed += 1;
	}
	return { node, path, consumed };
}
