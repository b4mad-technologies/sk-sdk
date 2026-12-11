import { configValueMatchesSchema, type SkPlugin } from "@spellkave/cli-plugin";
import type { OperationConfigKey } from "@spellkave/tool-contracts/operation";
import type { TomlTable } from "smol-toml";
import { UsageError } from "./args.ts";

export const CORE_CONFIG_KEYS = new Set([
	"plugins.manifest", "author.workspace", "author.target", "author.default-bundle", "author.tool-loading", "output.format",
]);
export type PluginConfigRegistry = ReadonlyMap<string, { readonly owner: string; readonly declaration: OperationConfigKey }>;
export const NO_PLUGIN_CONFIG: PluginConfigRegistry = new Map();
const overlap = (left: string, right: string) => left === right || left.startsWith(`${right}.`) || right.startsWith(`${left}.`);

/** Join declarations with core ownership; scalar/table prefixes cannot have two owners. */
export function pluginConfigRegistry(plugins: readonly SkPlugin[]): PluginConfigRegistry {
	const registry = new Map<string, { owner: string; declaration: OperationConfigKey }>();
	for (const plugin of plugins) for (const declaration of plugin.configKeys ?? []) {
		const core = [...CORE_CONFIG_KEYS, "author.default_bundle", "author.tool_loading", "author.dependencies"].find(key => overlap(key, declaration.name));
		const other = [...registry.keys()].find(key => overlap(key, declaration.name));
		if (core || other) throw new UsageError(`sk plugin ${plugin.package}: config key ${declaration.name} collides with ${core ? `core ${core}` : `${registry.get(other!)!.owner} key ${other}`}.`);
		registry.set(declaration.name, { owner: plugin.package, declaration });
	}
	return new Map([...registry].sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0));
}

export function validatePluginValue(name: string, value: unknown, registry: PluginConfigRegistry, source: string): asserts value is string {
	const entry = registry.get(name);
	if (!entry || typeof value !== "string" || !configValueMatchesSchema(entry.declaration.schema, value)) throw new UsageError(`${source}: ${name} must be a string matching the schema declared by ${entry?.owner ?? "a loaded plugin"}.`);
}

function child(parent: TomlTable, key: string, source: string, create: boolean): TomlTable | undefined {
	const value = Object.hasOwn(parent, key) ? parent[key] : undefined;
	if (value === undefined) {
		if (!create) return undefined;
		return parent[key] = {};
	}
	if (value === null || typeof value !== "object" || Array.isArray(value) || value instanceof Date) throw new UsageError(`${source}: ${key} must be a TOML table.`);
	return value as TomlTable;
}

/** Read only admitted paths; unrelated TOML remains outside the effective configuration. */
export function readPluginValues(document: TomlTable, registry: PluginConfigRegistry, source: string): Record<string, string> {
	const values: Record<string, string> = Object.create(null);
	for (const [name] of registry) {
		const parts = name.split("."); let parent: TomlTable | undefined = document;
		for (const part of parts.slice(0, -1)) { if (!parent) break; parent = child(parent, part, source, false); }
		const leaf = parts.at(-1)!;
		const value = parent && Object.hasOwn(parent, leaf) ? parent[leaf] : undefined;
		if (value === undefined) continue;
		validatePluginValue(name, value, registry, source); values[name] = value;
	}
	return values;
}

/** Update one admitted path, pruning only emptied tables on removal. */
export function editPluginValue(document: TomlTable, name: string, value: string | undefined, source: string): boolean {
	const parts = name.split("."); let parent = document;
	const ancestors: Array<[TomlTable, string]> = [];
	for (const part of parts.slice(0, -1)) {
		const next = child(parent, part, source, value !== undefined);
		if (!next) return false;
		ancestors.push([parent, part]); parent = next;
	}
	const leaf = parts.at(-1)!;
	if (value !== undefined) { parent[leaf] = value; return true; }
	if (!Object.hasOwn(parent, leaf)) return false;
	delete parent[leaf];
	for (const [outer, key] of ancestors.reverse()) {
		if (Object.keys(parent).length > 0) break;
		delete outer[key]; parent = outer;
	}
	return true;
}
