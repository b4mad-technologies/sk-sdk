import { type TSchema, Type } from "typebox";

import { TOOL_GROUP_IDS, type ToolGroup } from "./contract-data";
import { TOOL_CONTRACTS, toolContractsForGroups } from "./metadata";

// Which tools a host shows its model: every offered tool (`all`, the default) or,
// in `on-demand` mode, the AUTHOR `core` group plus the groups the model loaded
// with the loader tool. The rule keys only on a contract's `group`, so PLAYER and
// DM tools (no group) are never hidden and their sessions never see the loader.
// Hosts keep their own wiring; the visible set is decided here.

/** How a host presents grouped AUTHOR tools; `all` is the default. */
export const TOOL_LOADING_MODES = ["all", "on-demand"] as const;
/** One tool loading mode. */
export type ToolLoadingMode = (typeof TOOL_LOADING_MODES)[number];
/** The mode a host uses when nothing selects another one. */
export const DEFAULT_TOOL_LOADING: ToolLoadingMode = "all";
/** Environment variable that selects the mode where the host has no explicit setting. */
export const AUTHOR_TOOL_LOADING_ENV = "SPELLKAVE_AUTHOR_TOOL_LOADING";

/** The group every on-demand session starts with. */
export const STARTING_TOOL_GROUP: ToolGroup = "core";
/** Groups the loader tool can load, in `TOOL_GROUPS` order. */
export const LOADABLE_TOOL_GROUPS: readonly ToolGroup[] = TOOL_GROUP_IDS.filter((id) => id !== STARTING_TOOL_GROUP);

/** Parses one mode value, refusing anything outside `TOOL_LOADING_MODES`. */
export function parseToolLoading(value: string, source = "tool loading"): ToolLoadingMode {
	if ((TOOL_LOADING_MODES as readonly string[]).includes(value)) return value as ToolLoadingMode;
	throw new Error(`${source} must be ${TOOL_LOADING_MODES.join(" or ")}; received ${JSON.stringify(value)}.`);
}

/**
 * The first non-empty candidate, parsed; `all` when every candidate is unset or empty.
 * Hosts pass their candidates in precedence order, e.g. flag then environment.
 */
export function resolveToolLoading(
	candidates: readonly { value: string | undefined; source: string }[],
): ToolLoadingMode {
	for (const { value, source } of candidates) {
		if (value !== undefined && value !== "") return parseToolLoading(value, source);
	}
	return DEFAULT_TOOL_LOADING;
}

/** Host-level descriptor of the loader tool. Not a tool contract: it is in no roster. */
export interface ToolLoaderDescriptor {
	readonly name: string;
	readonly label: string;
	readonly description: string;
	readonly parameters: TSchema;
	readonly executionMode: "sequential";
}

/** Name of the loader tool. */
export const TOOL_LOADER_NAME = "spellkave_load_tools";
const shortName = (name: string) => name.replace(/^spellkave_/, "");

function loaderDescription(): string {
	const groups = LOADABLE_TOOL_GROUPS.map((id) =>
		`- ${id}: ${toolContractsForGroups("AUTHOR", [id]).map((tool) => shortName(tool.name)).join(", ")}`);
	return [
		"Loads more groups of authoring tools into this session. The session starts with the core tools only; " +
			"a tool of another group is unknown until its group is loaded, so call this tool with `groups` before calling one of its tools. " +
			"Loaded groups stay loaded for the rest of the session, and loading a group twice changes nothing. " +
			`The result names the tools it added; for a tool's parameters and examples call spellkave_docs with doc 'tool-reference' and the tool name as \`section\`. ` +
			"Groups and their tools, without the spellkave_ prefix:",
		...groups,
	].join("\n");
}

/** The loader tool. Its text is fixed: it never changes while a session loads groups. */
export const TOOL_LOADER: ToolLoaderDescriptor = {
	name: TOOL_LOADER_NAME,
	label: "Load tools",
	description: loaderDescription(),
	parameters: Type.Object(
		{
			groups: Type.Array(Type.Union(LOADABLE_TOOL_GROUPS.map((id) => Type.Literal(id))), {
				minItems: 1,
				uniqueItems: true,
				description: "Groups to load, named in this tool's description, e.g. ['catalog', 'actions'].",
			}),
		},
		{ additionalProperties: false },
	),
	executionMode: "sequential",
};

