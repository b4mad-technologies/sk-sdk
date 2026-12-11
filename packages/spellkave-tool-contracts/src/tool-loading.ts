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
	readonly promptSnippet: string;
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
			"a tool of another group is unknown until its group is loaded, so call this tool with `groups` before calling one of its tools, " +
			"and after a not-found or disabled answer for one. A group adds only the tools this session's authority offers. " +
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
	promptSnippet: "Load more groups of caller-authorized authoring tools for this session",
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
	/** Requested groups this call loaded that add at least one offered tool. */
	loaded: ToolGroup[];
	/** Requested groups that were loaded before and offer at least one tool. */
	alreadyLoaded: ToolGroup[];
	/** Requested groups of which this session is offered no tool; they stay loaded for later grants. */
	unavailable: ToolGroup[];
	/** Offered tools that became visible, in the order they are appended. */
	added: string[];
}

/** The loader's answer to the model. */
export function toolLoadResultText(result: ToolLoadResult): string {
	const lines: string[] = [];
	if (result.loaded.length) lines.push(`Loaded groups: ${result.loaded.join(", ")}.`);
	if (result.alreadyLoaded.length) lines.push(`Already loaded: ${result.alreadyLoaded.join(", ")}.`);
	if (result.unavailable.length) {
		lines.push(`Unavailable: ${result.unavailable.join(", ")}; this session's authority offers none of their tools.`);
	}
	lines.push(result.added.length ? `Added tools: ${result.added.join(", ")}.` : "No tool was added.");
	if (result.added.length) {
		lines.push("For a tool's parameters and examples call spellkave_docs with doc 'tool-reference' and the tool name as `section`.");
	}
	return lines.join("\n");
}

/** One session's loaded groups and the visible set derived from them. */
export interface ToolLoadout {
	readonly mode: ToolLoadingMode;
	/**
	 * The offered names a model sees. `all` returns `names` itself. `on-demand` keeps
	 * ungrouped and `core` names in offered order, then the loader whenever `names` holds a
	 * tool of a loadable group (loaded or not), then each loaded group's offered tools: groups in load order, tools in
	 * AUTHOR roster order. A load therefore only appends to the list.
	 */
	visible(names: readonly string[]): readonly string[];
	/** Loads groups and reports which of the `offered` names became visible. */
	load(groups: readonly string[], offered: readonly string[]): ToolLoadResult;
	/** The group of a tool contract, or undefined for an ungrouped or unknown name. */
	groupOf(name: string): ToolGroup | undefined;
	/**
	 * The model-facing reason a call to `name` cannot run yet: its group is not loaded.
	 * Undefined when the name is ungrouped, unknown or already loaded, and in mode `all`.
	 */
	hiddenToolHint(name: string): string | undefined;
	/** Loaded groups: `core`, then the others in load order. */
	loaded(): ToolGroup[];
}

const groupsByName = new Map<string, ToolGroup>(
	TOOL_CONTRACTS.flatMap((contract) => (contract.group === undefined ? [] : [[contract.name, contract.group] as const])),
);
const rosterByGroup = new Map<ToolGroup, readonly string[]>(
	TOOL_GROUP_IDS.map((id) => [id, toolContractsForGroups("AUTHOR", [id]).map((tool) => tool.name)]),
);

/** Whether `names` holds a tool of a loadable group: only then does tool loading matter. */
export function offersLoadableTools(names: readonly string[]): boolean {
	return names.some((name) => (groupsByName.get(name) ?? STARTING_TOOL_GROUP) !== STARTING_TOOL_GROUP);
}

/** Creates a loadout. `loaded` restores groups loaded earlier, in order; `core` is always loaded. */
export function createToolLoadout(mode: ToolLoadingMode, loaded: readonly string[] = []): ToolLoadout {
	parseToolLoading(mode);
	const order: ToolGroup[] = [];
	const check = (groups: readonly string[]) => {
		const unknown = groups.filter((group) => !(LOADABLE_TOOL_GROUPS as readonly string[]).includes(group));
		if (unknown.length) {
			throw new Error(`unknown_tool_group: ${unknown.join(", ")}; expected ${LOADABLE_TOOL_GROUPS.join(", ")}.`);
		}
		return [...new Set(groups as readonly ToolGroup[])];
	};
	for (const group of check(loaded)) order.push(group);
	const isLoaded = (group: ToolGroup) => group === STARTING_TOOL_GROUP || order.includes(group);
	const offeredOf = (group: ToolGroup, names: readonly string[]) =>
		(rosterByGroup.get(group) ?? []).filter((name) => names.includes(name));
	function visible(names: readonly string[]): readonly string[] {
		if (mode === "all") return names;
		// `core` is never hidden, so the loader appears only beside a loadable group's tool.
		if (!offersLoadableTools(names)) return [...names];
		const base = names.filter((name) => {
			const group = groupsByName.get(name);
			return group === undefined || group === STARTING_TOOL_GROUP;
		});
		return [...base.filter((name) => name !== TOOL_LOADER.name), TOOL_LOADER.name,
			...order.flatMap((group) => offeredOf(group, names))];
	}
	return {
		mode,
		visible,
		load(groups, offered) {
			const requested = check(groups);
			const before = new Set(visible(offered));
			const result: ToolLoadResult = { loaded: [], alreadyLoaded: [], unavailable: [], added: [] };
			for (const group of requested) {
				const wasLoaded = mode === "all" || isLoaded(group);
				if (!wasLoaded) order.push(group);
				if (offeredOf(group, offered).length === 0) result.unavailable.push(group);
				else (wasLoaded ? result.alreadyLoaded : result.loaded).push(group);
			}
			result.added = visible(offered).filter((name) => !before.has(name));
			return result;
		},
		groupOf: (name) => groupsByName.get(name),
		hiddenToolHint(name) {
			const group = groupsByName.get(name);
			if (mode === "all" || group === undefined || isLoaded(group)) return undefined;
			return `${name} is in tool group '${group}', which is not loaded. Call ${TOOL_LOADER.name} with groups: ['${group}'] first.`;
		},
		loaded: () => [STARTING_TOOL_GROUP, ...order],
	};
}
