// `sk area <id> [--group <group>]`: the second and third level of `sk`
// orientation. One verb per area, so `sk help area` lists the areas. It reads
// the served page metadata and command registries and opens no world.
import { defineGroup, operationVerb } from "@spellkave/cli-plugin";
import { isIndexedAuthoringDoc, listAuthoringDocs } from "@spellkave/author-tools";
import { defineOperation, OperationError } from "@spellkave/tool-contracts/operation";
import { Type } from "typebox";
import {
	areaGroupRecord,
	areaViewRecord,
	CORE_AREAS,
	coreAreaView,
	renderAreaGroup,
	renderAreaView,
	type Area,
	type AreaGroup,
	pluginAreas,
	pluginAreaView,
	type AreaPage,
	type AreaPlugin,
	type AreaPluginDoc,
	type AreaTool,
	type AreaView,
} from "./areas.ts";

export const AREA_HELP = [
	"sk area <area> [--group <group>]",
	"One topic area: its commands with one line each, then its pages in groups with counts.",
	"--group lists the pages of one group; open a page with sk docs <id>, or a plugin page with --page <id>.",
	`Areas: ${CORE_AREAS.map((area) => area.id).join(", ")}, plus one per loaded plugin. Plain sk shows them with when to use each.`,
	"Text by default; --format json returns the view as one record. Opens no world.",
].join("\n");

/** Pages the docs index serves, with the metadata area rules read. */
export function servedAreaPages(): AreaPage[] {
	return listAuthoringDocs()
		.filter(isIndexedAuthoringDoc)
		.map((doc) => ({ id: doc.id, title: doc.title, kind: doc.kind, summary: doc.summary, audience: doc.audience ?? [], tags: doc.tags ?? [], ...(doc.system ? { system: doc.system } : {}) }));
}

/** Command names and registries the areas sort. */
export interface AreaRegistries {
	readonly commands: readonly string[];
	readonly authorTools: readonly AreaTool[];
	readonly playerTools: readonly AreaTool[];
}

/** What one `sk area` call answers: the area view, one group of it, or one plugin page. */
export type AreaAnswer =
	| { readonly view: AreaView }
	| { readonly area: string; readonly group: AreaGroup; readonly openPage?: string }
	| { readonly area: string; readonly page: AreaPluginDoc };

/** Answer one area request; an unknown group is a usage error naming the valid ones. */
export function answerArea(area: Area, group: string | undefined, registries: AreaRegistries, pages: readonly AreaPage[] = servedAreaPages()): AreaAnswer {
	const view = coreAreaView(area, { pages, ...registries });
	if (group === undefined) return { view };
	const found = view.groups.find((candidate) => candidate.key === group);
	if (found === undefined) {
		throw new OperationError("configuration", `sk area ${area.id}: unknown group ${JSON.stringify(group)}. Groups: ${view.groups.map((candidate) => candidate.key).join(", ")}.`);
	}
	return { area: area.id, group: found };
}

const group = Type.Optional(Type.String({ description: "List the pages of one group of this area, as the area view names it." }));
const parameters = Type.Object({ group });
const pluginParameters = Type.Object({
	group,
	page: Type.Optional(Type.String({ description: "Print one doc page the plugin ships, by its id." })),
});

/** Core command group `sk area`, dispatched like any operation group. */
export const areaCommand = {
	name: "area",
	help: AREA_HELP,
	create({ areas: registries, plugins = [] }: { readonly areas: () => AreaRegistries; readonly plugins?: readonly AreaPlugin[] }) {
		const render = (outcome: { kind: string; value?: AreaAnswer }, ctx: { out: { format: string; rawHuman?(text: string): void; record(value: Record<string, unknown>): void } }) => {
			if (outcome.kind !== "ok" || outcome.value === undefined) return;
			const answer = outcome.value;
			const { record, lines } = presentArea(answer);
			if (ctx.out.format === "human" && ctx.out.rawHuman) ctx.out.rawHuman(lines.join("\n"));
			else ctx.out.record(record);
		};
		const verb = (name: string, description: string, answer: (group: string | undefined) => AreaAnswer) =>
			operationVerb(
				defineOperation({
					world: "none",
					name,
					description,
					parameters,
					async run(params) {
						return { kind: "ok" as const, value: answer(params.group) };
					},
				}),
				{ render },
			);
		const pluginVerb = (plugin: AreaPlugin) =>
			operationVerb(
				defineOperation({
					world: "none",
					name: plugin.root.name,
					description: `${plugin.root.description} (plugin ${plugin.package})`,
					parameters: pluginParameters,
					async run(params) {
						return { kind: "ok" as const, value: answerPluginArea(plugin, params.group, params.page) };
					},
				}),
				{ render },
			);
		return defineGroup({
			name: "area",
			description: "Commands and page groups of one topic area",
			children: [
				...CORE_AREAS.map((area) => verb(area.id, area.summary, (group) => answerArea(area, group, registries()))),
				...pluginAreas(plugins).map(pluginVerb),
			],
		});
	},
};

/** Text and record of one answer. */
export function presentArea(answer: AreaAnswer): { record: Record<string, unknown>; lines: string[] } {
	if ("view" in answer) return { record: areaViewRecord(answer.view), lines: renderAreaView(answer.view) };
	if ("page" in answer) {
		const { page } = answer;
		return {
			record: { kind: "docs_area_page", area: answer.area, id: page.id, title: page.title, summary: page.summary, page_kind: page.kind ?? "guide", body: page.body },
			lines: [page.body.trimEnd()],
		};
	}
	return { record: areaGroupRecord(answer.area, answer.group), lines: renderAreaGroup(answer.area, answer.group, answer.openPage) };
}

/** One plugin area: its view, one page group, or one page. */
export function answerPluginArea(plugin: AreaPlugin, group: string | undefined, page?: string): AreaAnswer {
	const name = plugin.root.name;
	if (group !== undefined && page !== undefined) throw new OperationError("configuration", `sk area ${name}: use --group or --page, not both.`);
	const view = pluginAreaView(plugin);
	if (page !== undefined) {
		const doc = plugin.docs?.find((candidate) => candidate.id === page);
		if (doc === undefined) {
			const ids = (plugin.docs ?? []).map((candidate) => candidate.id);
			throw new OperationError("configuration", `sk area ${name}: unknown page ${JSON.stringify(page)}. ${ids.length ? `Pages: ${ids.join(", ")}.` : "This plugin ships no doc pages."}`);
		}
		return { area: name, page: doc };
	}
	if (group === undefined) return { view };
	const found = view.groups.find((candidate) => candidate.key === group);
	if (found === undefined) {
		const keys = view.groups.map((candidate) => candidate.key);
		throw new OperationError("configuration", `sk area ${name}: unknown group ${JSON.stringify(group)}. ${keys.length ? `Groups: ${keys.join(", ")}.` : `This plugin ships no page groups. Run sk area ${name}.`}`);
	}
	return { area: name, group: found, openPage: view.openPage };
}
