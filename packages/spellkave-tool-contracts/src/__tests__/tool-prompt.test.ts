import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { getToolContract } from "../metadata";
import baselineJson from "../tool-prompt-ratchet.json";
import {
	checkPromptRatchet, checkRatchetShrink, descriptionViolations, measureRolePrompt,
	measureToolPrompt, measureToolPrompts, modelDescriptions, schemaDescriptions,
	type ToolPromptRatchet, type ToolPromptContract,
} from "../tool-prompt";

const baseline = baselineJson as ToolPromptRatchet;
const root = fileURLToPath(new URL("../../../../", import.meta.url));
const baselinePath = "packages/spellkave-tool-contracts/src/tool-prompt-ratchet.json";
const tool = (overrides: Partial<ToolPromptContract> = {}): ToolPromptContract => ({
	...getToolContract("spellkave_define_behavior"),
	name: "fixture", description: "Short description.", parameters: {},
	promptSnippet: "Short snippet.", promptGuidelines: ["Short guideline."], ...overrides,
});

// Read Git trees, never the updated PR baseline as its own historical allowance.
function previousBaseline(): ToolPromptRatchet | null {
	const eventPath = process.env.GITHUB_EVENT_PATH;
	const event = eventPath ? JSON.parse(readFileSync(eventPath, "utf8")) as {
		pull_request?: { base: { sha: string } }; before?: string;
	} : undefined;
	const baseRef = process.env.TOOL_PROMPT_BASE_COMMIT ?? event?.pull_request?.base.sha
		?? (event?.before && !/^0+$/.test(event.before) ? event.before : "origin/main");
	const commit = execFileSync("git", ["merge-base", "HEAD", baseRef], { cwd: root, encoding: "utf8" }).trim();
	const spec = `${commit}:${baselinePath}`;
	// Missing file is allowed only for the initial introduction of this guard.
	const exists = spawnSync("git", ["cat-file", "-e", spec], { cwd: root, encoding: "utf8" });
	if (exists.error) throw exists.error;
	if (exists.status !== 0) {
		if (exists.status !== 128) throw new Error(exists.stderr);
		return null;
	}
	return JSON.parse(execFileSync("git", ["show", spec], { cwd: root, encoding: "utf8" })) as ToolPromptRatchet;
}

describe("model-facing prompt measurement", () => {
	it("counts serialized schema text once, including escaping, and includes host prompt metadata", () => {
		const fixture = tool({ parameters: { description: 'A "quoted" root', properties: {
			value: { type: "string", description: "Field text" },
		} } });
		const measured = measureToolPrompt(fixture);
		expect(measured.descriptionChars).toBe(fixture.description.length);
		expect(measured.parameterSchemaChars).toBe(JSON.stringify(fixture.parameters).length);
		expect(measured.fieldDescriptionChars).toBe('A "quoted" root'.length + "Field text".length);
		expect(measured.promptTextChars).toBe("Short snippet.Short guideline.".length);
		expect(measured.totalChars).toBe(measured.descriptionChars + measured.parameterSchemaChars + measured.promptTextChars);
		expect(measured.estimatedTokens).toBe(Math.ceil(measured.totalChars / 4));
	});

	it("finds descriptions in arrays, unions, definitions, and escapes JSON pointer tokens", () => {
		const schema = { properties: { "a/b~c": { items: { anyOf: [
			{ description: "Array union branch" },
		] } } }, $defs: { value: { description: "Definition" } } };
		expect(schemaDescriptions(schema).map(entry => entry.path)).toEqual([
			"/properties/a~1b~0c/items/anyOf/0/description", "/$defs/value/description",
		]);
		expect(modelDescriptions(tool()).map(entry => entry.path)).toEqual([
			"fixture/description", "fixture/promptSnippet", "fixture/promptGuidelines/0",
		]);
	});

	it("returns deterministic per-role totals and tools sorted by descending size", () => {
		const report = measureToolPrompts();
		expect(report).toEqual(measureToolPrompts());
		expect(report.map(role => role.role)).toEqual(["PLAYER", "DM", "AUTHOR"]);
		for (const role of report) {
			expect(role.totalChars).toBe(role.tools.reduce((sum, entry) => sum + entry.totalChars, 0));
			expect(role.estimatedTokens).toBe(Math.ceil(role.totalChars / 4));
			expect(role.tools.map(entry => entry.totalChars)).toEqual(role.tools.map(entry => entry.totalChars).sort((a, b) => b - a));
		}
	});
});

