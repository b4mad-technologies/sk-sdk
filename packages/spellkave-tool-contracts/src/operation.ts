import type { Static, TSchema } from "typebox";
import { Check } from "typebox/value";
import { OperationError, ToolArgumentValidationError, toolArgumentIssues } from "./operation-errors.ts";

export { isOperationError, isToolArgumentValidationError, OperationError, ToolArgumentValidationError, toolArgumentIssues } from "./operation-errors.ts";
import { ToolCapabilityUnavailableError } from "./capability-error.ts";
export { ToolCapabilityUnavailableError } from "./capability-error.ts";

/** A successful value may carry advisory findings; findings are not rejection. */
export type OperationOutcome<V, Code extends string = never> =
	| { readonly kind: "ok"; readonly value: V; readonly findings?: readonly OperationFinding[] }
	| { readonly kind: "rejected"; readonly code: Code; readonly message: string };

/** An advisory diagnostic. The owning operation defines its machine-readable code. */
export interface OperationFinding { readonly code: string; readonly message: string }

/** A transient progress update, independent of advisory result findings. */
export interface OperationProgress { readonly message: string }

/** Optional ports scoped to one invocation; never control the held session lifetime. */
export interface OperationInvocationOptions {
	readonly signal?: AbortSignal;
	readonly progress?: (event: OperationProgress) => void;
}

/** Captured process output, never a command's operation outcome. */
export interface OperationProcessResult {
	readonly status: number;
	readonly stdout: string;
	readonly stderr: string;
}

/** Portable side effects. Captured process execution is asynchronous and cancellable. */
export interface OperationHost {
	readonly cwd: string;
	readonly env: Readonly<Record<string, string | undefined>>;
	readFile(path: string): string | null;
	exists(path: string): boolean;
	/** Mode is applied at creation; exclusive refuses an existing file without changing it. */
	writeFile(path: string, contents: string, options?: { readonly mode?: number; readonly exclusive?: boolean }): void;
	/** Atomic replacement on the same filesystem. */
	rename(from: string, to: string): void;
	/** Remove one file, returning false if absent; never recursive. */
	remove(path: string): boolean;
	/** Recursively create directories, applying mode only to new directories. */
	mkdir(path: string, options?: { readonly mode?: number }): void;
	now(): number;
	run(command: string, args: readonly string[], options: { readonly cwd?: string; readonly env?: Readonly<Record<string, string | undefined>>; readonly signal: AbortSignal }): Promise<OperationProcessResult>;
	/**
	 * Run a child on the user's terminal: stdio inherited, nothing captured, the child is killed
	 * on abort. Present only when the host has an interactive terminal; hosts without one omit it.
	 * As with run, env replaces the whole child environment; omission uses the host environment.
	 */
	runInteractive?(command: string, args: readonly string[], options: {
		readonly cwd?: string;
		readonly env?: Readonly<Record<string, string | undefined>>;
		readonly signal: AbortSignal;
	}): Promise<{ readonly exitCode: number | null; readonly signal: string | null }>;
	/** Own process group, append-only log files, unref; no cancellation or automatic cleanup. */
	spawnDetached(command: string, args: readonly string[], options: {
		readonly cwd?: string; readonly env?: Readonly<Record<string, string | undefined>>;
		readonly stdout: string; readonly stderr: string;
	}): Promise<{ readonly pid: number }>;
	/** Exactly one positive pid. Zero signal probes existence; false means ESRCH. */
	kill(pid: number, signal: "SIGTERM" | "SIGKILL" | 0): boolean;
	sleep(ms: number, signal: AbortSignal): Promise<void>;
	/** Returns all HTTP statuses; redirects are not followed. Timeout covers the body too. */
	http(url: string, options: {
		readonly method?: string; readonly headers?: Readonly<Record<string, string>>; readonly body?: string;
		readonly timeoutMs: number; readonly signal: AbortSignal;
	}): Promise<{ readonly status: number; readonly body: string }>;
}

/** Require terminal capability before an operation starts interactive work. */
export function requireInteractive(host: OperationHost, what: string): NonNullable<OperationHost["runInteractive"]> {
	if (!host.runInteractive) {
		const error = new ToolCapabilityUnavailableError(what, "tty");
		error.message = `${what} needs an interactive terminal.`;
		throw error;
	}
	return host.runInteractive.bind(host);
}

/** Resolved connection data, without opening a world or owning its lifetime. */
export interface OperationConnection {
	readonly url: string;
	readonly db: string;
	readonly profile: string | undefined;
}

/** Effective values retain their provenance; plugins own their configuration keys. */
export interface OperationConfigValue { readonly value: string | undefined; readonly source: string }

/** No output or exit-code channel: progress may be ignored by any adapter. */
export interface OperationContextBase {
	readonly host: OperationHost;
	readonly signal: AbortSignal;
	readonly config: Readonly<Record<string, OperationConfigValue>>;
	readonly progress?: (event: OperationProgress) => void;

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
export interface Operation<P extends TSchema, V, W extends OperationWorldNeed = "none", Client = unknown, Code extends string = never> {
	readonly name: string;
	readonly description: string;
	readonly parameters: P;
	readonly world: W;
	/** Declared machine-readable rejection codes; omitted means no rejections. */
	readonly rejections?: readonly Code[];
	run(params: Static<P>, ctx: OperationContext<W, Client>): Promise<OperationOutcome<V, Code>>;
}

/** Infer parameters/rejections; validate arguments, cancellation, world grants and returned codes. */
export function defineOperation<P extends TSchema, V, W extends OperationWorldNeed, Client = unknown, const Code extends string = never>(
	operation: Omit<Operation<P, V, W, Client, NoInfer<Code>>, "rejections"> & { readonly rejections?: readonly Code[] },
): Operation<P, V, W, Client, Code> {
	const rejections = operation.rejections === undefined ? undefined : Object.freeze([...operation.rejections]);
	return { ...operation, ...(rejections === undefined ? {} : { rejections }), async run(params, ctx) {
		if (ctx.signal.aborted) throw new OperationError("aborted", "Operation aborted.", { cause: ctx.signal.reason });
		if (operation.world !== "none" && ctx.world?.kind !== operation.world) {
			throw new ToolCapabilityUnavailableError(operation.name, "world");
		}
		if (!Check(operation.parameters, params)) {
			throw new ToolArgumentValidationError(operation.name, toolArgumentIssues(operation.parameters, params));
		}
		// Project only declared grants; passing a connected host to a file operation cannot leak it.
		const { host, signal, config, progress } = ctx;
		const world = ctx.world;
		const granted = { host, signal, config, ...(progress === undefined ? {} : { progress }),
			...(operation.world === "none" || world === undefined ? {} : { world: {
				kind: world.kind, client: world.client,
				connection: { url: world.connection.url, db: world.connection.db, profile: world.connection.profile },
			} }) } as OperationContext<W, Client>;
		const outcome = await operation.run(params, granted);
		if (outcome.kind === "rejected" && !rejections?.includes(outcome.code)) {
			throw new TypeError(`Operation '${operation.name}' returned undeclared rejection code '${outcome.code}'.`);
		}
		return outcome;
	} };
}
