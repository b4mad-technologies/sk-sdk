import type { Static, TSchema } from "typebox";
import { Check } from "typebox/value";
import {
	isOperationError, isToolArgumentValidationError, OperationError, ToolArgumentValidationError, ToolCapabilityUnavailableError, toolArgumentIssues,
	type Operation, type OperationContext, type OperationOutcome, type OperationWorld, type OperationWorldNeed,
} from "@spellkave/tool-contracts/operation";
import {
	defineVerb, EXIT_OK, EXIT_USAGE, EXIT_IN_WORLD, EXIT_LINT,
	type SkContext, type SkVerb, type ExitCode,
} from "./index.ts";
import { withOperationInvocation, type OperationInterruptSource } from "./invocation.ts";

/** CLI-only result/error projection. Operations receive no output or exit channel. */
export interface CliRenderOptions<V, Code extends string, Context extends Pick<SkContext, "out"> = SkContext> {
	readonly failOnFindings?: boolean;
	readonly render?: (outcome: OperationOutcome<V, Code>, ctx: Context) => void | Promise<void>;
	/** Presentation only: classification and exit status belong to the shared boundary. */
	readonly renderError?: (error: OperationError | ToolArgumentValidationError | ToolCapabilityUnavailableError, ctx: Context, record: Readonly<Record<string, unknown>>) => void | Promise<void>;
}

/** A host-acquired grant and the cleanup required for this invocation or session lease. */
export interface AcquiredOperation<W extends "per-call" | "session", Client> {
	readonly world: OperationWorld<W, Client>;
	close(): void | Promise<void>;
}

/** Typed CLI metadata and host acquisition; a file operation cannot acquire a world. */
export type OperationCliOptions<P extends TSchema, V, W extends OperationWorldNeed, Client, Code extends string> =
	CliRenderOptions<V, Code> & {
		readonly positionals?: readonly string[];
		readonly interrupts?: OperationInterruptSource;
		readonly exit?: (status: 130) => void;
	} & (W extends "none" ? { readonly acquire?: never } : {
		readonly acquire: (params: Static<P>, ctx: SkContext, signal: AbortSignal) =>
			AcquiredOperation<Exclude<W, "none">, Client> | Promise<AcquiredOperation<Exclude<W, "none">, Client>>;
	});

/** Describe an operation-backed command. The CLI runner owns invocation, rendering and exits. */
export function operationVerb<P extends TSchema, V, W extends OperationWorldNeed, Client, Code extends string = never>(
	operation: Operation<P, V, W, Client, Code>,
	...args: W extends "none" ? [options?: NoInfer<OperationCliOptions<P, V, W, Client, Code>>] : [options: NoInfer<OperationCliOptions<P, V, W, Client, Code>>]
): SkVerb<P, V, W, Client, Code> {
	return defineVerb({ operation, ...args[0] } as { operation: Operation<P, V, W, Client, Code> } & OperationCliOptions<P, V, W, Client, Code>);
}

/** Run parsed arguments with one real cancellation/acquisition/cleanup lifetime. */
export async function runOperationCli<P extends TSchema, V, W extends OperationWorldNeed, Client, Code extends string = never>(
	operation: Operation<P, V, W, Client, Code>, params: Static<P>, ctx: SkContext,
	...args: W extends "none" ? [options?: NoInfer<OperationCliOptions<P, V, W, Client, Code>>] : [options: NoInfer<OperationCliOptions<P, V, W, Client, Code>>]
): Promise<ExitCode> {
	const options = args[0] ?? {} as OperationCliOptions<P, V, W, Client, Code>;
	const interrupts = options.interrupts ?? ctx.interrupts, exit = options.exit ?? ctx.exit;
	const result = withOperationInvocation<{ close(): void | Promise<void>; world?: OperationWorld<"per-call" | "session", Client> }, OperationOutcome<V, Code>>({
		...(ctx.signal ? { signal: ctx.signal } : {}), ...(interrupts ? { interrupts } : {}), ...(exit ? { exit } : {}),
		stderr: line => ctx.out.err(line),
		async open(signal) {
			if (!Check(operation.parameters, params)) throw new ToolArgumentValidationError(operation.name,
				toolArgumentIssues(operation.parameters, params));
			if (operation.world === "none") return { close() {} };
			if (!options.acquire) throw new OperationError("configuration", `Operation '${operation.name}' requires host acquisition.`);
			return options.acquire(params, ctx, signal);
		},
		close: resource => resource.close(),
	}, (resource, signal) => operation.run(params, {
		host: ctx.host, config: ctx.config, signal,
		progress(event) { ctx.out.err(event.message); ctx.progress?.(event); },
		...(operation.world === "none" ? {} : { world: "world" in resource ? resource.world : undefined }),
	} as OperationContext<W, Client>));
	return projectOperationCli(operation, ctx, result, options);
}

/** One outcome/error-to-exit boundary. Invocation owners supply a promise, never an execution callback. */
export async function projectOperationCli<V, Code extends string, Context extends Pick<SkContext, "out"> = SkContext>(
	operation: { readonly name: string }, ctx: Context,
	result: Promise<OperationOutcome<V, Code>>,
	options: CliRenderOptions<V, Code, Context> = {},
): Promise<ExitCode> {
	try {
		const outcome = await result;
		if (!outcome || typeof outcome !== "object" || !(outcome.kind === "ok" || outcome.kind === "rejected")) throw new OperationError("configuration", `Operation '${operation.name}' must return an ok or rejected outcome, not a status code.`);
		if (outcome.kind === "rejected") ctx.out.rejected?.(outcome.code, outcome.message);
		if (options.render) await options.render(outcome, ctx);
		else ctx.out.record({ kind: "operation_result", operation: operation.name, outcome });
		if (outcome.kind === "rejected") return EXIT_IN_WORLD;
		return options.failOnFindings && outcome.findings?.length ? EXIT_LINT : EXIT_OK;
	} catch (error) {
		if (!(isToolArgumentValidationError(error) || error instanceof ToolCapabilityUnavailableError || isOperationError(error))) throw error;
		const usage = isToolArgumentValidationError(error) ||
			(isOperationError(error) && error.reason === "configuration");
		const scope: "usage" | "infra" = usage ? "usage" : "infra";
		const issues = isToolArgumentValidationError(error) ? error.issues : undefined;
		const message = issues?.length
			? `${error.message} ${issues.map(issue => `${issue.path || "/"} ${issue.message}`).join("; ")}`
			: error.message;
		const record = {
			kind: "error", scope, command: operation.name, message,
			...(issues === undefined ? {} : { issues }),
			...(isOperationError(error) ? { reason: error.reason } : {}),
			...(error instanceof ToolCapabilityUnavailableError ? { code: error.code, capability: error.capability } : {}),
		};
		// Usage and infrastructure exceptions share exit 1 in the existing ladder.
		// Custom presentation cannot select a different classification or status.
		const status = EXIT_USAGE;
		if (options.renderError) await options.renderError(error, ctx, record);
		else ctx.out.record(record);
		return status;
	}
}
