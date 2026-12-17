import { authorFacingToolDefinitions } from "@spellkave/author-tools";
import { playerFacingToolDefinitions } from "@spellkave/host/player-tools";
import { describe, expect, it } from "vitest";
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
import { parseDocsAreaArgs, runDocsArea, servedAreaPages } from "../docs-area-command.ts";
import { collect } from "./helpers.ts";

const pages = servedAreaPages();
const registries = docsAreaRegistries();

function capture(args: string[], structured = false) {
	const lines: string[] = [];
	const records: Record<string, unknown>[] = [];
	runDocsArea(args, registries, { structured, line: (text) => lines.push(text), record: (value) => records.push(value) }, pages);
	return { lines, records };
}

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
			const view = capture(["--area", area.id], true).records[0] as { groups: { group: string; list: string }[] };
			const listed = new Set<string>();
			for (const group of view.groups) {
				expect(group.list).toBe(`sk docs --area ${area.id} --group ${group.group}`);
				const listing = capture(["--area", area.id, "--group", group.group], true).records[0] as { pages: { id: string }[] };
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

describe("sk docs --area", () => {
	it("shows commands first, then page groups with counts, on about one screen", () => {
		const { lines } = capture(["--area", "worlds"]);
		const text = lines.join("\n");
		expect(lines[0]).toMatch(/^worlds — /);
		expect(text).toContain("sk login");
		expect(text).toMatch(/Pages \(\d+\):/);
		expect(text.indexOf("Commands")).toBeLessThan(text.indexOf("Pages"));
		for (const area of CORE_AREAS) expect(capture(["--area", area.id]).lines.length, area.id).toBeLessThanOrEqual(45);
	});

	it("groups the client reference by folder instead of listing hundreds of pages", () => {
		const view = capture(["--area", "client"], true).records[0] as { groups: { group: string; pages: number }[] };
		expect(view.groups.map((group) => group.group)).toContain("client/reference/reducers/");
		expect(view.groups.length).toBeLessThan(15);
	});

	it("lists one group's pages", () => {
		const { lines } = capture(["--area", "start", "--group", "overview"]);
		expect(lines[0]).toMatch(/^start \/ overview: \d+ pages/);
		expect(lines.join("\n")).toContain("first-life |");
	});

	it("rejects unknown areas, groups and arguments with the valid choices", () => {
		expect(() => capture(["--area", "nope"])).toThrow(/Areas: start, build/);
		expect(() => capture(["--area", "start", "--group", "nope"])).toThrow(/Groups: /);
		expect(() => parseDocsAreaArgs(["--area", "start", "extra"])).toThrow(/unexpected argument/);
		expect(() => parseDocsAreaArgs(["--area"])).toThrow(/expected a value/);
		expect(parseDocsAreaArgs(["--area=fix", "--group=repair"])).toEqual({ area: "fix", group: "repair" });
	});

	it("runs through sk on stdout, in text and JSON", async () => {
		const text = collect();
		expect(await runCli(["docs", "--area", "fix"], text.io)).toBe(EXIT_OK);
		expect(text.out[0]).toMatch(/^fix — /);
		const json = collect();
		expect(await runCli(["--format", "json", "docs", "--area", "fix"], json.io)).toBe(EXIT_OK);
		const record = JSON.parse(json.out.join("\n")) as { kind: string; area: string };
		expect(record).toMatchObject({ kind: "docs_area", area: "fix" });
		const bad = collect();
		expect(await runCli(["docs", "--area", "nope"], bad.io)).toBe(EXIT_USAGE);
	});
});