describe("model-facing description ratchet", () => {
	it("enforces the live baseline and AUTHOR first-call estimate in the normal test run", () => {
		expect(baseline.format).toBe("spellkave-tool-prompt-ratchet/v1");
		expect(checkPromptRatchet(descriptionViolations(), measureRolePrompt("AUTHOR").estimatedTokens, baseline)).toEqual([]);
	});

	it("does not allow the checked-in allowances to grow against the merge base", () => {
		const previous = previousBaseline();
		if (previous) expect(checkRatchetShrink(baseline, previous)).toEqual([]);
	});

	it.each([
		["issue-reference", "See #123"], ["source-file-reference", "Matches compose.ts"],
		["source-file-reference", "See View.tsx"], ["mirrors-history", "Mirrors another schema"],
		["round-history", "Verb UX round 2"], ["multiline", "First line\nSecond line"],
	])("rejects %s in tool descriptions and nested schema fields", (reason, text) => {
		const violations = descriptionViolations([tool({ description: text,
			parameters: { items: { allOf: [{ description: text }] } } })]);
		expect(violations["fixture/description"]?.reasons).toContain(reason);
		expect(violations["fixture/parameters/items/allOf/0/description"]?.reasons).toContain(reason);
	});

	it("applies the tool text policy to snippets and individual guidelines", () => {
		const violations = descriptionViolations([tool({ promptSnippet: "x".repeat(601),
			promptGuidelines: ["See #123"] })]);
		expect(violations["fixture/promptSnippet"]?.reasons).toEqual(["length"]);
		expect(violations["fixture/promptGuidelines/0"]?.reasons).toEqual(["issue-reference"]);
	});

	it("allows descriptions at the limits and rejects a single extra character", () => {
		expect(descriptionViolations([tool({ description: "x".repeat(600),
			parameters: { description: "x".repeat(200) } })])).toEqual({});
		const violations = descriptionViolations([tool({ description: "x".repeat(601),
			parameters: { description: "x".repeat(201) } })]);
		expect(Object.values(violations).map(value => value.reasons)).toEqual([["length"], ["length"]]);
	});

	it("rejects new, changed, and stale exceptions, and an exceeded budget", () => {
		const violations = descriptionViolations([tool({ description: "See #123" })]);
		const fixture: ToolPromptRatchet = { format: baseline.format, authorEstimatedTokens: 10, violations };
		expect(checkPromptRatchet(violations, 10, fixture)).toEqual([]);
		expect(checkPromptRatchet(violations, 11, fixture)).toEqual(["AUTHOR estimated tokens 11 exceed budget 10"]);
		expect(checkPromptRatchet({}, 10, fixture)).toEqual(["fixture/description: stale baseline entry; remove it"]);
		expect(checkPromptRatchet(violations, 10, { ...fixture, violations: {} }).join()).toContain("new violation");
		const shortened = descriptionViolations([tool({ description: "#1" })]);
		expect(checkPromptRatchet(shortened, 10, fixture).join()).toContain("differs from baseline");
		const changed = descriptionViolations([tool({ description: "round 12" })]);
		expect(checkPromptRatchet(changed, 10, fixture).join()).toContain("reasons differ");
	});

	it("allows only deletion or smaller lengths, reason sets, and role budgets in baseline edits", () => {
		const previous: ToolPromptRatchet = { format: baseline.format, authorEstimatedTokens: 10,
			violations: { "fixture/description": { length: 700, reasons: ["length", "issue-reference"] } } };
		expect(checkRatchetShrink({ ...previous, authorEstimatedTokens: 9, violations: {} }, previous)).toEqual([]);
		expect(checkRatchetShrink({ ...previous, violations: { "fixture/description": { length: 650, reasons: ["length"] } } }, previous)).toEqual([]);
		const growth = { ...previous, authorEstimatedTokens: 11, violations: {
			"fixture/description": { length: 701, reasons: ["length", "round-history"] },
			"new/description": { length: 800, reasons: ["length"] },
		} };
		expect(checkRatchetShrink(growth, previous)).toHaveLength(4);
	});
});
