import type { TSchema } from "typebox";
import {
	OperationError, ToolArgumentValidationError, ToolCapabilityUnavailableError,
	type Operation, type OperationContext, type OperationOutcome, type OperationWorldNeed,
} from "@spellkave/tool-contracts/operation";
import { defineVerb, type SkContext, type SkVerb } from "./index.ts";
import { createNodeOperationHost } from "./node-operation-host.ts";

/** CLI-only metadata and presentation, kept outside the operation. */
export function operationVerb<P extends TSchema, V, W extends OperationWorldNeed, Client = unknown>(
	operation: Operation<P, V, W, Client>,
	options: {
		readonly positionals?: readonly string[];
		/** Render through the CLI sink; operations never print. */
		readonly render?: (outcome: OperationOutcome<V>, ctx: SkContext) => void;
	} & (W extends "none"
		? { readonly context?: (ctx: SkContext) => OperationContext<W, Client> }
		: { readonly context: (ctx: SkContext) => OperationContext<W, Client> }),
): SkVerb<P> {
	return defineVerb({
		name: operation.name, description: operation.description, parameters: operation.parameters,
		...(options.positionals === undefined ? {} : { positionals: options.positionals }),
		async run(params, ctx) {
			try {
				const context = (options.context?.(ctx) ?? {
					host: createNodeOperationHost(ctx.host.env, ctx.host.cwd),
					config: ctx.config, signal: new AbortController().signal,
				}) as OperationContext<W, Client>;
				const outcome = await operation.run(params, context);
				if (options.render) options.render(outcome, ctx);
				else ctx.out.record({ ...outcome });
				return outcome.kind === "rejected" ? 2 : outcome.findings?.length ? 3 : 0;
			} catch (error) {
				if (!(error instanceof ToolArgumentValidationError || error instanceof ToolCapabilityUnavailableError || error instanceof OperationError)) throw error;
				ctx.out.record({ kind: "error", message: error.message });
				return error instanceof ToolArgumentValidationError || (error instanceof OperationError && error.reason === "configuration") ? 1 : 2;
			}
		},
	});
}
