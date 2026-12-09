import type { ToolContract } from "@spellkave/tool-contracts";
import type { TSchema } from "typebox";
import { defineOperation, OperationError, type Operation, type OperationContext, type OperationOutcome, type OperationWorldNeed } from "../operation.ts";
import { bindTool, type ToolDefinition, type ToolRuntimePorts } from "./runtime.ts";

/** Wrap an unchanged roster body with explicit world lifetime and result projection. */
export function operationFromTool<TContext, P extends TSchema, R, Caps extends object, V, W extends OperationWorldNeed, Client = unknown>(
	definition: ToolDefinition<TContext, P, R, Caps>,
	options: {
		/** PLAYER always session; AUTHOR local none / live per-call. */
		world: W;
		ports(ctx: OperationContext<W, Client>): ToolRuntimePorts<TContext, Caps, R>;
		toolCallId(ctx: OperationContext<W, Client>): string;
		outcome(result: R): OperationOutcome<V>;
	},
): Operation<P, V, W, Client> & { readonly roster: ToolContract } {
	if ((definition.roles.includes("PLAYER") && options.world !== "session") ||
		(definition.roles.includes("AUTHOR") && options.world === "session")) {
		throw new OperationError("configuration", `Invalid world lifetime for ${definition.name}.`);
	}
	const operation = defineOperation<P, V, W, Client>({
		name: definition.name, description: definition.description, parameters: definition.parameters, world: options.world,
		async run(params, ctx) {
			const ports = options.ports(ctx);
			// The world declaration lowers to the existing requiredCapabilities gate.
			const bound = bindTool<TContext, P, R, Caps & { world?: unknown }>({
				...definition,
				requiredCapabilities: [...(definition.requiredCapabilities ?? []), ...(options.world === "none" ? [] : ["world" as const])],
			}, { ...ports, capabilities: { ...ports.capabilities, ...(options.world === "none" ? {} : { world: ctx.world }) } });
			return options.outcome(await bound.execute(options.toolCallId(ctx), params));
		},
	});
	return { ...operation, roster: definition };
}
