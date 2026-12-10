import type { TSchema } from "typebox";
import { Errors } from "typebox/value";

/**
 * Runtime argument-validation finding with its schema path and diagnostic message.
 */
export interface ToolArgumentIssue {
	path: string;
	message: string;
}

/**
 * Argument-validation findings for `value` against `schema`, in TypeBox order. A refused
 * unknown key gets its own finding whose path names the key, so a caller sees which field
 * to drop instead of only the object that holds it.
 */
export function toolArgumentIssues(schema: TSchema, value: unknown): ToolArgumentIssue[] {
	return [...Errors(schema, value)].flatMap((issue) => {
		const extra = issue.keyword === "additionalProperties"
			? (issue.params as { additionalProperties?: unknown }).additionalProperties
			: undefined;
		if (!Array.isArray(extra) || extra.length === 0) return [{ path: issue.instancePath, message: issue.message }];
		return extra.map((key) => ({
			path: `${issue.instancePath}/${String(key).replace(/~/g, "~0").replace(/\//g, "~1")}`,
			message: "is not a parameter of this tool",
		}));
	});
}

/** Raised before an execution body receives invalid TypeBox arguments. */
export class ToolArgumentValidationError extends Error {
	readonly toolName: string;
	readonly issues: readonly ToolArgumentIssue[];

	constructor(toolName: string, issues: readonly ToolArgumentIssue[]) {
		super(`Invalid arguments for '${toolName}'.`);
		this.name = "ToolArgumentValidationError";
		this.toolName = toolName;
		this.issues = issues;
	}
}

/** Infrastructure/configuration failures are thrown, never world rejections. */
export class OperationError extends Error {
	override readonly name = "OperationError";
	readonly reason: "configuration" | "connection" | "filesystem" | "process" | "aborted";
	constructor(reason: OperationError["reason"], message: string, options?: ErrorOptions) {
		super(message, options);
		this.reason = reason;
	}
}
