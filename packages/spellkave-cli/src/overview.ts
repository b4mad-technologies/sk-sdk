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

/** The installed program, as the first line of plain `sk` names it. */
export interface OverviewProgram {
	readonly version: string | null;
	/** Executable path, with the home directory shown as `~`. */
	readonly path: string;
}

/** Marks where SKILL.md takes the live area table; the file shows a fallback sentence there. */
export const AREA_TABLE_START = "<!-- sk:areas -->";
export const AREA_TABLE_END = "<!-- /sk:areas -->";

/** The area table as text lines. */
export function areaTableLines(areas: readonly OverviewArea[]): string[] {
	const idWidth = Math.max(4, ...areas.map((area) => area.id.length)) + 2;
	const summary = (area: OverviewArea) => (area.source === "core" ? area.summary : `${area.summary} [plugin]`);
	const summaryWidth = Math.max(11, ...areas.map((area) => summary(area).length)) + 2;
	return [
		`${"AREA".padEnd(idWidth)}${"WHEN TO USE".padEnd(summaryWidth)}OPEN`,
		...areas.map((area) => `${area.id.padEnd(idWidth)}${summary(area).padEnd(summaryWidth)}${area.open}`),
	];
}

/** SKILL.md split into front matter and body, with the live area table in the body. */
export interface RenderedSkill {
	readonly frontMatter: string;
	readonly body: string;
}

/** Put the live area table between the SKILL.md markers; text without markers stays as is. */
export function renderSkill(skill: string, areas: readonly OverviewArea[]): RenderedSkill {
	const match = /^(---\n[\s\S]*?\n---\n)\n?([\s\S]*)$/.exec(skill);
	const frontMatter = match?.[1] ?? "";
	let body = match?.[2] ?? skill;
	const start = body.indexOf(AREA_TABLE_START), end = body.indexOf(AREA_TABLE_END);
	if (start >= 0 && end > start) {
		body = `${body.slice(0, start)}${areaTableLines(areas).join("\n")}${body.slice(end + AREA_TABLE_END.length)}`;
	}
	return { frontMatter, body: body.trimEnd() };
}

/** `sk skill`: the SKILL.md file with the live area table, ready to save. */
export function skillFileText(skill: string, areas: readonly OverviewArea[]): string {
	const rendered = renderSkill(skill, areas);
	return `${rendered.frontMatter}\n${rendered.body}\n`;
}

/** One context line: values only; JSON keeps where each came from. */
function contextLine(context: OverviewContext): string {
	const sessions = context.sessions.length === 0
		? "none"
		: context.sessions.map((session) => `${session.actor} @ ${session.db} (${session.url})`).join(", ");
	const stale = context.staleSessions > 0 ? ` · stale session sockets ${context.staleSessions} (sk session list)` : "";
	return `Context: workspace ${context.workspace.value} · target ${context.target.value} · bundle ${context.defaultBundle.value} · player sessions ${sessions}${stale}`;
}

/** The text of plain `sk`: program line, context line, then the skill with the live areas. */
export function overviewLines(context: OverviewContext, areas: readonly OverviewArea[], skill: string, program: OverviewProgram): string[] {
	return [
		`sk ${program.version ?? "(unknown version)"} at ${program.path} — author, play and run Spellkave worlds from the shell.`,
		contextLine(context),
		"",
		...renderSkill(skill, areas).body.split("\n"),
	];
}

/** The structured record of plain `sk` for --format json and toon. */
export function overviewRecord(context: OverviewContext, areas: readonly OverviewArea[], skill?: string, program?: OverviewProgram): Record<string, unknown> {
	return {
		kind: "overview",
		...(program ? { program } : {}),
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
		...(skill === undefined ? {} : { skill: renderSkill(skill, areas).body }),
	};
}
