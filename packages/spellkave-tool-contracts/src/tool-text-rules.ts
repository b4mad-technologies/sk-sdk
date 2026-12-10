import type { ToolContract } from "./metadata";
import { TOOL_EXAMPLE_MAX_CHARS, renderToolExample, renderToolExamples } from "./tool-examples";

// Mechanical rules for the text a model is given about each tool. The rules
// are written up in docs/maintainers/tool-descriptions.md; the gate test and
// the "what the model sees" pages both use this module, so there is one
// definition of each rule and one pattern list.

/** Rule names, in report order. */
export const TOOL_TEXT_RULES = [
	"missing-description",
	"history-marker",
	"guideline-names-tool",
	"too-long",
	"too-short",
] as const;

/** One mechanical tool-text rule. */
export type ToolTextRule = (typeof TOOL_TEXT_RULES)[number];

/** Length and sentence limits for tool and field descriptions. */
export const TOOL_TEXT_LIMITS = {
	fieldDescriptionMaxChars: 600,
	toolDescriptionMaxChars: 1500,
	toolDescriptionMinChars: 120,
	toolDescriptionMinSentences: 2,
} as const;

/**
 * Development history in model-visible text: how a contract came about rather
 * than how to use the tool. Validator and refusal codes such as `MF-VAL-263`
 * are not history; a model can meet them in an error.
 */
