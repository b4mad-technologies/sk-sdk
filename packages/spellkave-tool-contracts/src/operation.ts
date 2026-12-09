import type { HostCode } from "@spellkave/world-model";
import type { Static, TSchema } from "typebox";
import { Check, Errors } from "typebox/value";
import { OperationError, ToolArgumentValidationError } from "./operation-errors.ts";

export { OperationError, ToolArgumentValidationError } from "./operation-errors.ts";
import { ToolCapabilityUnavailableError } from "./capability-error.ts";
export { ToolCapabilityUnavailableError } from "./capability-error.ts";

/** A successful value may carry advisory findings; findings are not rejection. */
export type OperationOutcome<V> =
	| { readonly kind: "ok"; readonly value: V; readonly findings?: readonly OperationFinding[] }
	| { readonly kind: "rejected"; readonly code: HostCode | "rejected" | "unobserved"; readonly message: string; readonly failure_kind?: string; readonly refusal_code?: string };

/** An advisory diagnostic. The owning operation defines its machine-readable code. */
export interface OperationFinding { readonly code: string; readonly message: string }

/** Captured process output, never a command's operation outcome. */
export interface OperationProcessResult {
	readonly status: number;
	readonly stdout: string;
	readonly stderr: string;
}

/** Portable side effects. Process execution must be asynchronous and cancellable. */
export interface OperationHost {
	readonly cwd: string;
	readonly env: Readonly<Record<string, string | undefined>>;
	readFile(path: string): string | null;
	exists(path: string): boolean;
	writeFile(path: string, contents: string): void;
	now(): number;
	run(command: string, args: readonly string[], options: { readonly cwd?: string; readonly signal: AbortSignal }): Promise<OperationProcessResult>;
}

/** Resolved connection data, without opening a world or owning its lifetime. */
export interface OperationConnection {
	readonly url: string;
	readonly db: string;
	readonly token: string | undefined;
	readonly profile: string | undefined;
}

/** Effective values retain their provenance; plugins own their configuration keys. */
export interface OperationConfigValue { readonly value: string | undefined; readonly source: string }

/** No output or exit-code channel: progress may be ignored by any adapter. */
export interface OperationContextBase {
	readonly host: OperationHost;
	readonly signal: AbortSignal;
	readonly config: Readonly<Record<string, OperationConfigValue>>;
	readonly progress?: (finding: OperationFinding) => void;

}

/** World lifetime requested from the host, never opened by an operation. */
export type OperationWorldNeed = "none" | "per-call" | "session";

/** A host-owned connection/client, alive for the declared lifetime. */
export interface OperationWorld<W extends Exclude<OperationWorldNeed, "none">, Client = unknown> {
	readonly kind: W;
	readonly connection: OperationConnection;
	/** A per-call client or held seat interface; daemon and in-process hosts adapt the same port. */
	readonly client: Client;
}

/** File-only operations cannot access a connection, even if a caller holds one. */
export type OperationContext<W extends OperationWorldNeed = "none", Client = unknown> = OperationContextBase &
	(W extends "none" ? { readonly world?: never } : { readonly world: OperationWorld<Exclude<W, "none">, Client> });

/** A plugin declares and validates its own configuration independently of the CLI core. */
export interface OperationConfigKey<P extends TSchema = TSchema> {
	readonly name: string;
	readonly description: string;
	readonly schema: P;
}

/** Schema-typed library function shared by CLI, agent and direct-import adapters. */
export interface Operation<P extends TSchema, V, W extends OperationWorldNeed = "none", Client = unknown> {
	readonly name: string;
	readonly description: string;
	readonly parameters: P;
	readonly world: W;
	/** Derived from world: none requires no world capability, other lifetimes require world. */
	readonly requiredCapabilities: readonly "world"[];
	run(params: Static<P>, ctx: OperationContext<W, Client>): Promise<OperationOutcome<V>>;
}

/** Infer parameters and validate arguments, cancellation and the declared world capability. */
export function defineOperation<P extends TSchema, V, W extends OperationWorldNeed, Client = unknown>(
	operation: Omit<Operation<P, V, W, Client>, "requiredCapabilities">,
): Operation<P, V, W, Client> {
	const requiredCapabilities = operation.world === "none" ? [] : ["world" as const];
	return { ...operation, requiredCapabilities, async run(params, ctx) {
		if (ctx.signal.aborted) throw new OperationError("aborted", "Operation aborted.", { cause: ctx.signal.reason });
		if (requiredCapabilities.length && ctx.world?.kind !== operation.world) {
			throw new ToolCapabilityUnavailableError(operation.name, "world");
		}
		if (!Check(operation.parameters, params)) {
			throw new ToolArgumentValidationError(operation.name, [...Errors(operation.parameters, params)].map(issue => ({ path: issue.instancePath, message: issue.message })));
		}
		// Project only declared grants; passing a connected host to a file operation cannot leak it.
		const { host, signal, config, progress } = ctx;
		const granted = { host, signal, config, ...(progress === undefined ? {} : { progress }),
			...(operation.world === "none" ? {} : { world: ctx.world }) } as OperationContext<W, Client>;
		return operation.run(params, granted);
	} };
}
