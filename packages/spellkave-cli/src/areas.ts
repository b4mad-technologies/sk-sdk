// Topic areas: the first level of `sk` orientation. Plain `sk` lists the areas;
// `sk area <id>` shows one area's commands and page groups; `--group`
// lists one group's pages. Pages and commands get their area from metadata they
// already carry, so no list of pages is kept here. Tests require every served
// page and every command to land in exactly one area.

/** Stable ids of the core areas, in display order. */
export const CORE_AREA_IDS = ["start", "build", "play", "query", "worlds", "fix", "client"] as const;
export type CoreAreaId = (typeof CORE_AREA_IDS)[number];

/** One area row: its id and when to use it. */
export interface Area {
	readonly id: string;
	readonly summary: string;
}

export const CORE_AREAS: readonly Area[] = [
	{ id: "start", summary: "New here: build and play a first world, step by step" },
	{ id: "build", summary: "Author places, items, spells and rules in manifests" },
	{ id: "play", summary: "Act as a player, or run DM and player agents" },
	{ id: "query", summary: "Find and read rows in a bundle or a live world" },
	{ id: "worlds", summary: "Log in, choose a world or seat, config, roles and access" },
	{ id: "fix", summary: "A command or the world refused or behaved oddly" },
	{ id: "client", summary: "Server tables, reducers and views (developer reference)" },
];

/** The page metadata area rules read. */
export interface AreaPage {
	readonly id: string;
	readonly title: string;
	readonly kind: string;
	readonly summary?: string;
	readonly audience: readonly string[];
	readonly tags: readonly string[];
	/** Subsystem of a server reference page; groups it in place of its folder. */
	readonly system?: string;
}

const WORLD_TAGS = new Set(["login", "accounts", "profiles", "persona", "hosted", "grant", "role", "authority", "can-i", "privilege"]);
const QUERY_TAGS = new Set(["query", "inspect", "get", "describe", "who-is-where", "explore"]);
const PLAY_TAGS = new Set(["player", "playable"]);

/** The area of one page, from its id, kind, audience and tags. First rule wins. */
export function pageArea(page: AreaPage): CoreAreaId {
	const tags = page.tags.map((tag) => tag.toLowerCase());
	const has = (set: ReadonlySet<string>) => tags.some((tag) => set.has(tag));
	if (page.kind === "repair" || tags.includes("troubleshooting")) return "fix";
	if (page.id.startsWith("client/")) return "client";
	if (page.kind === "tutorial" || page.kind === "overview") return page.audience.every((a) => a === "developer") ? "client" : "start";
	// Pattern tags are the words of their title, so only their kind is read.
	if (page.kind === "pattern") return "build";
	if (has(WORLD_TAGS)) return "worlds";
	if (page.audience.includes("player") || has(PLAY_TAGS)) return "play";
	if (has(QUERY_TAGS)) return "query";
	return "build";
}

/**
 * Core and file commands: area and one line. A test holds this in step with
 * the command lists, so a new command cannot ship without an area.
 */