/** What one loader call did. */
export interface ToolLoadResult {
	/** Groups this call loaded. */
	loaded: ToolGroup[];
	/** Requested groups that were loaded before. */
	alreadyLoaded: ToolGroup[];
	/** Offered tools that became visible, in offered order. */
	added: string[];
}

/** The loader's answer to the model. */
export function toolLoadResultText(result: ToolLoadResult): string {
	const lines: string[] = [];
	if (result.loaded.length) lines.push(`Loaded groups: ${result.loaded.join(", ")}.`);
	if (result.alreadyLoaded.length) lines.push(`Already loaded: ${result.alreadyLoaded.join(", ")}.`);
	lines.push(result.added.length
		? `Added tools: ${result.added.join(", ")}.`
		: "No tool was added: the groups were loaded before or the current authority offers none of their tools.");
	if (result.added.length) {
		lines.push("For a tool's parameters and examples call spellkave_docs with doc 'tool-reference' and the tool name as `section`.");
	}
	return lines.join("\n");
}

/** One session's loaded groups and the visible set derived from them. */
export interface ToolLoadout {
	readonly mode: ToolLoadingMode;
	/**
	 * The offered names a model sees. `all` returns `names` itself. `on-demand` drops a
	 * name whose contract has a group that is not loaded and, only when it dropped one,
	 * appends the loader.
	 */
	visible(names: readonly string[]): readonly string[];
	/** Loads groups and reports which of the `offered` names became visible. */
	load(groups: readonly string[], offered: readonly string[]): ToolLoadResult;
	/** The group of a tool contract, or undefined for an ungrouped or unknown name. */
	groupOf(name: string): ToolGroup | undefined;
	/** Loaded groups, in `TOOL_GROUPS` order. */
	loaded(): ToolGroup[];
}

const groupsByName = new Map<string, ToolGroup>(
	TOOL_CONTRACTS.flatMap((contract) => (contract.group === undefined ? [] : [[contract.name, contract.group] as const])),
);

/** Creates a loadout. `loaded` restores groups loaded earlier; `core` is always loaded. */
export function createToolLoadout(mode: ToolLoadingMode, loaded: readonly string[] = []): ToolLoadout {
	parseToolLoading(mode);
	const current = new Set<ToolGroup>([STARTING_TOOL_GROUP]);
	const check = (groups: readonly string[]) => {
		const unknown = groups.filter((group) => !(LOADABLE_TOOL_GROUPS as readonly string[]).includes(group));
		if (unknown.length) {
			throw new Error(`unknown_tool_group: ${unknown.join(", ")}; expected ${LOADABLE_TOOL_GROUPS.join(", ")}.`);
		}
		return groups as readonly ToolGroup[];
	};
	for (const group of check(loaded)) current.add(group);
	const shown = (name: string) => {
		const group = groupsByName.get(name);
		return group === undefined || mode === "all" || current.has(group);
	};
	function visible(names: readonly string[]): readonly string[] {
		if (mode === "all") return names;
		const kept = names.filter(shown);
		return kept.length === names.length ? kept : [...kept, TOOL_LOADER.name];
	}
	return {
		mode,
		visible,
		load(groups, offered) {
			const requested = [...new Set(check(groups))];
			const before = new Set(visible(offered));
			const newly = requested.filter((group) => !current.has(group) && mode !== "all");
			const alreadyLoaded = requested.filter((group) => !newly.includes(group));
			for (const group of newly) current.add(group);
			const added = visible(offered).filter((name) => !before.has(name) && name !== TOOL_LOADER.name);
			return { loaded: newly, alreadyLoaded, added };
		},
		groupOf: (name) => groupsByName.get(name),
		loaded: () => TOOL_GROUP_IDS.filter((id) => current.has(id)),
	};
}
