import { getToolContract } from "@spellkave/tool-contracts";
import { createAuthorFacingOperations, type AuthorToolContext } from "@spellkave/author-tools";
import {
	createPlayerFacingOperations, createDmExtensionOperations, createPaceTimeOperations,
	createPlayerToolState, type SpellkaveToolContext, type PaceTimePort,
} from "@spellkave/play-tools";
import { isOperationError, OperationError, type OperationContextBase, type OperationContext, type OperationConnection } from "@spellkave/tool-contracts/operation";
import type { BoundTool, RosterOperation } from "@spellkave/tool-contracts/runtime";
import type { TSchema } from "typebox";
import { createActingContextOperations, type ActingContextPort } from "../acting-context.ts";
import type { ToolResult } from "../player-tools/tool-registry.ts";

/** Ports already authorized and owned by one caller session. */
export interface CallerOperationPorts {
	readonly player: SpellkaveToolContext;
	readonly author: AuthorToolContext;
	readonly pace: PaceTimePort;
	readonly acting: ActingContextPort;
}

/** Bind native descriptors once; one held state survives all tool-list refreshes. */
export function bindCallerOperations(ports: CallerOperationPorts, connection: OperationConnection, invocation: OperationContextBase) {
	// defineOperation projects context objects but preserves the invocation signal.
	// Key IDs by that signal so concurrent reply windows cannot borrow another ID.
	const callIds = new WeakMap<AbortSignal, string>();
	const toolCallId = (ctx: OperationContextBase) => {
		const id = callIds.get(ctx.signal);
		if (id === undefined) throw new OperationError("configuration", "Missing session invocation ID.");
		return id;
	};
	const state = createPlayerToolState(ports.player);
	const playerOptions = { state, toolCallId };
	function bind<W extends "session" | "per-call", Client>(
		operation: RosterOperation<TSchema, unknown, W, Client>, client: Client,
	): BoundTool<TSchema, ToolResult<unknown>> {
		return {
			...getToolContract(operation.name), parameters: operation.parameters,
			async execute(id, args, options = {}) {
				const controller = new AbortController();
				const signal = AbortSignal.any([invocation.signal, controller.signal, ...(options.signal ? [options.signal] : [])]);
				callIds.set(signal, id);
				try {
					const ctx = { ...invocation, signal, ...(options.progress ? { progress: options.progress } : {}), world: { kind: operation.world, connection, client } } as unknown as OperationContext<W, Client>;
					const outcome = await operation.run(args, ctx);
					return (outcome.kind === "ok" ? outcome.value : outcome.result) as ToolResult<unknown>;
				} catch (error) {
					// Usage is thrown natively; agent delivery retains its original result.
					if (isOperationError(error) && error.reason === "configuration" && typeof error.cause === "object" && error.cause !== null && "content" in error.cause && "details" in error.cause && Array.isArray(error.cause.content)) return error.cause as ToolResult<unknown>;
					throw error;
				} finally {
					callIds.delete(signal);
				}
			},
		};
	}
	return [
		...createPlayerFacingOperations(ports.player, playerOptions).map(operation => bind(operation, ports.player)),
		...createDmExtensionOperations(ports.player, playerOptions).map(operation => bind(operation, ports.player)),
		// AUTHOR ports are borrowed for one invocation of the held caller session.
		// The binding owns the connection; the operation never acquires or closes it.
		...createAuthorFacingOperations({ world: "per-call", context: () => ports.author, toolCallId }).map(operation => bind(operation, ports.author)),
		...createPaceTimeOperations(ports.pace, { toolCallId }).map(operation => bind(operation, ports.pace)),
		...createActingContextOperations(ports.acting, { toolCallId }).map(operation => bind(operation, ports.acting)),
	];
}
