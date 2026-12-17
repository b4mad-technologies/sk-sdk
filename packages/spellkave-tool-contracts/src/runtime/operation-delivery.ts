import type { TSchema } from "typebox";
import { isOperationError, OperationError, type OperationContext, type OperationWorldNeed } from "../operation.ts";
import type { BoundTool } from "./runtime.ts";
import type { RosterOperation } from "./operation.ts";
import type { RosterToolResult } from "./result-projection.ts";

/** Bind native roster operations for agent delivery with explicit grants, independent call IDs and lossless envelopes. */
export function bindRosterOperations<W extends OperationWorldNeed, Client, P extends TSchema, Value extends RosterToolResult>(
	invocation: OperationContext<W, Client>,
	create: (toolCallId: (ctx: OperationContext<W, Client>) => string) => readonly RosterOperation<P, Value, W, Client>[],
	failure?: (name: string, error: unknown) => Value | undefined | Promise<Value | undefined>,
): BoundTool<P, Value>[] {
	const callIds = new WeakMap<AbortSignal, string>();
	return create(ctx => {
		const id = callIds.get(ctx.signal);
		if (id === undefined) throw new OperationError("configuration", "Missing roster invocation ID.");
		return id;
	}).map(operation => ({
		name: operation.roster.name, label: operation.roster.label,
		description: operation.roster.description, executionMode: operation.roster.executionMode,
		roles: operation.roster.roles, admission: operation.roster.admission,
		...(operation.roster.promptSnippet === undefined ? {} : { promptSnippet: operation.roster.promptSnippet }),
		...(operation.roster.promptGuidelines === undefined ? {} : { promptGuidelines: operation.roster.promptGuidelines }),
		...(operation.roster.cli === undefined ? {} : { cli: operation.roster.cli }),
		...(operation.roster.examples === undefined ? {} : { examples: operation.roster.examples }),
		parameters: operation.parameters,
		async execute(id, params, options = {}) {
			const signal = AbortSignal.any([invocation.signal, ...(options.signal ? [options.signal] : [])]);
			callIds.set(signal, id);
			try {
				const outcome = await operation.run(params, { ...invocation, signal, ...(options.progress ? { progress: options.progress } : {}) });
				return outcome.kind === "ok" ? outcome.value : outcome.result;
			} catch (error) {
				const result = await failure?.(operation.name, error);
				if (result) return result;
				if (isOperationError(error) && error.reason === "configuration" && typeof error.cause === "object" && error.cause !== null && "content" in error.cause && "details" in error.cause && Array.isArray(error.cause.content)) return error.cause as Value;
				throw error;
			} finally { callIds.delete(signal); }
		},
	}));
}
