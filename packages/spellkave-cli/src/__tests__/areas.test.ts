import { authorFacingToolDefinitions, getAuthoringDoc, queryAuthoringDocs } from "@spellkave/author-tools";
import { playerFacingToolDefinitions } from "@spellkave/host/player-tools";
import { defineGroup, definePlugin, operationVerb } from "@spellkave/cli-plugin";
import { defineOperation } from "@spellkave/tool-contracts/operation";
import { Type } from "typebox";
import { describe, expect, it, vi } from "vitest";
import {
	COMMAND_AREAS,
	CORE_AREA_IDS,
	CORE_AREAS,
	coreAreaView,
	pageArea,
	toolArea,
	type AreaPage,
} from "../areas.ts";
import { CORE_COMMANDS, docsAreaRegistries, EXIT_OK, EXIT_USAGE, FILE_COMMAND_NAMES, runCli } from "../cli.ts";
import { answerArea, servedAreaPages } from "../area-command.ts";
import { areaGroupRecord, areaGroups, areaViewRecord, FIX_EXAMPLE, renderAreaGroup, renderAreaView } from "../areas.ts";
import { collect } from "./helpers.ts";

const pages = servedAreaPages();
const registries = docsAreaRegistries();

function capture(args: string[], structured = false) {
	const area = CORE_AREAS.find((candidate) => candidate.id === args[0])!;
	const answer = answerArea(area, args[1], registries, pages);
	if ("view" in answer) return structured ? areaViewRecord(answer.view) : renderAreaView(answer.view);
	if (!("group" in answer)) throw new Error("core areas answer no pages");
	return structured ? areaGroupRecord(answer.area, answer.group) : renderAreaGroup(answer.area, answer.group);
}
const record = (args: string[]) => capture(args, true) as Record<string, unknown>;
const text = (args: string[]) => capture(args) as string[];

describe("topic areas", () => {
	it("gives every served page exactly one core area, and leaves no area empty", () => {
		expect(pages.length).toBeGreaterThan(100);
		const counts = new Map<string, number>();
		for (const page of pages) {
			const area = pageArea(page);
			expect(CORE_AREA_IDS, page.id).toContain(area);
			counts.set(area, (counts.get(area) ?? 0) + 1);
		}
		for (const id of CORE_AREA_IDS) expect(counts.get(id) ?? 0, id).toBeGreaterThan(0);
	});

	it("reaches every served page from the area list through an area view and one group listing", () => {
		const unreached: string[] = [];
		for (const area of CORE_AREAS) {
			const view = record([area.id]) as unknown as { groups: { group: string; list: string }[] };
			const listed = new Set<string>();
			for (const group of view.groups) {
				expect(group.list).toBe(`sk area ${area.id} --group ${group.group}`);
				const listing = record([area.id, group.group]) as unknown as { pages: { id: string }[] };
				for (const page of listing.pages) listed.add(page.id);
			}
			for (const page of pages.filter((candidate) => pageArea(candidate) === area.id)) if (!listed.has(page.id)) unreached.push(page.id);
		}
		expect(unreached).toEqual([]);
	});

	it("gives every core and file command an area and one line", () => {
		for (const name of [...CORE_COMMANDS, ...FILE_COMMAND_NAMES]) {
			expect(COMMAND_AREAS[name], name).toBeDefined();
			expect(COMMAND_AREAS[name]!.summary.length, name).toBeGreaterThan(0);
		}
		const tools = new Set([...authorFacingToolDefinitions, ...playerFacingToolDefinitions].map((def) => def.name.replace(/^spellkave_/, "")));
		const commands = new Set<string>([...CORE_COMMANDS, ...FILE_COMMAND_NAMES]);
		for (const name of Object.keys(COMMAND_AREAS)) expect(commands.has(name) || tools.has(name), name).toBe(true);
	});

	it("gives every registry tool an area", () => {
		for (const def of authorFacingToolDefinitions) expect(toolArea(def, false), def.name).toBeDefined();
		for (const def of playerFacingToolDefinitions) expect(toolArea(def, true), def.name).toBe("play");
	});

	it("names every command and tool in exactly one area view", () => {
		const seen = new Map<string, string>();
		for (const area of CORE_AREAS) {
			const view = coreAreaView(area, { pages, ...registries });
			const names = [...view.commands.map((line) => line.command.replace(/^sk /, "")), ...view.toolGroups.flatMap((group) => group.tools)];
			for (const name of names) {
				expect(seen.get(name), `${name} in ${area.id}`).toBeUndefined();
				seen.set(name, area.id);
			}
		}
		for (const name of [...CORE_COMMANDS, ...FILE_COMMAND_NAMES]) expect(seen.has(name), name).toBe(true);
		for (const def of [...authorFacingToolDefinitions, ...playerFacingToolDefinitions]) expect(seen.has(def.name.replace(/^spellkave_/, "")), def.name).toBe(true);
	});

	it("sorts pages by ordered metadata rules", () => {
		const page = (over: Partial<AreaPage>): AreaPage => ({ id: "x", title: "X", kind: "guide", audience: ["author"], tags: [], ...over });
		expect(pageArea(page({ kind: "repair", id: "client/x" }))).toBe("fix");
		expect(pageArea(page({ id: "client/reference/tables/t", kind: "reference", audience: ["developer"] }))).toBe("client");
		expect(pageArea(page({ kind: "tutorial", audience: ["author", "player"] }))).toBe("start");
		expect(pageArea(page({ kind: "pattern", tags: ["grant"] }))).toBe("build");
		expect(pageArea(page({ tags: ["login"] }))).toBe("worlds");
		expect(pageArea(page({ audience: ["player"] }))).toBe("play");
		expect(pageArea(page({ tags: ["who-is-where"] }))).toBe("query");
		expect(pageArea(page({}))).toBe("build");
	});
});