export const COMMAND_AREAS: Readonly<Record<string, { readonly area: CoreAreaId; readonly summary: string }>> = {
	// core
	tutorial: { area: "start", summary: "Check whether a world shows a tutorial's end state" },
	help: { area: "start", summary: "One command's purpose and flags" },
	list: { area: "start", summary: "Every registry tool and plugin verb" },
	tools: { area: "start", summary: "Alias for sk list" },
	version: { area: "start", summary: "Installed CLI, docs, bindings and plugin versions" },
	plugin: { area: "start", summary: "Loaded plugins and their versions" },
	tool: { area: "start", summary: "Call a registry tool by its full name" },
	apply: { area: "build", summary: "Apply a directory of manifests as one applyset" },
	agent: { area: "play", summary: "Start a DM, player or tester agent" },
	session: { area: "play", summary: "List or stop local player-session daemons" },
	events: { area: "play", summary: "Drain pending world-push events" },
	get: { area: "query", summary: "List or fetch an authored instance row" },
	describe: { area: "query", summary: "One entity with its belongings and place" },
	explain: { area: "query", summary: "Explain a role, verb, table, view or reducer" },
	explore: { area: "query", summary: "Search and inspect rows of a bundle or world" },
	login: { area: "worlds", summary: "Sign in to a hosted world" },
	logout: { area: "worlds", summary: "Forget a signed-in profile" },
	config: { area: "worlds", summary: "Defaults, profiles and the selected world" },
	world: { area: "worlds", summary: "Manage hosted worlds and local profiles" },
	machine: { area: "worlds", summary: "Manage machine applications and rotate secrets" },
	audit: { area: "worlds", summary: "Read the World API journal and the withdrawal and deletion notices" },
	seat: { area: "worlds", summary: "List, claim or show your playable seat" },
	player: { area: "worlds", summary: "Create a player profile" },
	"can-i": { area: "worlds", summary: "Ask whether a body may act on a target" },
	grant: { area: "worlds", summary: "Bind a subject to a role over an extent" },
	grants: { area: "worlds", summary: "List, export, restore or hand over role bindings" },
	revoke: { area: "worlds", summary: "Remove one role binding" },
	// file
	authoring: { area: "build", summary: "Prepare the SDK authoring corpus" },
	validate: { area: "build", summary: "Validate a manifest" },
	lint: { area: "build", summary: "Lint a manifest for non-fatal smells" },
	patch: { area: "build", summary: "Apply one named patch op to a manifest file" },
	render: { area: "build", summary: "Render a JSON manifest to TOML" },
	seed: { area: "build", summary: "Load compiled manifests into a running world" },
	"map-render": { area: "build", summary: "Draw a place graph as SVG or HTML" },
	delta: { area: "query", summary: "Inspect or export a delta offline" },
	inspect: { area: "query", summary: "Explore a bundle from row kinds to row detail" },
	"map-inspect": { area: "query", summary: "Report a place graph's shape and reachability" },
	skill: { area: "start", summary: "The agent skill as a SKILL.md file" },
	area: { area: "start", summary: "Commands and page groups of one topic area" },
	// registry tools that read best as their own line
	docs: { area: "start", summary: "Open or search the guides by id or question" },
	query: { area: "query", summary: "Query the rows of a bundle or a live world" },
};

/** Registry tool groups: AUTHOR tools carry a group; PLAYER tools play. */
export const TOOL_GROUP_AREAS: Readonly<Record<string, CoreAreaId>> = {
	core: "build",
	actions: "build",
	map: "build",
	catalog: "build",
	inventory: "build",
	scenes: "build",
	release: "build",
	access: "worlds",
	feedback: "fix",
};

/** A registry tool as area views see it. */
export interface AreaTool {
	readonly name: string;
	readonly group?: string;
}

/** The area of a registry tool. `docs` opens the guidance, so it starts. */
export function toolArea(tool: AreaTool, player: boolean): CoreAreaId | undefined {
	if (player) return "play";
	if (tool.name === "spellkave_docs") return "start";
	if (tool.name === "spellkave_query" || tool.name === "spellkave_get" || tool.name === "spellkave_explain") return "query";
	return tool.group === undefined ? undefined : TOOL_GROUP_AREAS[tool.group];
}

/**
 * Pages of one group in an area: a server page's subsystem (`actions-and-outcomes`),
 * else a folder (`patterns/`), else a page kind.
 */
export function pageGroupKey(page: AreaPage): string {
	if (page.system) return page.system.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
	const slash = page.id.lastIndexOf("/");
	return slash < 0 ? page.kind : page.id.slice(0, slash + 1);
}

export interface AreaGroup {
	readonly key: string;
	readonly pages: readonly AreaPage[];
}

/** Groups of an area's pages, largest first, then by key. */
export function areaGroups(pages: readonly AreaPage[]): AreaGroup[] {
	const groups = new Map<string, AreaPage[]>();
	for (const page of pages) {
		const key = pageGroupKey(page);
		groups.set(key, [...(groups.get(key) ?? []), page]);
	}
	return [...groups]
		.map(([key, members]) => ({ key, pages: [...members].sort((a, b) => a.id.localeCompare(b.id)) }))
		.sort((a, b) => b.pages.length - a.pages.length || a.key.localeCompare(b.key));
}

/** One command line of an area view. */
export interface AreaCommandLine {
	readonly command: string;
	readonly summary: string;
}

/** Registry tools of one area, summarized per group so the view stays short. */
export interface AreaToolGroup {
	readonly group: string;
	readonly tools: readonly string[];
}