export const HISTORY_MARKER_PATTERNS: readonly { label: string; pattern: RegExp }[] = [
	{ label: "#NNNN", pattern: /(?<![\w&])#\d{2,}\b/ },
	{ label: "work item", pattern: /\bsk-(?!sdk\b)[a-z0-9]{3,5}(?:\.\d+)*(?![\w-])/i },
	{ label: "ADR", pattern: /\bADR[- ]?\d{2,}\b/i },
	{ label: "file ref", pattern: /\b[\w./-]+\.(?:ts|rs|toml)\b/ },
	{ label: "round N", pattern: /\bround \d+\b/i },
	{ label: "brief/finding", pattern: /\b(?:Brief \d+|finding [A-Z]\d+|US\d+)\b/ },
	{ label: "FIX", pattern: /\bFIX[①-⑳0-9]/u },
	{ label: "PoC", pattern: /\bPoC\b/ },
	// The verb followed by a code identifier: a backticked name, a path, a
	// snake_case, camelCase or multi-hyphen kebab name, or a `::`/`.` qualified name.
	{
		label: "mirrors code",
		pattern: /\b[Mm]irror(?:s|ed|ing)\s+(?:(?:the|its|own|Rust|server's)\s+)*(?:`|[^\s`]*(?:[\w-]\/|::|_|\.\w|[a-z][A-Z]|[a-z]-[a-z]+-[a-z]))/,
	},
];

/** Labels of the history markers found in a text. */
export function historyMarkers(text: string | undefined): string[] {
	return HISTORY_MARKER_PATTERNS.filter(({ pattern }) => pattern.test(text ?? "")).map(({ label }) => label);
}

/** One parameter schema node a model sees, with its path. */
export interface ToolTextField {
	/** Path: `.` for properties, `[]` for items, `{*}`/`{pattern}` for map values, `⟨…⟩` for a union arm. */
	path: string;
	/** Rule location of this node: `parameters` or `parameters<path>`. */
	location: string;
	node: Record<string, unknown>;
	/** `parameters` (root), `property` (named field), `items` or `arm`. */
	kind: "parameters" | "property" | "items" | "arm";
	required: "yes" | "no" | "—";
	arm?: { index: number; count: number };
	/** Whether this node must carry its own description. */
	needsDescription: boolean;
}

type SchemaNode = Record<string, unknown>;
const isNode = (value: unknown): value is SchemaNode => typeof value === "object" && value !== null && !Array.isArray(value);
const description = (node: SchemaNode) => (typeof node.description === "string" ? node.description : undefined);
const arms = (node: SchemaNode) => ((node.anyOf ?? node.oneOf) as SchemaNode[] | undefined) ?? [];

// A union arm with its own fields gets a path segment, named by its
// discriminating constant where it has one.
function armLabel(arm: SchemaNode, index: number, count: number): string {
	const discriminator = Object.entries((arm.properties as Record<string, SchemaNode>) ?? {})
		.find(([, field]) => field.const !== undefined);
	return discriminator
		? `⟨${discriminator[0]}=${JSON.stringify(discriminator[1].const)}⟩`
		: `⟨arm ${index + 1}/${count}⟩`;
}

// A named field needs a description unless it is a single constant (a
// discriminator the enclosing text explains) or a union whose every arm is
// described, which the model reads instead.
function propertyNeedsDescription(node: SchemaNode): boolean {
	if (node.const !== undefined) return false;
	const unionArms = arms(node);
	return !(unionArms.length > 0 && unionArms.every((arm) => description(arm)?.trim()));
}

/**
 * Every schema node a model sees: each named field, described or not, plus
 * the root, array items and union arms when they carry their own description.
 */
export function toolTextFields(schema: SchemaNode): ToolTextField[] {
	const rows: ToolTextField[] = [];
	const add = (path: string, node: SchemaNode, row: Omit<ToolTextField, "path" | "location" | "node">) =>
		rows.push({ path, location: path === "" ? "parameters" : `parameters${/^[[{⟨]/u.test(path) ? "" : "."}${path}`, node, ...row });
	if (description(schema) !== undefined) {
		add("", schema, { kind: "parameters", required: "—", needsDescription: false });
	}
	function visit(node: SchemaNode, path: string) {
		const required = new Set((node.required as string[] | undefined) ?? []);
		const named: [string, SchemaNode, ToolTextField["required"]][] = [
			...Object.entries((node.properties as Record<string, SchemaNode>) ?? {})
				.map(([name, field]): [string, SchemaNode, ToolTextField["required"]] =>
					[path ? `${path}.${name}` : name, field, required.has(name) ? "yes" : "no"]),
			...Object.entries((node.patternProperties as Record<string, SchemaNode>) ?? {})
				.map(([pattern, field]): [string, SchemaNode, ToolTextField["required"]] => [`${path}{${pattern}}`, field, "no"]),
			...(isNode(node.additionalProperties) ? [[`${path}{*}`, node.additionalProperties, "no"] as [string, SchemaNode, "no"]] : []),
		];
		for (const [fieldPath, field, fieldRequired] of named) {
			if (!isNode(field)) continue;
			add(fieldPath, field, { kind: "property", required: fieldRequired, needsDescription: propertyNeedsDescription(field) });
			visit(field, fieldPath);
		}
		if (isNode(node.items)) {
			if (description(node.items) !== undefined) add(`${path}[]`, node.items, { kind: "items", required: "—", needsDescription: false });
			visit(node.items, `${path}[]`);
		}
		const unionArms = arms(node);
		unionArms.forEach((arm, index) => {
			if (!isNode(arm)) return;
			const structured = arm.properties || arm.items || arm.anyOf || arm.oneOf;
			if (!structured && description(arm) === undefined) return;
			const armPath = structured ? `${path}${armLabel(arm, index, unionArms.length)}` : path;
			if (description(arm) !== undefined) {
				add(armPath, arm, { kind: "arm", required: "—", arm: { index, count: unionArms.length }, needsDescription: false });
			}
			visit(arm, armPath);
		});
	}
	visit(schema, "");
	return rows;
}

/** One rule violation: a rule, the tool, and where in the tool's text. */
export interface ToolTextFinding {
	rule: ToolTextRule;
	tool: string;
	/** `description`, `promptSnippet`, `promptGuidelines[n]`, `cli.examples[n]`, `examples[n]`, `parameters` or `parameters.<path>`. */
	location: string;
	/** Short evidence, such as the matched history markers or the length. */
	detail: string;
}

/** Sentences in a text: sentence ends followed by space or the end, plus an unterminated tail. */
export function sentenceCount(text: string): number {
	const trimmed = text.trim();
	if (!trimmed) return 0;
	const ends = [...trimmed.matchAll(/[.!?](?=\s|$)/g)];
	const tail = trimmed.slice((ends.at(-1)?.index ?? -1) + 1).trim();
	return ends.length + (tail ? 1 : 0);
}

/** Every rule violation in one tool's model-visible text, in a stable order. */
export function toolTextFindings(tool: ToolContract): ToolTextFinding[] {
	const findings: ToolTextFinding[] = [];
	const add = (rule: ToolTextRule, location: string, detail: string) => findings.push({ rule, tool: tool.name, location, detail });
	const history = (location: string, text: string | undefined) => {
		const markers = historyMarkers(text);
		if (markers.length) add("history-marker", location, markers.join(", "));
	};
	const { toolDescriptionMaxChars, toolDescriptionMinChars, toolDescriptionMinSentences, fieldDescriptionMaxChars } = TOOL_TEXT_LIMITS;

	const text = tool.description ?? "";
	if (!text.trim()) add("missing-description", "description", "no tool description");
	history("description", text);
	if (text.length > toolDescriptionMaxChars) add("too-long", "description", `${text.length} > ${toolDescriptionMaxChars} chars`);
	const sentences = sentenceCount(text);
	if (text.trim() && (text.length < toolDescriptionMinChars || sentences < toolDescriptionMinSentences)) {
		add("too-short", "description", `${text.length} chars, ${sentences} sentence${sentences === 1 ? "" : "s"}`);
	}
	history("promptSnippet", tool.promptSnippet);
	(tool.promptGuidelines ?? []).forEach((guideline, index) => {
		const location = `promptGuidelines[${index}]`;
		history(location, guideline);
		if (!guideline.includes(tool.name)) add("guideline-names-tool", location, `does not contain ${tool.name}`);
	});
	(tool.cli?.examples ?? []).forEach((example, index) => {
		const location = `cli.examples[${index}]`;
		if (!example.description.trim()) add("missing-description", location, "no example description");
		history(location, example.description);
	});
	(tool.examples ?? []).forEach((example, index) => {
		const location = `examples[${index}]`;
		const rendered = renderToolExample(example);
		if (!example.description.trim()) add("missing-description", location, "no example description");
		history(location, rendered);
		if (rendered.length > TOOL_EXAMPLE_MAX_CHARS) add("too-long", location, `${rendered.length} > ${TOOL_EXAMPLE_MAX_CHARS} chars`);
	});
	for (const field of toolTextFields(tool.parameters as SchemaNode)) {
		const fieldText = description(field.node);
		if (field.needsDescription && !fieldText?.trim()) add("missing-description", field.location, "no field description");
		history(field.location, fieldText);
		if (fieldText && fieldText.length > fieldDescriptionMaxChars) {
			add("too-long", field.location, `${fieldText.length} > ${fieldDescriptionMaxChars} chars`);
		}
	}
	return findings;
}

/** The exception-list line of a finding: `<rule> <tool> <location>`. */
export const findingKey = ({ rule, tool, location }: Pick<ToolTextFinding, "rule" | "tool" | "location">): string =>
	`${rule} ${tool} ${location}`;

function withoutDescriptions(node: unknown): unknown {
	if (Array.isArray(node)) return node.map(withoutDescriptions);
	if (!isNode(node)) return node;
	return Object.fromEntries(Object.entries(node).map(([key, value]) =>
		[key, key === "description" && typeof value === "string" ? "" : withoutDescriptions(value)]));
}

function describedTextLength(node: unknown): number {
	if (Array.isArray(node)) return node.reduce((sum: number, item) => sum + describedTextLength(item), 0);
	if (!isNode(node)) return 0;
	return Object.entries(node).reduce((sum: number, [key, value]) =>
		sum + (key === "description" && typeof value === "string" ? value.length : describedTextLength(value)), 0);
}

/** Model-visible characters of one tool, by part; `total` is what the roster ceilings limit. */
export interface ToolTextSize {
	description: number;
	fieldDescriptions: number;
	shape: number;
	prompt: number;
	/** The examples block appended to the description (see `modelToolDescription`). */
	examples: number;
	total: number;
}

/**
 * Characters a model is given for one tool: the description, every field
 * description, the schema as compact JSON with descriptions emptied, the
 * prompt snippet and guidelines, and the examples block appended to the
 * description.
 */
export function toolTextSize(tool: ToolContract): ToolTextSize {
	const descriptionLength = tool.description.length;
	const fieldDescriptions = describedTextLength(tool.parameters);
	const shape = JSON.stringify(withoutDescriptions(tool.parameters)).length;
	const prompt = (tool.promptSnippet?.length ?? 0) +
		(tool.promptGuidelines ?? []).reduce((sum, rule) => sum + rule.length, 0);
	const examples = renderToolExamples(tool.examples).length;
	return {
		description: descriptionLength, fieldDescriptions, shape, prompt, examples,
		total: descriptionLength + fieldDescriptions + shape + prompt + examples,
	};
}

/** Repository path of the exception list: findings not fixed yet, which may only shrink. */
export const TOOL_TEXT_EXCEPTIONS_FILE = "packages/spellkave-tool-contracts/tool-text-exceptions.txt";
/** Repository path of the per-roster ceilings on model-visible characters. */
export const TOOL_TEXT_CEILINGS_FILE = "packages/spellkave-tool-contracts/tool-text-ceilings.json";
/** Command that removes fixed findings from the exception list; it never adds a finding or changes a ceiling. */
export const TOOL_TEXT_UPDATE_COMMAND = "pnpm --filter @spellkave/tool-contracts run tool-text:update";
/** Flag of the update command that also lowers each roster ceiling to the roster's current total; nothing raises one. */
export const TOOL_TEXT_LOWER_CEILINGS_FLAG = "--lower-ceilings";

const byCodeUnit = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Exception-list lines of a file, without comments and blank lines. */
export function parseToolTextExceptions(text: string): string[] {
	return text.split("\n").map((line) => line.trim()).filter((line) => line && !line.startsWith("#"));
}

/** The exception-list file for a set of finding keys: a short header, then one sorted line per finding. */
export function formatToolTextExceptions(keys: Iterable<string>): string {
	return [
		"# Tool-text findings not fixed yet: <rule> <tool> <location>, one per line, sorted.",
		"# This list may only shrink. Fix the text instead of adding a line.",
		`# Rules and commands: docs/maintainers/tool-descriptions.md. Remove fixed lines with: ${TOOL_TEXT_UPDATE_COMMAND}`,
		...[...new Set(keys)].sort(byCodeUnit),
	].join("\n") + "\n";
}

/** Findings missing from the list (`added`) and listed lines that no longer occur (`stale`). */
export function compareToolTextExceptions(
	findings: readonly ToolTextFinding[],
	listed: readonly string[],
): { added: ToolTextFinding[]; stale: string[] } {
	const current = new Set(findings.map(findingKey));
	const allowed = new Set(listed);
	return {
		added: findings.filter((finding) => !allowed.has(findingKey(finding))),
		stale: [...allowed].filter((key) => !current.has(key)).sort(byCodeUnit),
	};
}

/** Agent-facing failure text for findings that are not in the exception list. */
export function addedFindingsMessage(added: readonly ToolTextFinding[]): string {
	return [
		`${added.length} tool-text finding(s) are not in the exception list:`,
		...added.map((finding) => `  ${findingKey(finding)}  (${finding.detail})`),
		"Fix the text so the rule passes; the rules are in docs/maintainers/tool-descriptions.md.",
		`Do not add lines to ${TOOL_TEXT_EXCEPTIONS_FILE}: the list may only shrink.`,
	].join("\n");
}

/** Agent-facing failure text for listed findings that no longer occur. */
export function staleExceptionsMessage(stale: readonly string[]): string {
	return [
		`${stale.length} stale exception(s): these findings no longer occur, remove them from ${TOOL_TEXT_EXCEPTIONS_FILE}:`,
		...stale.map((key) => `  ${key}`),
		`Run ${TOOL_TEXT_UPDATE_COMMAND}; it only removes lines. Commit the shorter list.`,
	].join("\n");
}
