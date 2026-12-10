import { projectOperationCli } from "@spellkave/cli-plugin";
import { OperationError, ToolArgumentValidationError, ToolCapabilityUnavailableError } from "@spellkave/tool-contracts/operation";
import { UsageError } from "./args.ts";
import type { RecordIo } from "./output.ts";

/** A parser/availability diagnostic may identify the selected tool without choosing an exit. */
export class CliUsageError extends UsageError {
	constructor(message: string, readonly toolName?: string) { super(message); }
}
/** Normalize dispatch/parsing faults into the same typed boundary used by native operations. */
export function projectCliFailure(out: RecordIo, error: unknown) {
	const typed = error instanceof OperationError || error instanceof ToolArgumentValidationError || error instanceof ToolCapabilityUnavailableError
		? error : new OperationError(error instanceof UsageError ? "configuration" : "connection", error instanceof Error ? error.message : String(error), { cause: error });
	return projectOperationCli({ name: "cli" }, { out }, Promise.reject(typed), {
		renderError(error) {
			if (error instanceof ToolArgumentValidationError) {
				out.record({ kind: "error", scope: "usage", tool: error.toolName, message: `invalid parameters: ${error.issues.map(issue => `${issue.path || "/"} ${issue.message}`).join("; ")}` });
				return;
			}
			const usage = error instanceof OperationError && error.reason === "configuration";
			out.record({ kind: "error", scope: usage ? "usage" : "infra",
				...(error instanceof OperationError && error.cause instanceof CliUsageError && error.cause.toolName ? { tool: error.cause.toolName } : {}), message: error.message });
		},
	});
}