/** Everything an area view shows. */
export interface AreaView {
	readonly area: Area;
	readonly source: string;
	readonly commands: readonly AreaCommandLine[];
	readonly toolGroups: readonly AreaToolGroup[];
	readonly groups: readonly AreaGroup[];
	/** How to open one listed page; `<id>` stands for its id. */
	readonly openPage: string;
	readonly note?: string;
}

/** Inputs an area view reads: pages, command lists and registries. */
export interface AreaSources {
	readonly pages: readonly AreaPage[];
	readonly commands: readonly string[];
	readonly authorTools: readonly AreaTool[];
	readonly playerTools: readonly AreaTool[];
}

const shortTool = (name: string) => name.replace(/^spellkave_/, "");

/** The error text and query of the fix area's worked example; a test holds the ranking. */
export const FIX_EXAMPLE = {
	error: "r_manipulate: … — predicate_rejected: … its predicate evaluated false",
	query: "predicate_rejected: its predicate evaluated false",
	page: "empty-predicate-source",
} as const;

/** One worked example per area where a first call is easy to get wrong. */
const AREA_NOTES: Partial<Record<CoreAreaId, string>> = {
	fix: `Example: an act is refused with "${FIX_EXAMPLE.error}". Run sk docs --query "${FIX_EXAMPLE.query}"; the first hit is the repair ${FIX_EXAMPLE.page}. Paste your own error text the same way.`,
};

/** Build one core area's view. */
export function coreAreaView(area: Area, sources: AreaSources): AreaView {
	const named = new Set([
		...sources.commands,
		...[...sources.authorTools, ...sources.playerTools].map((tool) => shortTool(tool.name)).filter((name) => COMMAND_AREAS[name] !== undefined),
	]);
	const commands = [...named]
		.filter((name) => COMMAND_AREAS[name]?.area === area.id)
		.map((name) => ({ command: `sk ${name}`, summary: COMMAND_AREAS[name]!.summary }));
	const toolGroups = new Map<string, string[]>();
	for (const [tools, player] of [[sources.authorTools, false], [sources.playerTools, true]] as const) {
		for (const tool of tools) {
			// A tool with its own core command line is listed once, as that command.
			if (toolArea(tool, player) !== area.id || named.has(shortTool(tool.name))) continue;
			const group = player ? "player" : (tool.group ?? "other");
			toolGroups.set(group, [...(toolGroups.get(group) ?? []), shortTool(tool.name)]);
		}
	}
	return {
		area,
		source: "core",
		commands,
		toolGroups: [...toolGroups].map(([group, tools]) => ({ group, tools: [...tools].sort() })),
		groups: areaGroups(sources.pages.filter((page) => pageArea(page) === area.id)),
		openPage: "sk docs <id>",
		...(AREA_NOTES[area.id as CoreAreaId] ? { note: AREA_NOTES[area.id as CoreAreaId] } : {}),
	};
}

/** A loaded plugin as area views see it: its package and command tree. */
export interface AreaPlugin {
	readonly package: string;
	readonly root: AreaPluginNode & { readonly kind: "group" };
	readonly docs?: readonly AreaPluginDoc[];
}

/** One doc page a plugin ships. */
export interface AreaPluginDoc {
	readonly id: string;
	readonly title: string;
	readonly summary: string;
	readonly kind?: string;
	readonly body: string;
}

/** A plugin page as area views list it; its kind groups it, guide by default. */
export function pluginAreaPages(plugin: AreaPlugin): AreaPage[] {
	return (plugin.docs ?? []).map((doc) => ({ id: doc.id, title: doc.title, kind: doc.kind ?? "guide", summary: doc.summary, audience: [], tags: [] }));
}

/** One node of a plugin command tree. */
export interface AreaPluginNode {
	readonly kind: "group" | "verb";
	readonly name: string;
	readonly description: string;
	readonly children?: readonly AreaPluginNode[];
}

/** A plugin's area: its root name and description, as plain `sk` shows them. */
export function pluginArea(plugin: AreaPlugin): Area {
	return { id: plugin.root.name, summary: plugin.root.description };
}

/** Plugins whose root name would shadow a core area are left out of the areas. */
export function pluginAreas<P extends AreaPlugin>(plugins: readonly P[]): P[] {
	const core = new Set<string>(CORE_AREA_IDS);
	return plugins.filter((plugin) => !core.has(plugin.root.name));
}

