import {
	createAuthorFacingBoundTools as bindAuthorTools,
	type AuthorFacingBoundTool,
} from "../../authoring";
import type { ToolResult } from "../../tool-registry";

function isContentBlock(value: unknown): value is ToolResult<unknown>["content"][number] {
	if (value === null || typeof value !== "object" || !("type" in value)) return false;
	if (value.type === "text") return "text" in value && typeof value.text === "string";
	return value.type === "image" && "data" in value && typeof value.data === "string"
		&& "mimeType" in value && typeof value.mimeType === "string";
}

function isToolResult(value: unknown): value is Pick<ToolResult<unknown>, "content" | "details"> {
	return value !== null && typeof value === "object" && "details" in value
		&& "content" in value && Array.isArray(value.content) && value.content.every(isContentBlock);
}

/** The heterogeneous public registry returns unknown; check the envelope before tests inspect it. */
export function checkedAuthorTool(tool: AuthorFacingBoundTool) {
	return {
		...tool,
		execute: async (...call: Parameters<AuthorFacingBoundTool["execute"]>) => {
			const result = await tool.execute(...call);
			if (!isToolResult(result)) throw new Error(`invalid AUTHOR result from ${tool.name}`);
			return result;
		},
	};
}

export function createAuthorFacingBoundTools(...args: Parameters<typeof bindAuthorTools>) {
	return bindAuthorTools(...args).map(checkedAuthorTool);
}
