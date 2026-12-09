import type { TSchema } from "typebox";
import type { OperationContext } from "@spellkave/tool-contracts/operation";
import {
	operationFromTool, projectRosterResult, projectRosterFailure,
	type NodeToolCapabilities, type RosterOperation, type ToolDefinition,
} from "@spellkave/tool-contracts/runtime";
import { authorFacingToolDefinitions, type AuthorToolContext, type AuthorToolResult } from "./authoring.ts";

/**
 * Derive every AUTHOR operation from the canonical execution definitions, in roster
 * order. Choose none for local execution or per-call for a host-opened live target.
 * Each run requires an explicit OperationContext with host, config, signal and
 * matching world grant; this factory neither opens connections nor supplies hosts.
 * Context/capability ports are resolved per invocation, preserving caller scope.
 * Success and rejection retain the complete tool result through shared projection.
 */
export function createAuthorFacingOperations<W extends "none" | "per-call", Client = unknown>(
	options: {
		readonly world: W;
		/** Supply the existing AUTHOR workspace and authorized target ports. */
		readonly context: (ctx: OperationContext<W, Client>) => AuthorToolContext;
		/** Missing Node ports remain unavailable; no implementation is supplied by default. */
		readonly capabilities?: (ctx: OperationContext<W, Client>) => NodeToolCapabilities;
		/** Host-owned invocation identity, evaluated only when the operation runs. */
		readonly toolCallId: (ctx: OperationContext<W, Client>) => string;
	},
): RosterOperation<TSchema, AuthorToolResult<unknown>, W, Client>[] {
	return authorFacingToolDefinitions.map(definition => {
		const operation = operationFromTool(
			// The registry is heterogeneous; execution still validates each canonical schema.
			definition as ToolDefinition<AuthorToolContext, TSchema, AuthorToolResult<unknown>, NodeToolCapabilities>,
			{
				world: options.world,
				ports: ctx => ({ context: options.context(ctx), capabilities: options.capabilities?.(ctx) ?? {} }),
				toolCallId: options.toolCallId,
				outcome: result => projectRosterResult(result),
			},
		);
		return { ...operation, async run(params: Parameters<typeof operation.run>[0], ctx: OperationContext<W, Client>) {
			try { return await operation.run(params, ctx); }
			catch (error) {
				const failure = projectRosterFailure(error, refusal => ({
					content: [{ type: "text" as const, text: refusal.message }], details: { ok: false, ...refusal },
				}));
				if (failure) return failure;
				throw error;
			}
		} };
	});
}
