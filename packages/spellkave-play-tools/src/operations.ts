import type { TSchema } from "typebox";
import { OperationError, type OperationContext } from "@spellkave/tool-contracts/operation";
import {
	operationFromTool, projectRosterResult,
	type BoundTool, type NodeToolCapabilities, type RosterOperation, type ToolDefinition,
} from "@spellkave/tool-contracts/runtime";
import {
	createPlayerFacingTools, createDmExtensionTools,
	playerFacingToolDefinitions, dmExtensionToolDefinitions,
	type PlayerToolState, type SpellkaveToolContext,
} from "./tools.ts";
import type { ToolResult } from "./tool-registry.ts";

/** Explicit ports and observation state belonging to one held PLAYER/DM context. */
export interface PlayerOperationOptions {
	/** Create once with createPlayerToolState(context); share across PLAYER and DM factories. */
	readonly state: PlayerToolState;
	readonly capabilities?: NodeToolCapabilities;
	readonly toolCallId: (ctx: OperationContext<"session", SpellkaveToolContext>) => string;
}

type Definition = ToolDefinition<SpellkaveToolContext, TSchema, ToolResult<unknown>, NodeToolCapabilities>;
type Prepared = BoundTool<TSchema, ToolResult<unknown>>;

function operations(
	definitions: readonly Definition[], prepared: readonly Prepared[],
	context: SpellkaveToolContext, options: PlayerOperationOptions,
): RosterOperation<TSchema, ToolResult<unknown>, "session", SpellkaveToolContext>[] {
	return definitions.map((definition, index) => {
		const tool = prepared[index]!;
		return operationFromTool({
			...definition, parameters: tool.parameters, schema: tool.parameters,
			// Bind classification/decorators once above the invocation boundary;
			// operationFromTool's per-call wrapper owns no observation cursors.
			run: (_context, params, id) => tool.execute(id, params),
		}, {
			world: "session",
			ports(ctx) {
				if (ctx.world.client !== context) throw new OperationError("configuration", "Operation requires its held PLAYER/DM context.");
				return { context, capabilities: options.capabilities ?? {}, validateArguments: false };
			},
			toolCallId: options.toolCallId,
			outcome: result => projectRosterResult(result),
		});
	});
}

/**
 * Derive all 23 PLAYER operations, preserving offered schemas and the existing
 * act-refusal/delta/scene/session pipeline. Construct once per held context and
 * run with that same context as the session world's client. Native schema errors
 * remain typed usage errors; agent delivery owns malformed_args translation.
 */
export function createPlayerFacingOperations(context: SpellkaveToolContext, options: PlayerOperationOptions) {
	return operations(
		playerFacingToolDefinitions as readonly Definition[],
		createPlayerFacingTools(context, options.capabilities, false, options.state) as Prepared[],
		context, options,
	);
}

/**
 * Derive all 17 DM extension operations over a held world subscription. Encounter
 * session open/close are game operations, not acquisition/disposal of that world
 * subscription. Share the same PlayerToolState with related PLAYER operations.
 */
export function createDmExtensionOperations(context: SpellkaveToolContext, options: PlayerOperationOptions) {
	return operations(
		dmExtensionToolDefinitions as readonly Definition[],
		createDmExtensionTools(context, options.capabilities, false, options.state) as Prepared[],
		context, options,
	);
}
