/**
 * Runtime argument-validation finding with its schema path and diagnostic message.
 */
export interface ToolArgumentIssue {
	path: string;
	message: string;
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
