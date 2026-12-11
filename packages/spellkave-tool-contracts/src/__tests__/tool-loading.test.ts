import { readdirSync, readFileSync } from "node:fs";
import { Check } from "typebox/value";
import { describe, expect, it } from "vitest";

import { TOOL_CONTRACTS, TOOL_GROUP_IDS, type ToolContract, toolContractsForGroups, toolContractsForRole } from "../metadata";
import { TOOL_ROLE_ROSTERS } from "../metadata";
import {
	createToolLoadout,
	LOADABLE_TOOL_GROUPS,
	offersLoadableTools,
	parseToolLoading,
	resolveToolLoading,
	TOOL_LOADER,
	toolLoadResultText,
} from "../tool-loading";
import { TOOL_TEXT_LIMITS, toolTextFindings, toolTextSize } from "../tool-text-rules";

const names = (role: "PLAYER" | "DM" | "AUTHOR") => toolContractsForRole(role).map((tool) => tool.name);
const groupNames = (groups: Parameters<typeof toolContractsForGroups>[1]) =>
	toolContractsForGroups("AUTHOR", groups).map((tool) => tool.name);
const asContract = (): ToolContract => ({
	...TOOL_LOADER, admission: { kind: "player" } as never, roles: ["AUTHOR"],
});

describe("tool loading modes", () => {
	it("defaults to all and takes the first non-empty candidate", () => {
		expect(resolveToolLoading([])).toBe("all");
		expect(resolveToolLoading([{ value: undefined, source: "flag" }, { value: "", source: "env" }])).toBe("all");
		expect(resolveToolLoading([{ value: "on-demand", source: "flag" }, { value: "all", source: "env" }])).toBe("on-demand");
		expect(resolveToolLoading([{ value: undefined, source: "flag" }, { value: "on-demand", source: "env" }])).toBe("on-demand");
	});
	it("refuses an unknown mode and names its source", () => {
		expect(() => parseToolLoading("lazy", "--sk-tool-loading")).toThrow(/--sk-tool-loading must be all or on-demand/);
		expect(() => createToolLoadout("lazy" as never)).toThrow();
	});
});

describe("mode all", () => {
	it("returns every roster and authority list unchanged, without the loader", () => {
		const loadout = createToolLoadout("all");
		for (const list of [names("PLAYER"), names("DM"), names("AUTHOR"), TOOL_CONTRACTS.map((tool) => tool.name), []]) {
			expect(loadout.visible(list)).toBe(list);
		}
	});
});

