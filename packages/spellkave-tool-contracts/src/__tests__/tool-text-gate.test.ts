import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { TOOL_ROLES, type ToolRole } from "../contract-data";
import type { ToolContract } from "../metadata";
import { TOOL_CONTRACTS, toolContractsForRole } from "../metadata";
import {
	TOOL_TEXT_CEILINGS_FILE,
	TOOL_TEXT_EXCEPTIONS_FILE,
	TOOL_TEXT_LOWER_CEILINGS_FLAG,
	TOOL_TEXT_UPDATE_COMMAND,
	addedFindingsMessage,
	compareToolTextExceptions,
	formatToolTextExceptions,
	historyMarkers,
	parseToolTextExceptions,
	sentenceCount,
	staleExceptionsMessage,
	toolTextFindings,
	toolTextSize,
} from "../tool-text-rules";

const root = resolve(import.meta.dirname, "../../../..");
const exceptionsText = readFileSync(join(root, TOOL_TEXT_EXCEPTIONS_FILE), "utf8");
const listed = parseToolTextExceptions(exceptionsText);
const findings = TOOL_CONTRACTS.flatMap(toolTextFindings);

describe("tool-text gate", () => {
	it("has no finding outside the exception list", () => {
		const { added } = compareToolTextExceptions(findings, listed);
		if (added.length) expect.fail(addedFindingsMessage(added));
	});

	it("has no stale exception", () => {
		const { stale } = compareToolTextExceptions(findings, listed);
		if (stale.length) expect.fail(staleExceptionsMessage(stale));
	});

	it("keeps the exception list sorted and free of duplicates", () => {
		if (exceptionsText !== formatToolTextExceptions(listed)) {
			expect.fail(`${TOOL_TEXT_EXCEPTIONS_FILE} is not in canonical form. Run ${TOOL_TEXT_UPDATE_COMMAND}.`);
		}
	});

	it("keeps each roster's model-visible characters under its ceiling", () => {
		const ceilings = JSON.parse(readFileSync(join(root, TOOL_TEXT_CEILINGS_FILE), "utf8")) as Record<ToolRole, number>;
		for (const role of TOOL_ROLES) {
			const total = toolContractsForRole(role).reduce((sum, tool) => sum + toolTextSize(tool).total, 0);
			if (!(total <= ceilings[role])) {
				expect.fail(`${role} roster: ${total} model-visible characters exceed the ceiling ${ceilings[role]} in ${TOOL_TEXT_CEILINGS_FILE}. ` +
					"Shorten tool text in this roster (long explanations belong in the docs spellkave_docs serves). " +
					"Raise a ceiling only by a reviewed hand edit, for example when the roster gains a tool or an example; " +
					`${TOOL_TEXT_UPDATE_COMMAND} ${TOOL_TEXT_LOWER_CEILINGS_FLAG} lowers the ceilings to the current totals.`);
			}
		}
	});
});

describe("tool-text rules", () => {
	it("flags development history", () => {
		for (const text of [
			"Added in #1968.", "See sk-9ll.6 for details.", "Per ADR-0146.", "Defined in compose.ts.",
			"Folded in round 2.", "From Brief 26.", "Closes finding B4.", "Part of US9.", "FIX② applies.",
			"A PoC boundary.", "This mirrors compose.ts's BehaviorConfig.", "Mirrors EnvState's anchor.",
			"It mirrors `cost.pool`.", "Mirroring the Rust add-place-edge-affordance patch op.",
		]) expect(historyMarkers(text), text).not.toEqual([]);
	});

	it("does not flag validator codes or plain prose", () => {
		for (const text of [
			"Fails with MF-VAL-263 when the cost is missing.", "Returns the place, its exits and a mirror on the wall.",
			"Use spellkave_sense first.", "Pass the actor id, for example `npc.guard`.",
		]) expect(historyMarkers(text), text).toEqual([]);
	});

	it("counts sentences", () => {
		expect(sentenceCount("")).toBe(0);
		expect(sentenceCount("One sentence")).toBe(1);
		expect(sentenceCount("One. Two")).toBe(2);
		expect(sentenceCount("One! Two? Three.")).toBe(3);
	});

	it("applies the field, guideline and length rules", () => {
		const tool = {
			name: "spellkave_example",
			description: "Too short.",
			promptGuidelines: ["Call this tool first.", "spellkave_example: then act."],
			parameters: {
				type: "object",
				properties: {
					kind: { const: "a" },
					target: { type: "string" },
					choice: { anyOf: [{ type: "string", description: "A name." }, { type: "number", description: "An index." }] },
					items: { type: "array", description: "Things.", items: { type: "object", properties: { id: { type: "string" } } } },
					notes: { type: "string", description: "x".repeat(601) },
				},
			},
			examples: [
				{ args: { target: "a" }, description: " " },
				{ args: { target: "Added in #1968." }, description: "Long.".repeat(100) },
			],
		} as unknown as ToolContract;
		expect(toolTextFindings(tool).map(({ rule, location }) => `${rule} ${location}`)).toEqual([
			"too-short description",
			"guideline-names-tool promptGuidelines[0]",
			"missing-description examples[0]",
			"history-marker examples[1]",
			"too-long examples[1]",
			"missing-description parameters.target",
			"missing-description parameters.items[].id",
			"too-long parameters.notes",
		]);
	});
});
