import type { TSchema } from "typebox";
import { OperationError, type OperationContext } from "@spellkave/tool-contracts/operation";
import type { BoundTool, RosterOperation } from "@spellkave/tool-contracts/runtime";
import type { ToolResult } from "./tool-registry.ts";

/** Bind native session operations for agent delivery with explicit grants, independent call IDs and lossless envelopes. */
export function bindSessionOperations<Client, P extends TSchema, Value extends ToolResult<unknown>>(
	invocation: OperationContext<"session", Client>,
	create: (toolCallId: (ctx: OperationContext<"session", Client>) => string) => readonly RosterOperation<P, Value, "session", Client>[],
	failure?: (name: string, error: unknown) => Value | undefined | Promise<Value | undefined>,
): BoundTool<P, Value>[] {
	const callIds = new WeakMap<AbortSignal, string>();
	return create(ctx => {
		const id = callIds.get(ctx.signal);
		if (id === undefined) throw new OperationError("configuration", "Missing session invocation ID.");
		return id;
	}).map(operation => ({
		name: operation.roster.name, label: operation.roster.label,
		description: operation.roster.description, executionMode: operation.roster.executionMode,
		roles: operation.roster.roles, admission: operation.roster.admission,
		...(operation.roster.promptSnippet === undefined ? {} : { promptSnippet: operation.roster.promptSnippet }),
		...(operation.roster.promptGuidelines === undefined ? {} : { promptGuidelines: operation.roster.promptGuidelines }),
		...(operation.roster.cli === undefined ? {} : { cli: operation.roster.cli }),
		parameters: operation.parameters,
		async execute(id, params) {
			const signal = AbortSignal.any([invocation.signal]);
			callIds.set(signal, id);
			try {
				const outcome = await operation.run(params, { ...invocation, signal });
				return outcome.kind === "ok" ? outcome.value : outcome.result;
			} catch (error) {
				const result = await failure?.(operation.name, error);
				if (result) return result;
				if (error instanceof OperationError && error.reason === "configuration" && typeof error.cause === "object" && error.cause !== null && "content" in error.cause && "details" in error.cause && Array.isArray(error.cause.content)) return error.cause as Value;
				throw error;
			} finally { callIds.delete(signal); }
		},
	}));
}