describe("mode on-demand", () => {
	it("leaves PLAYER and DM rosters unchanged and gives them no loader", () => {
		const loadout = createToolLoadout("on-demand");
		expect(loadout.visible(names("PLAYER"))).toEqual(names("PLAYER"));
		expect(offersLoadableTools(["spellkave_docs", ...names("DM"), ...names("PLAYER")])).toBe(false);
		expect(offersLoadableTools(["spellkave_docs", "spellkave_diff"])).toBe(true);
		// The docs tool is core: a PLAYER or DM roster with it still gets no loader.
		expect(loadout.visible(["spellkave_docs", ...names("DM"), "spellkave_feedback"])).toEqual(["spellkave_docs", ...names("DM"), "spellkave_feedback"]);
		expect(loadout.visible(names("DM"))).toEqual(names("DM"));
		expect(loadout.visible([...names("PLAYER"), "spellkave_feedback"])).not.toContain(TOOL_LOADER.name);
		expect(loadout.load(["scenes"], names("PLAYER")).added).toEqual([]);
		expect(loadout.visible(names("PLAYER"))).toEqual(names("PLAYER"));
	});
	it("starts an AUTHOR roster with core plus the loader", () => {
		const loadout = createToolLoadout("on-demand");
		expect(loadout.visible(names("AUTHOR"))).toEqual([...groupNames(["core"]), TOOL_LOADER.name]);
		expect(loadout.loaded()).toEqual(["core"]);
	});
	it("keeps ungrouped names, such as host tools, beside core", () => {
		const loadout = createToolLoadout("on-demand");
		expect(loadout.visible(["spellkave_feedback", "spellkave_define_resource", "spellkave_docs"]))
			.toEqual(["spellkave_feedback", "spellkave_docs", TOOL_LOADER.name]);
	});
	it("loads exactly the tools of the requested groups, and loading twice changes nothing", () => {
		const loadout = createToolLoadout("on-demand");
		const offered = names("AUTHOR");
		const result = loadout.load(["map", "catalog"], offered);
		expect(result).toEqual({ loaded: ["map", "catalog"], alreadyLoaded: [], unavailable: [], added: groupNames(["map"]).concat(groupNames(["catalog"])) });
		const before = loadout.visible(offered);
		expect(loadout.load(["map"], offered)).toEqual({ loaded: [], alreadyLoaded: ["map"], unavailable: [], added: [] });
		expect(loadout.visible(offered)).toEqual(before);
	});
	it("appends each loaded group after the tools already visible, in request order", () => {
		const loadout = createToolLoadout("on-demand");
		const offered = names("AUTHOR");
		const start = loadout.visible(offered);
		loadout.load(["scenes"], offered);
		const second = loadout.visible(offered);
		expect(second.slice(0, start.length)).toEqual(start);
		expect(second.slice(start.length)).toEqual(groupNames(["scenes"]));
		loadout.load(["release", "catalog"], offered);
		expect(loadout.visible(offered)).toEqual([...second, ...groupNames(["release"]), ...groupNames(["catalog"])]);
		expect(loadout.loaded()).toEqual(["core", "scenes", "release", "catalog"]);
	});
	it("keeps the loader after everything is loaded, and a repeated load still answers", () => {
		const loadout = createToolLoadout("on-demand");
		const offered = groupNames(["core", "scenes"]);
		loadout.load(["scenes"], offered);
		expect(loadout.visible(offered)).toEqual([...groupNames(["core"]), TOOL_LOADER.name, ...groupNames(["scenes"])]);
		expect(loadout.load(["scenes"], offered)).toEqual({ loaded: [], alreadyLoaded: ["scenes"], unavailable: [], added: [] });
		expect(loadout.visible(offered)).toContain(TOOL_LOADER.name);
	});
	it("reports groups this session is offered no tool of as unavailable, and adds them on a later grant", () => {
		const loadout = createToolLoadout("on-demand");
		const offered = groupNames(["core"]);
		expect(loadout.load(["access", "scenes"], offered)).toEqual({ loaded: [], alreadyLoaded: [], unavailable: ["access", "scenes"], added: [] });
		const granted = [...offered, "spellkave_stage_scene"];
		expect(loadout.visible(granted)).toEqual([...offered, TOOL_LOADER.name, "spellkave_stage_scene"]);
	});
	it("gives a hidden tool's group and the loader call as the hint", () => {
		const loadout = createToolLoadout("on-demand");
		expect(loadout.hiddenToolHint("spellkave_stage_scene")).toBe(
			"spellkave_stage_scene is in tool group 'scenes', which is not loaded. Call spellkave_load_tools with groups: ['scenes'] first.");
		expect(loadout.hiddenToolHint("spellkave_docs")).toBeUndefined();
		expect(loadout.hiddenToolHint("spellkave_scene")).toBeUndefined();
		loadout.load(["scenes"], []);
		expect(loadout.hiddenToolHint("spellkave_stage_scene")).toBeUndefined();
		expect(createToolLoadout("all").hiddenToolHint("spellkave_stage_scene")).toBeUndefined();
	});
	it("refuses unknown groups and the starting group, loading nothing", () => {
		const loadout = createToolLoadout("on-demand");
		expect(() => loadout.load(["catalog", "magic"], names("AUTHOR"))).toThrow(/unknown_tool_group: magic/);
		expect(() => loadout.load(["core"], names("AUTHOR"))).toThrow(/unknown_tool_group: core/);
		expect(loadout.loaded()).toEqual(["core"]);
		expect(() => createToolLoadout("on-demand", ["nope"])).toThrow(/unknown_tool_group/);
	});
	it("restores earlier loads", () => {
		const loadout = createToolLoadout("on-demand", ["release"]);
		expect(loadout.loaded()).toEqual(["core", "release"]);
		expect(loadout.groupOf("spellkave_diff")).toBe("release");
		expect(loadout.groupOf("spellkave_scene")).toBeUndefined();
	});
	it("answers with the added tools and where their help is", () => {
		const text = toolLoadResultText({ loaded: ["scenes"], alreadyLoaded: ["map"], unavailable: ["access"], added: ["spellkave_stage_scene"] });
		expect(text).toContain("spellkave_stage_scene");
		expect(text).toContain("Already loaded: map");
		expect(text).toContain("Unavailable: access; this session's authority offers none of their tools.");
		expect(text).toContain("spellkave_docs");
		expect(toolLoadResultText({ loaded: [], alreadyLoaded: ["map"], unavailable: [], added: [] })).toContain("No tool was added");
	});
});

describe("loader tool", () => {
	it("is no tool contract and in no roster", () => {
		expect(TOOL_CONTRACTS.map((tool) => tool.name)).not.toContain(TOOL_LOADER.name);
		for (const roster of Object.values(TOOL_ROLE_ROSTERS)) expect(roster).not.toContain(TOOL_LOADER.name);
	});
	it("offers every non-core group and names every non-core AUTHOR tool exactly once", () => {
		expect(LOADABLE_TOOL_GROUPS).toEqual(TOOL_GROUP_IDS.filter((id) => id !== "core"));
		for (const tool of toolContractsForRole("AUTHOR")) {
			const short = tool.name.replace(/^spellkave_/, "");
			const hits = TOOL_LOADER.description.split(/[\s,:]+/).filter((word) => word === short).length;
			expect([tool.name, hits]).toEqual([tool.name, tool.group === "core" ? 0 : 1]);
		}
		for (const group of LOADABLE_TOOL_GROUPS) expect(TOOL_LOADER.description).toContain(`\n- ${group}: `);
	});
	it("passes the tool-text rules and stays under the description limit", () => {
		expect(toolTextFindings(asContract())).toEqual([]);
		expect(TOOL_LOADER.description.length).toBeLessThan(TOOL_TEXT_LIMITS.toolDescriptionMaxChars);
		expect(toolTextSize(asContract()).total).toBeLessThan(2_000);
	});
	it("accepts the loadable groups only", () => {
		const check = (value: unknown) => Check(TOOL_LOADER.parameters, value);
		expect(check({ groups: ["catalog"] })).toBe(true);
		expect(check({ groups: ["core"] })).toBe(false);
		expect(check({ groups: [] })).toBe(false);
		expect(check({ groups: ["map", "map"] })).toBe(false);
		expect(check({ groups: ["map"], extra: 1 })).toBe(false);
	});
	it("leaves the contract snapshot and the roster ceilings to the contracts", () => {
		const snapshot = new URL("../tool-contracts.snapshot/", import.meta.url);
		expect(readFileSync(new URL("index.json", snapshot), "utf8")).not.toContain(TOOL_LOADER.name);
		expect(readdirSync(new URL("tools/", snapshot)).join(" ")).not.toContain(TOOL_LOADER.name);
		const ceilings = readFileSync(new URL("../../tool-text-ceilings.json", import.meta.url), "utf8");
		expect(ceilings).not.toContain("load_tools");
	});
});