/** A plugin's area view: every command of its tree with one line each. */
export function pluginAreaView(plugin: AreaPlugin): AreaView {
	const commands: AreaCommandLine[] = [];
	const walk = (node: AreaPluginNode, path: string) => {
		for (const child of node.children ?? []) {
			const command = `${path} ${child.name}`;
			if (child.kind === "group") walk(child, command);
			else commands.push({ command, summary: child.description });
		}
	};
	walk(plugin.root, `sk ${plugin.root.name}`);
	const groups = areaGroups(pluginAreaPages(plugin)).map((group) => ({ key: group.key, pages: group.pages }));
	return {
		area: pluginArea(plugin),
		source: plugin.package,
		commands,
		toolGroups: [],
		groups,
		openPage: `sk area ${plugin.root.name} --page <id>`,
		...(groups.length === 0
			? { note: `This plugin ships no doc pages. Run sk help ${plugin.root.name} <command> for one command's flags.` }
			: {}),
	};
}

/** The command that lists one group of an area. */
export function groupCommand(area: string, key: string): string {
	return `sk area ${area} --group ${key}`;
}

const pad = (text: string, width: number) => (text.length >= width ? `${text} ` : text.padEnd(width));
const cut = (text: string, width: number) => (text.length <= width ? text : `${text.slice(0, width - 1)}…`);

/** Comma-separated names wrapped under their label; no name is cut. */
function wrapList(label: string, names: readonly string[], width: number): string[] {
	const lines: string[] = [];
	let line = label;
	for (const [index, name] of names.entries()) {
		const piece = name + (index < names.length - 1 ? "," : "");
		if (line.length + piece.length > width && line.trim() !== label.trim()) {
			lines.push(line.trimEnd());
			line = " ".repeat(6);
		}
		line += `${piece} `;
	}
	lines.push(line.trimEnd());
	return lines;
}

/** Text lines of an area view: commands first, then page groups with counts. */
export function renderAreaView(view: AreaView): string[] {
	const pages = view.groups.reduce((sum, group) => sum + group.pages.length, 0);
	const lines = [`${view.area.id} — ${view.area.summary}${view.source === "core" ? "" : ` (plugin ${view.source})`}`];
	if (view.commands.length > 0 || view.toolGroups.length > 0) {
		lines.push("", "Commands (sk help <command> for flags):");
		const width = Math.max(0, ...view.commands.map((line) => line.command.length)) + 2;
		for (const line of view.commands) lines.push(`  ${pad(line.command, width)}${cut(line.summary, Math.max(40, 110 - width))}`);
		for (const group of view.toolGroups) lines.push(...wrapList(`  ${group.group} tools (${group.tools.length}): `, group.tools, 100));
	}
	if (view.groups.length > 0) {
		lines.push("", `Pages (${pages}):`, "  GROUP                          PAGES  E.G.");
		for (const group of view.groups) {
			const example = group.pages[0] ? cut(group.pages[0].title, 44) : "";
			lines.push(`  ${pad(group.key, 31)}${pad(String(group.pages.length), 7)}${example}`);
		}
		const first = view.groups[0]!.key;
		// A worked example sits right above the next steps it illustrates.
		if (view.note) lines.push("", view.note);
		lines.push("", `Next: ${groupCommand(view.area.id, first)} · ${view.openPage} · sk docs --query "<question>"`);
	} else if (view.note) lines.push("", view.note);
	return lines;
}

/** Structured form of an area view for --format json. */
export function areaViewRecord(view: AreaView): Record<string, unknown> {
	return {
		kind: "docs_area",
		area: view.area.id,
		summary: view.area.summary,
		source: view.source,
		commands: view.commands,
		tool_groups: view.toolGroups,
		groups: view.groups.map((group) => ({ group: group.key, pages: group.pages.length, list: groupCommand(view.area.id, group.key) })),
		...(view.note ? { note: view.note } : {}),
	};
}

/** Text lines listing one group's pages. */
export function renderAreaGroup(area: string, group: AreaGroup, openPage = "sk docs <id>"): string[] {
	return [
		`${area} / ${group.key}: ${group.pages.length} pages. Open one with ${openPage}.`,
		"id | title",
		...group.pages.map((page) => `${page.id} | ${cut(page.title, 90)}`),
	];
}

/** Structured form of one group listing. */
export function areaGroupRecord(area: string, group: AreaGroup): Record<string, unknown> {
	return { kind: "docs_area_group", area, group: group.key, pages: group.pages.map((page) => ({ id: page.id, title: page.title, kind: page.kind })) };
}