describe("sk area", () => {
	it("shows commands first, then page groups with counts, on about one screen", () => {
		const lines = text(["worlds"]);
		const joined = lines.join("\n");
		expect(lines[0]).toMatch(/^worlds — /);
		expect(joined).toContain("sk login");
		expect(joined).toMatch(/Pages \(\d+\):/);
		expect(joined.indexOf("Commands")).toBeLessThan(joined.indexOf("Pages"));
		for (const area of CORE_AREAS) expect(text([area.id]).length, area.id).toBeLessThanOrEqual(45);
	});

	it("groups the published client reference by subsystem and lists its reducers", () => {
		const view = record(["client"]) as unknown as { groups: { group: string; pages: number }[] };
		expect(view.groups.map((group) => group.group)).toContain("actions-and-outcomes");
		expect(text(["client", "actions-and-outcomes"]).join("\n")).toContain("client/reference/reducers/");
		expect(view.groups.length).toBeLessThan(15);
	});

	it("lists one group's pages", () => {
		const lines = text(["start", "overview"]);
		expect(lines[0]).toMatch(/^start \/ overview: \d+ pages/);
		expect(lines.join("\n")).toContain("first-life |");
	});

	it("rejects an unknown group with the valid choices", () => {
		expect(() => text(["start", "nope"])).toThrow(/Groups: /);
	});

	it("runs through sk on stdout, in text and JSON, with one verb per area", async () => {
		const plain = collect();
		expect(await runCli(["area", "fix"], plain.io)).toBe(EXIT_OK);
		expect(plain.out.join("\n")).toMatch(/^fix — /);
		const json = collect();
		expect(await runCli(["--format", "json", "area", "fix", "--group", "repair"], json.io)).toBe(EXIT_OK);
		expect(JSON.parse(json.out.join("\n"))).toMatchObject({ kind: "docs_area_group", area: "fix", group: "repair" });
		const help = collect();
		expect(await runCli(["help", "area"], help.io)).toBe(EXIT_OK);
		expect([...help.out, ...help.err].join("\n")).toContain("sk area <area>");
		for (const argv of [["area", "nope"], ["area", "fix", "--group", "nope"], ["area"]]) {
			const bad = collect();
			expect(await runCli(argv, bad.io), argv.join(" ")).toBe(EXIT_USAGE);
		}
	});
});

describe("client reference groups", () => {
	it("groups server reference pages by subsystem, others by folder or kind", () => {
		const page = (id: string, system?: string): AreaPage => ({ id, title: id, kind: "reference", audience: ["developer"], tags: [], ...(system ? { system } : {}) });
		const groups = areaGroups([
			page("client/reference/tables/action_definition", "Actions and outcomes"),
			page("client/reference/reducers/action_definition_set", "Actions and outcomes"),
			page("client/reference/views/world_time_view", "World and clock"),
			page("client/reference/tables/legacy"),
			page("client/terms"),
		]);
		expect(groups.map((group) => [group.key, group.pages.length])).toEqual([
			["actions-and-outcomes", 2], ["client/", 1], ["client/reference/tables/", 1], ["world-and-clock", 1],
		]);
	});
});

describe("fix area example", () => {
	it("shows one verbatim error whose query ranks its repair page first", () => {
		const shown = text(["fix"]).join("\n");
		expect(shown).toContain(`sk docs --query "${FIX_EXAMPLE.query}"`);
		expect(getAuthoringDoc(FIX_EXAMPLE.page)?.kind).toBe("repair");
		// The shown error text is the page's own wording.
		const body = getAuthoringDoc(FIX_EXAMPLE.page)!.body.replace(/\s+/g, " ");
		for (const part of FIX_EXAMPLE.error.split(" … ")) expect(body).toContain(part.replace(/^… /, ""));
		expect(queryAuthoringDocs(FIX_EXAMPLE.query)[0]?.item.id).toBe(FIX_EXAMPLE.page);
		expect(record(["fix"]).note).toContain(FIX_EXAMPLE.page);
	});
});

