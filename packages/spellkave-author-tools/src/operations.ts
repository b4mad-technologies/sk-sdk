import { withWorkspaceWriteLock, WorkspaceLockError, writesScratchWorkspace } from "./workspace-write-lock.ts";
import type { TSchema } from "typebox";
import { APPLYSET_APPLY_TOOL } from "@spellkave/tool-contracts";
import type { OperationContext } from "@spellkave/tool-contracts/operation";
import {
	operationFromTool, projectRosterResult, projectRosterFailure,
	type NodeToolCapabilities, type RosterOperation, type RosterOperationOutcome, type ToolDefinition,
} from "@spellkave/tool-contracts/runtime";
import { authorFacingToolDefinitions, type AuthorToolContext, type AuthorToolResult } from "./authoring.ts";

/** Canonical applyset refusals and advisory differences belong to native outcomes, not CLI statuses. */
function authorOutcome(name: string, result: AuthorToolResult<unknown>): RosterOperationOutcome<AuthorToolResult<unknown>> {
	const outcome = projectRosterResult(result);
	if (outcome.kind !== "ok" || name !== APPLYSET_APPLY_TOOL) return outcome;
	const details = result.details as { differences?: boolean; dry_run?: boolean; refused_by_extent?: readonly unknown[] } | undefined;
	if (details?.refused_by_extent?.length) return { kind: "rejected", code: "rejected", result, message: "The requested rows are outside the admitted extent." };
	return details?.differences === true && details.dry_run === true
		? { ...outcome, findings: [{ code: "applyset_differences", message: "The applyset has differences." }] } : outcome;
}

/**
 * Derive every AUTHOR operation from the canonical execution definitions, in roster
 * order. Choose none for local execution or per-call for a host-opened live target.
 * Each run requires an explicit OperationContext with host, config, signal and
 * matching world grant; this factory neither opens connections nor supplies hosts.
 * Context/capability ports are resolved per invocation, preserving caller scope.
 * Success and rejection retain the complete tool result through shared projection.
 * Applyset dry-run differences are advisory findings; extent refusals are rejections.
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
		// The registry is heterogeneous; execution still validates each canonical schema.
		const body = definition as ToolDefinition<AuthorToolContext, TSchema, AuthorToolResult<unknown>, NodeToolCapabilities>;
		const locked: typeof body = { ...body, run: (context, params, id, capabilities) => {
			const run = () => body.run(context, params, id, capabilities);
			return writesScratchWorkspace(body.name) ? withWorkspaceWriteLock(context.workspace, run) : run();
		} };
		const operation = operationFromTool(
			locked,
			{
				world: options.world,
				ports: ctx => ({ context: options.context(ctx), capabilities: options.capabilities?.(ctx) ?? {} }),
				toolCallId: options.toolCallId,
				outcome: result => authorOutcome(definition.name, result),
			},
		);
		return { ...operation, roster: definition, async run(params: Parameters<typeof operation.run>[0], ctx: OperationContext<W, Client>) {
			try { return await operation.run(params, ctx); }
			catch (error) {
				if (error instanceof WorkspaceLockError) {
					return { kind: "rejected" as const, code: "rejected" as const, message: error.message,
						result: { content: [{ type: "text" as const, text: error.message }], details: { ok: false, code: "workspace_locked", message: error.message } } };
				}
				const failure = projectRosterFailure(error, refusal => ({
					content: [{ type: "text" as const, text: refusal.message }], details: { ok: false, ...refusal },
				}));
				if (failure) return failure;
				throw error;
			}
		} };
	});
}
