import type { ToolExample } from "./contract-data";

/** Most example calls one tool may declare. */
export const TOOL_EXAMPLES_MAX = 2;
/** Most characters one rendered example (its description line plus its arguments line) may have. */
export const TOOL_EXAMPLE_MAX_CHARS = 500;

/** One example as a model reads it: `- <description>` and the arguments as compact JSON. */
export function renderToolExample(example: ToolExample): string {
	return `- ${example.description}\n  ${JSON.stringify(example.args)}`;
}

/** The block appended to a tool description, or "" when the tool has no examples. */
export function renderToolExamples(examples: readonly ToolExample[] | undefined): string {
	if (!examples?.length) return "";
	return `\n\nExamples:\n${examples.map(renderToolExample).join("\n")}`;
}

/**
 * The description text a model is given for a tool: the prose description followed by its
 * example calls, if any. Every host that presents a tool to a model uses this instead of
 * `description`; human help prints `description` and the CLI examples.
 */
export function modelToolDescription(tool: { description: string; examples?: readonly ToolExample[] }): string {
	return tool.description + renderToolExamples(tool.examples);
}
