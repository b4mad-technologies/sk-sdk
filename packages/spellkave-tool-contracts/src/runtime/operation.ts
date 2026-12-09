import type { ToolContract } from "@spellkave/tool-contracts";
import { HOST_CODES, type HostCode } from "@spellkave/world-model";
import type { Static, TSchema } from "typebox";
import { defineOperation, OperationError, type Operation, type OperationContext, type OperationOutcome, type OperationWorldNeed } from "../operation.ts";
import { bindTool, type ToolDefinition, type ToolRuntimePorts } from "./runtime.ts";

/** Local player diagnostics plus existing rejected/unobserved action outcomes. */
export type RosterOperationCode = HostCode | "rejected" | "unobserved";

/** Lossless roster outcome: rejection retains the complete result and server provenance. */
export type RosterOperationOutcome<V> =
	| Extract<OperationOutcome<V>, { kind: "ok" }>
	| { readonly kind: "rejected"; readonly result: V; readonly code: RosterOperationCode; readonly message: string;
		readonly failure_kind?: string; readonly refusal_code?: string };

/** An operation retaining canonical roster metadata and its projected result type. */
export interface RosterOperation<P extends TSchema, V, W extends OperationWorldNeed, Client = unknown>
	extends Operation<P, V, W, Client, RosterOperationCode> {
	readonly roster: ToolContract;
	run(params: Static<P>, ctx: OperationContext<W, Client>): Promise<RosterOperationOutcome<V>>;
}

/** Wrap an unchanged roster body with explicit world lifetime and result projection. */
export function operationFromTool<TContext, P extends TSchema, R, Caps extends object, V, W extends OperationWorldNeed, Client = unknown>(
	definition: ToolDefinition<TContext, P, R, Caps>,
	options: {
		/** PLAYER always session; AUTHOR local none / live per-call. */
		world: W;
		ports(ctx: OperationContext<W, Client>): ToolRuntimePorts<TContext, Caps, R>;
		toolCallId(ctx: OperationContext<W, Client>): string;
		outcome(result: R): RosterOperationOutcome<V>;
	},
): RosterOperation<P, V, W, Client> {
	if ((definition.roles.includes("PLAYER") && options.world !== "session") ||
		(definition.roles.includes("AUTHOR") && options.world === "session")) {
		throw new OperationError("configuration", `Invalid world lifetime for ${definition.name}.`);
	}
	const operation = defineOperation<P, V, W, Client, RosterOperationCode>({
		name: definition.name, description: definition.description, parameters: definition.parameters, world: options.world,
		// Reuse the canonical value set; server provenance is carried in separate fields.
		rejections: [...Object.keys(HOST_CODES) as HostCode[], "rejected", "unobserved"],
		async run(params, ctx) {
			const ports = options.ports(ctx);
			// The world declaration lowers to the existing requiredCapabilities gate.
			const bound = bindTool<TContext, P, R, Caps & { world?: unknown }>({
				...definition,
				requiredCapabilities: [...(definition.requiredCapabilities ?? []), ...(options.world === "none" ? [] : ["world" as const])],
			}, { ...ports, capabilities: { ...ports.capabilities, ...(options.world === "none" ? {} : { world: ctx.world }) } });
			const outcome = options.outcome(await bound.execute(options.toolCallId(ctx), params));
			if (outcome.kind === "rejected" && !Object.hasOwn(outcome, "result")) {
				throw new TypeError("Roster rejection must retain its complete result.");
			}
			return outcome;
		},
	});
	// defineOperation validates and projects context but returns the outcome unchanged.
	return { ...operation, roster: definition } as RosterOperation<P, V, W, Client>;
}
