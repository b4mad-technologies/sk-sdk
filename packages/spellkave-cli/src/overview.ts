// Plain `sk`: the first level of orientation. One screen with the current
// context, one direct line for newcomers and the topic areas, each with when
// to use it and the command that opens it. Text and JSON carry the same facts.
import { CORE_AREAS, pluginArea, pluginAreas, type Area, type AreaPlugin } from "./areas.ts";

/** One resolved setting and where its value came from. */
export interface OverviewSetting {
	readonly value: string;
	readonly source: string;
}

/** The context plain `sk` reports. */
export interface OverviewContext {
	readonly workspace: OverviewSetting;
	readonly target: OverviewSetting;
	readonly defaultBundle: OverviewSetting;
	readonly format: OverviewSetting;
	readonly sessions: readonly { readonly actor: string; readonly db: string; readonly url: string }[];
	readonly staleSessions: number;
}

/** One overview row: an area and the command that opens it. */
export interface OverviewArea extends Area {
	readonly open: string;
	/** `core`, or the package of the plugin that adds the area. */
	readonly source: string;
}

export const OVERVIEW_TITLE = "sk — author, play and run Spellkave worlds from the shell.";
export const NEWCOMER_COMMAND = "sk docs first-life";

/** Core areas as overview rows. */
export function coreOverviewAreas(): OverviewArea[] {
	return CORE_AREAS.map((area) => ({ ...area, open: `sk area ${area.id}`, source: "core" }));
}

/** One row per loaded plugin, after the core areas. */
export function pluginOverviewAreas(plugins: readonly AreaPlugin[]): OverviewArea[] {
	return pluginAreas(plugins).map((plugin) => ({ ...pluginArea(plugin), open: `sk area ${plugin.root.name}`, source: plugin.package }));
}

const NEXT = [
	"sk area <area> — commands and page groups of one area",
	"sk docs --query \"<question>\" — search every page",
	"sk help <command> — one command's purpose and flags",
];

/** The text lines of plain `sk`. */
export function overviewLines(context: OverviewContext, areas: readonly OverviewArea[]): string[] {
	const setting = (label: string, item: OverviewSetting) => `${label} ${item.value} (${item.source})`;
	const lines = [
		OVERVIEW_TITLE,
		"",
		"Current context:",
		`  ${setting("Author workspace:", context.workspace)}`,
		`  ${setting("Local target:", context.target)}`,
		`  ${setting("Default bundle for writes:", context.defaultBundle)}`,
		`  ${setting("Output format:", context.format)}`,
		`  Player sessions: ${context.sessions.length === 0 ? "none" : `${context.sessions.length} connected`}`,
		...context.sessions.map((session) => `    ${session.actor} @ ${session.db} (${session.url})`),
		...(context.staleSessions > 0 ? [`  Stale session sockets: ${context.staleSessions} (run sk session list)`] : []),
		"",
		`New here: ${NEWCOMER_COMMAND} — build and play a world, one chapter at a time`,
		"",
	];
	const idWidth = Math.max(4, ...areas.map((area) => area.id.length)) + 2;
	const summary = (area: OverviewArea) => (area.source === "core" ? area.summary : `${area.summary} [plugin]`);
	const summaryWidth = Math.max(11, ...areas.map((area) => summary(area).length)) + 2;
	lines.push(`${"AREA".padEnd(idWidth)}${"WHEN TO USE".padEnd(summaryWidth)}OPEN`);
	for (const area of areas) lines.push(`${area.id.padEnd(idWidth)}${summary(area).padEnd(summaryWidth)}${area.open}`);
	lines.push("", "Next:", ...NEXT.map((line) => `  ${line}`));
	lines.push("", "Add --format json for this overview as data. sk help lists every command.");
	return lines;
}

/** The structured record of plain `sk` for --format json and toon. */
export function overviewRecord(context: OverviewContext, areas: readonly OverviewArea[]): Record<string, unknown> {
	return {
		kind: "overview",
		context: {
			workspace: context.workspace,
			target: context.target,
			default_bundle: context.defaultBundle,
			format: context.format,
			player_sessions: context.sessions,
			stale_session_sockets: context.staleSessions,
		},
		new_here: NEWCOMER_COMMAND,
		areas: areas.map((area) => ({ id: area.id, summary: area.summary, open: area.open, source: area.source })),
		next: NEXT.map((line) => line.split(" — ")[0]),
	};
}
