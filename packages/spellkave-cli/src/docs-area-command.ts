// `sk docs --area <id> [--group <key>]`: the second and third level of `sk`
// orientation. It reads the served page metadata and command registries; it
// opens no world and leaves every other `sk docs` form to the docs tool.
import { isIndexedAuthoringDoc, listAuthoringDocs } from "@spellkave/author-tools";
import {
	areaGroupRecord,
	areaViewRecord,
	CORE_AREAS,
	coreAreaView,
	renderAreaGroup,
	renderAreaView,
	type AreaPage,
	type AreaSources,
	type AreaTool,
} from "./areas.ts";
import { UsageError } from "./args.ts";

/** CLI-only `sk docs` examples; `sk help docs` prints them after the tool's own. */
export const DOCS_AREA_EXAMPLES: readonly { command: string; description: string }[] = [
	{ command: "sk docs --area build", description: "one topic area: its commands and page groups with counts" },
	{ command: "sk docs --area build --group patterns/", description: "the pages of one group in an area" },
];

/** True when a `sk docs` argument list asks for an area view. */
export function isDocsAreaRequest(args: readonly string[]): boolean {
	return args.some((arg) => arg === "--area" || arg.startsWith("--area="));
}

function flagValue(args: readonly string[], flag: string): string | undefined {
	for (let index = 0; index < args.length; index += 1) {
		const arg = args[index]!;
		if (arg === flag) {
			const value = args[index + 1];
			if (value === undefined || value.startsWith("--")) throw new UsageError(`${flag}: expected a value.`);
			return value;
		}
		if (arg.startsWith(`${flag}=`)) return arg.slice(flag.length + 1);
	}
	return undefined;
}

/** Pages the docs index serves, with the metadata area rules read. */
export function servedAreaPages(): AreaPage[] {
	return listAuthoringDocs()
		.filter(isIndexedAuthoringDoc)
		.map((doc) => ({ id: doc.id, title: doc.title, kind: doc.kind, summary: doc.summary, audience: doc.audience ?? [], tags: doc.tags ?? [] }));
}

/** Parsed `sk docs --area` request. */
export interface DocsAreaRequest {
	readonly area: string;
	readonly group?: string;
}

/** Parse `--area` and `--group`; any other argument is a usage error. */
export function parseDocsAreaArgs(args: readonly string[]): DocsAreaRequest {
	const area = flagValue(args, "--area");
	const group = flagValue(args, "--group");
	const known = new Set(["--area", "--group"]);
	for (let index = 0; index < args.length; index += 1) {
		const arg = args[index]!;
		if (known.has(arg)) { index += 1; continue; }
		if ([...known].some((flag) => arg.startsWith(`${flag}=`))) continue;
		throw new UsageError(`sk docs --area: unexpected argument ${JSON.stringify(arg)}. Use sk docs --area <area> [--group <group>].`);
	}
	if (area === undefined) throw new UsageError("sk docs --area: expected an area.");
	return { area, ...(group === undefined ? {} : { group }) };
}

/** Output ports: text lines or one structured record. */
export interface DocsAreaOutput {
	readonly structured: boolean;
	line(text: string): void;
	record(value: Record<string, unknown>): void;
}

/** Inputs besides the pages: the command names and tool registries. */
export interface DocsAreaRegistries {
	readonly commands: readonly string[];
	readonly authorTools: readonly AreaTool[];
	readonly playerTools: readonly AreaTool[];
}

/** Answer one `sk docs --area` request. */
export function runDocsArea(args: readonly string[], registries: DocsAreaRegistries, out: DocsAreaOutput, pages: readonly AreaPage[] = servedAreaPages()): void {
	const request = parseDocsAreaArgs(args);
	const area = CORE_AREAS.find((candidate) => candidate.id === request.area);
	const names = CORE_AREAS.map((candidate) => candidate.id).join(", ");
	if (area === undefined) throw new UsageError(`sk docs --area: unknown area ${JSON.stringify(request.area)}. Areas: ${names}. Run sk for the overview.`);
	const sources: AreaSources = { pages, ...registries };
	const view = coreAreaView(area, sources);
	if (request.group === undefined) {
		if (out.structured) out.record(areaViewRecord(view));
		else for (const text of renderAreaView(view)) out.line(text);
		return;
	}
	const group = view.groups.find((candidate) => candidate.key === request.group);
	if (group === undefined) {
		throw new UsageError(`sk docs --area ${area.id}: unknown group ${JSON.stringify(request.group)}. Groups: ${view.groups.map((candidate) => candidate.key).join(", ")}.`);
	}
	if (out.structured) out.record(areaGroupRecord(area.id, group));
	else for (const text of renderAreaGroup(area.id, group)) out.line(text);
}