describe("plugin areas", () => {
	const operation = (name: string, description: string) =>
		defineOperation({ world: "none", name, description, parameters: Type.Object({}), async run() { return { kind: "ok" as const, value: "unused" }; } });
	const plugin = (group: string) => ({
		default: definePlugin({
			package: `@example/${group}`,
			...(group === "documented"
				? { docs: [
					{ id: "start-here", title: "Start a documented world", summary: "First steps", body: "# Start a documented world\n\nRun sk documented start." },
					{ id: "flags", title: "Every flag", summary: "Reference", kind: "reference", body: "# Every flag" },
				] }
				: {}),
			root: defineGroup({ name: group, description: `Example ${group} commands`, children: [
				operationVerb(operation("start", "Start one example")),
				defineGroup({ name: "world", description: "Worlds", children: [operationVerb(operation("reset", "Reset one example world"))] }),
			] }),
		}),
	});
	const plugins = (...groups: string[]) => ({
		entries: groups.map((group) => ({ package: `@example/${group}`, group })),
		load: vi.fn(async (name: string) => plugin(name.replace("@example/", ""))),
	});

	it("adds one overview row per loaded plugin, after the core areas, in text and JSON", async () => {
		const text = collect();
		expect(await runCli([], text.io, undefined, undefined, { plugins: plugins("demo") })).toBe(EXIT_OK);
		expect(text.out.join("\n")).toMatch(/demo\s+Example demo commands \[plugin\]\s+sk area demo/);
		const json = collect();
		expect(await runCli(["--format", "json"], json.io, undefined, undefined, { plugins: plugins("demo") })).toBe(EXIT_OK);
		const record = JSON.parse(json.out.join("\n")) as { areas: { id: string; open: string; source: string }[] };
		expect(record.areas.at(-1)).toEqual({ id: "demo", summary: "Example demo commands", open: "sk area demo", source: "@example/demo" });
		expect(record.areas.slice(0, CORE_AREAS.length).map((area) => area.id)).toEqual([...CORE_AREA_IDS]);
	});

	it("lists every plugin command and says that the plugin ships no pages", async () => {
		const text = collect();
		expect(await runCli(["area", "demo"], text.io, undefined, undefined, { plugins: plugins("demo") })).toBe(EXIT_OK);
		const joined = text.out.join("\n");
		expect(joined).toContain("(plugin @example/demo)");
		expect(joined).toMatch(/sk demo start\s+Start one example/);
		expect(joined).toMatch(/sk demo world reset\s+Reset one example world/);
		expect(joined).toContain("ships no doc pages. Run sk help demo <command>");
		const json = collect();
		expect(await runCli(["--format", "json", "area", "demo"], json.io, undefined, undefined, { plugins: plugins("demo") })).toBe(EXIT_OK);
		expect(JSON.parse(json.out.join("\n"))).toMatchObject({ kind: "docs_area", area: "demo", source: "@example/demo", groups: [] });
		const group = collect();
		expect(await runCli(["area", "demo", "--group", "x"], group.io, undefined, undefined, { plugins: plugins("demo") })).toBe(EXIT_USAGE);
	});

	it("leaves out a plugin whose name would shadow a core area", async () => {
		const json = collect();
		expect(await runCli(["--format", "json"], json.io, undefined, undefined, { plugins: plugins("fix") })).toBe(EXIT_OK);
		const record = JSON.parse(json.out.join("\n")) as { areas: { id: string; source: string }[] };
		expect(record.areas.filter((area) => area.id === "fix")).toEqual([expect.objectContaining({ source: "core" })]);
	});

	it("lists and opens the doc pages a plugin ships, and reaches every one from its area", async () => {
		const run = async (argv: string[]) => {
			const io = collect();
			const code = await runCli(argv, io.io, undefined, undefined, { plugins: plugins("documented") });
			return { code, text: io.out.join("\n") };
		};
		const view = await run(["area", "documented"]);
		expect(view.code).toBe(EXIT_OK);
		expect(view.text).toMatch(/Pages \(2\):/);
		expect(view.text).toContain("sk area documented --page <id>");
		expect(view.text).not.toContain("ships no doc pages");
		const json = JSON.parse((await run(["--format", "json", "area", "documented"])).text) as { groups: { group: string; list: string }[] };
		const reached = new Set<string>();
		for (const group of json.groups) {
			const listing = JSON.parse((await run(["--format", "json", "area", "documented", "--group", group.group])).text) as { pages: { id: string }[] };
			for (const page of listing.pages) reached.add(page.id);
		}
		expect([...reached].sort()).toEqual(["flags", "start-here"]);
		const page = await run(["area", "documented", "--page", "start-here"]);
		expect(page.code).toBe(EXIT_OK);
		expect(page.text).toContain("Run sk documented start.");
		const pageJson = JSON.parse((await run(["--format", "json", "area", "documented", "--page", "flags"])).text);
		expect(pageJson).toMatchObject({ kind: "docs_area_page", area: "documented", id: "flags", page_kind: "reference", body: "# Every flag" });
		expect((await run(["area", "documented", "--page", "nope"])).code).toBe(EXIT_USAGE);
		expect((await run(["area", "documented", "--page", "flags", "--group", "guide"])).code).toBe(EXIT_USAGE);
	});
});
