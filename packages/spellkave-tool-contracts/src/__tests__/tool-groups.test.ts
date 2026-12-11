import { describe, expect, it } from "vitest";

import { modelToolDescription } from "../tool-examples";
import { toolTextSize } from "../tool-text-rules";
import {
	TOOL_CONTRACTS,
	TOOL_GROUP_IDS,
	TOOL_GROUPS,
	toolContractsForGroups,
	toolContractsForRole,
} from "../metadata";

const author = toolContractsForRole("AUTHOR");

describe("AUTHOR tool groups", () => {
	it("gives every AUTHOR tool exactly one group from the closed set", () => {
		const outside = author.filter(
			(tool) => tool.group === undefined || !TOOL_GROUP_IDS.includes(tool.group),
		);
		expect(outside.map((tool) => tool.name)).toEqual([]);
	});

	it("gives no group to a tool outside the AUTHOR roster or in the PLAYER or DM roster", () => {
		const authorNames = new Set(author.map((tool) => tool.name));
		const elsewhere = new Set(
			[...toolContractsForRole("PLAYER"), ...toolContractsForRole("DM")].map((tool) => tool.name),
		);
		const offenders = TOOL_CONTRACTS.filter(
			(tool) => tool.group !== undefined && (!authorNames.has(tool.name) || elsewhere.has(tool.name)),
		);
		expect(offenders.map((tool) => tool.name)).toEqual([]);
	});

	it("lists each group once, with a one-line purpose and at least one tool", () => {
		expect(new Set(TOOL_GROUP_IDS).size).toBe(TOOL_GROUPS.length);
		for (const group of TOOL_GROUPS) {
			expect(group.purpose).not.toMatch(/\n/);
			expect(toolContractsForGroups("AUTHOR", [group.id]).length).toBeGreaterThan(0);
		}
	});

	it("selects the role roster's tools of the given groups, in roster order", () => {
		const selected = toolContractsForGroups("AUTHOR", ["core", "scenes"]);
		expect(selected).toEqual(
			author.filter((tool) => tool.group === "core" || tool.group === "scenes"),
		);
		expect(selected.map((tool) => tool.name)).toContain("spellkave_docs");
		expect(selected.map((tool) => tool.name)).toContain("spellkave_stage_scene");
		expect(toolContractsForGroups("AUTHOR", [...TOOL_GROUP_IDS])).toEqual(author);
		expect(toolContractsForGroups("PLAYER", [...TOOL_GROUP_IDS])).toEqual([]);
		expect(toolContractsForGroups("AUTHOR", [])).toEqual([]);
	});

	it("keeps the group out of the text a model is given", () => {
		for (const tool of author) {
			const { group: _group, ...withoutGroup } = tool;
			expect(modelToolDescription(tool)).toBe(modelToolDescription(withoutGroup));
			expect(toolTextSize(tool)).toEqual(toolTextSize(withoutGroup));
		}
	});
});
