import type { ToolContractData, ToolRole } from "./contract-data";
import { TOOL_ROLES } from "./contract-data";
import { TOOL_CONTRACTS, toolContractsForRole } from "./metadata";

/** Policy for concise model-facing text; long existing text is ratcheted separately. */
export const DESCRIPTION_LIMITS = { field: 200, tool: 600 } as const;
export const CHARS_PER_ESTIMATED_TOKEN = 4;

/** Only text and serializable parameters are needed; accepts live TypeBox and plain JSON. */
export type ToolPromptContract = Pick<ToolContractData,
	"name" | "description" | "promptSnippet" | "promptGuidelines"> & { parameters: object };

export interface PromptDescription {
	/** Tool name followed by an RFC 6901 JSON pointer into its model-facing data. */
	path: string;
	kind: "field" | "tool";
	text: string;
}

const pointerToken = (key: string) => key.replace(/~/g, "~0").replace(/\//g, "~1");
const compareNames = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;

/** Walk serialized JSON, including root descriptions, unions, arrays, and definitions. */
export function schemaDescriptions(schema: unknown, path = ""): PromptDescription[] {
	if (schema === null || typeof schema !== "object") return [];
	return Object.entries(schema).flatMap(([key, value]) => {
		const childPath = `${path}/${pointerToken(key)}`;
		return key === "description" && typeof value === "string"
			? [{ path: childPath, kind: "field" as const, text: value }]
			: schemaDescriptions(value, childPath);
	});
}

/** Read exactly the JSON schema surface that can be serialized for a model. */
export function modelDescriptions(tool: ToolPromptContract): PromptDescription[] {
	return [
		{ path: `${tool.name}/description`, kind: "tool" as const, text: tool.description },
		...schemaDescriptions(JSON.parse(JSON.stringify(tool.parameters)), `${tool.name}/parameters`),
		...(tool.promptSnippet === undefined ? [] : [
			{ path: `${tool.name}/promptSnippet`, kind: "tool" as const, text: tool.promptSnippet },
		]),
		...(tool.promptGuidelines ?? []).map((text, index) => ({
			path: `${tool.name}/promptGuidelines/${index}`, kind: "tool" as const, text,
		})),
	];
}

export interface PromptSize {
	descriptionChars: number;
	parameterSchemaChars: number;
	/** Subset of parameterSchemaChars: never add this to the total again. */
	fieldDescriptionChars: number;
	promptTextChars: number;
	totalChars: number;
	estimatedTokens: number;
}

export interface ToolPromptSize extends PromptSize { name: string }
export interface RolePromptSize extends PromptSize { role: ToolRole; tools: ToolPromptSize[] }

/** Chars are JS string lengths (UTF-16 units); estimates are rounded up, not tokenizer counts. */
export function measureToolPrompt(tool: ToolPromptContract): ToolPromptSize {
	const schemaJson = JSON.stringify(tool.parameters);
	const descriptionChars = tool.description.length;
	const parameterSchemaChars = schemaJson.length;
	const fieldDescriptionChars = schemaDescriptions(JSON.parse(schemaJson))
		.reduce((sum, entry) => sum + entry.text.length, 0);
	const promptTextChars = (tool.promptSnippet?.length ?? 0)
		+ (tool.promptGuidelines ?? []).reduce((sum, text) => sum + text.length, 0);
	const totalChars = descriptionChars + parameterSchemaChars + promptTextChars;
	return { name: tool.name, descriptionChars, parameterSchemaChars, fieldDescriptionChars,
		promptTextChars, totalChars, estimatedTokens: Math.ceil(totalChars / CHARS_PER_ESTIMATED_TOKEN) };
}

/** Largest tools first; ordinal name tie-breaks avoid locale-dependent reports. */
export function measureRolePrompt(role: ToolRole): RolePromptSize {
	const tools = toolContractsForRole(role).map(measureToolPrompt)
		.sort((a, b) => b.totalChars - a.totalChars || compareNames(a.name, b.name));
	const sum = (key: keyof PromptSize) => tools.reduce((total, tool) => total + tool[key], 0);
	const totalChars = sum("totalChars");
	return { role, tools, descriptionChars: sum("descriptionChars"),
		parameterSchemaChars: sum("parameterSchemaChars"), fieldDescriptionChars: sum("fieldDescriptionChars"),
		promptTextChars: sum("promptTextChars"), totalChars,
		estimatedTokens: Math.ceil(totalChars / CHARS_PER_ESTIMATED_TOKEN) };
}

export function measureToolPrompts(): RolePromptSize[] {
	return TOOL_ROLES.map(measureRolePrompt);
}

const HISTORY_RULES = [
	["issue-reference", /#\d+/],
	["source-file-reference", /\.tsx?\b/i],
	["mirrors-history", /\bmirrors\b/i],
	["round-history", /\bround\s+\d+\b/i],
	["multiline", /[\r\n]/],
] as const;

export interface DescriptionViolation { length: number; reasons: string[] }
export type DescriptionViolations = Record<string, DescriptionViolation>;
export interface ToolPromptRatchet {
	format: "spellkave-tool-prompt-ratchet/v1";
	authorEstimatedTokens: number;
	violations: DescriptionViolations;
}

/** All canonical tools, not just AUTHOR; overlapping rosters are counted once here. */
export function descriptionViolations(
	tools: readonly ToolPromptContract[] = TOOL_CONTRACTS,
): DescriptionViolations {
	const entries = tools.flatMap(modelDescriptions).flatMap(entry => {
		const reasons: string[] = [];
		if (entry.text.length > DESCRIPTION_LIMITS[entry.kind]) reasons.push("length");
		for (const [reason, pattern] of HISTORY_RULES) if (pattern.test(entry.text)) reasons.push(reason);
		return reasons.length === 0 ? [] : [[entry.path, { length: entry.text.length, reasons }] as const];
	});
	return Object.fromEntries(entries.sort(([a], [b]) => compareNames(a, b)));
}

/** Exact live baseline: improvements require updating it, fixed entries must disappear. */
export function checkPromptRatchet(
	current: DescriptionViolations, authorEstimatedTokens: number, baseline: ToolPromptRatchet,
): string[] {
	const errors: string[] = [];
	for (const [path, violation] of Object.entries(current)) {
		const allowed = baseline.violations[path];
		if (!allowed) errors.push(`${path}: new violation (${violation.reasons.join(", ")})`);
		else {
			if (violation.length !== allowed.length) errors.push(`${path}: length ${violation.length} differs from baseline ${allowed.length}; shrink and update baseline`);
			if (JSON.stringify(violation.reasons) !== JSON.stringify(allowed.reasons)) errors.push(`${path}: reasons differ from baseline; remove fixed reasons`);
		}
	}
	for (const path of Object.keys(baseline.violations)) {
		if (!current[path]) errors.push(`${path}: stale baseline entry; remove it`);
	}
	if (authorEstimatedTokens > baseline.authorEstimatedTokens) {
		errors.push(`AUTHOR estimated tokens ${authorEstimatedTokens} exceed budget ${baseline.authorEstimatedTokens}`);
	}
	return errors;
}

/** Compare checked-in allowances across revisions so editing the baseline cannot expand it. */
export function checkRatchetShrink(current: ToolPromptRatchet, previous: ToolPromptRatchet): string[] {
	const errors: string[] = [];
	if (current.authorEstimatedTokens > previous.authorEstimatedTokens) errors.push("AUTHOR budget may only shrink");
	for (const [path, violation] of Object.entries(current.violations)) {
		const old = previous.violations[path];
		if (!old) errors.push(`${path}: baseline may not add entries`);
		else {
			if (violation.length > old.length) errors.push(`${path}: baseline length may only shrink`);
			if (violation.reasons.some(reason => !old.reasons.includes(reason))) errors.push(`${path}: baseline may not add reasons`);
		}
	}
	return errors;
}
