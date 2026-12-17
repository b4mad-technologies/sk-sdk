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
	type AreaTool,
	type AreaView,
} from "./areas.ts";

export const AREA_HELP = [
	"sk area <area> [--group <group>]",
	"One topic area: its commands with one line each, then its pages in groups with counts.",
	"--group lists the pages of one group; open a page with sk docs <id>.",
	`Areas: ${CORE_AREAS.map((area) => area.id).join(", ")}, plus one per loaded plugin. Plain sk shows them with when to use each.`,
	"Text by default; --format json returns the view as one record. Opens no world.",
].join("\n");

/** Pages the docs index serves, with the metadata area rules read. */
export function servedAreaPages(): AreaPage[] {
	return listAuthoringDocs()
		.filter(isIndexedAuthoringDoc)
		.map((doc) => ({ id: doc.id, title: doc.title, kind: doc.kind, summary: doc.summary, audience: doc.audience ?? [], tags: doc.tags ?? [] }));
}

/** Command names and registries the areas sort. */
export interface AreaRegistries {
	readonly commands: readonly string[];
	readonly authorTools: readonly AreaTool[];
	readonly playerTools: readonly AreaTool[];
}

/** What one `sk area` call answers: the area view, or one group of it. */
export type AreaAnswer = { readonly view: AreaView } | { readonly area: string; readonly group: AreaGroup };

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

const parameters = Type.Object({
	group: Type.Optional(Type.String({ description: "List the pages of one group of this area, as the area view names it." })),
});

/** Core command group `sk area`, dispatched like any operation group. */
export const areaCommand = {
	name: "area",
	help: AREA_HELP,
	create({ areas: registries, plugins = [] }: { readonly areas: () => AreaRegistries; readonly plugins?: readonly AreaPlugin[] }) {
		const render = (outcome: { kind: string; value?: AreaAnswer }, ctx: { out: { format: string; rawHuman?(text: string): void; record(value: Record<string, unknown>): void } }) => {
			if (outcome.kind !== "ok" || outcome.value === undefined) return;
			const answer = outcome.value;
			const record = "view" in answer ? areaViewRecord(answer.view) : areaGroupRecord(answer.area, answer.group);
			const lines = "view" in answer ? renderAreaView(answer.view) : renderAreaGroup(answer.area, answer.group);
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
		return defineGroup({
			name: "area",
			description: "Commands and page groups of one topic area",
			children: [
				...CORE_AREAS.map((area) => verb(area.id, area.summary, (group) => answerArea(area, group, registries()))),
				...pluginAreas(plugins).map((plugin) =>
					verb(plugin.root.name, `${plugin.root.description} (plugin ${plugin.package})`, (group) => answerPluginArea(plugin, group)),
				),
			],
		});
	},
};

/** A plugin area has no page groups yet, so any --group is a usage error. */
export function answerPluginArea(plugin: AreaPlugin, group: string | undefined): AreaAnswer {
	if (group !== undefined) throw new OperationError("configuration", `sk area ${plugin.root.name}: this plugin ships no page groups. Run sk area ${plugin.root.name}.`);
	return { view: pluginAreaView(plugin) };
}
