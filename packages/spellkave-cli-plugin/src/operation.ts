import type { TSchema } from "typebox";
import {
	OperationError, ToolArgumentValidationError, ToolCapabilityUnavailableError,
	type Operation, type OperationContext, type OperationOutcome,
} from "@spellkave/tool-contracts/operation";
import {
	defineVerb, EXIT_OK, EXIT_USAGE, EXIT_IN_WORLD, EXIT_LINT,
	type SkContext, type SkVerb, type ExitCode,
} from "./index.ts";
import { createNodeOperationHost } from "@spellkave/tool-contracts/operation/node";
import { withOperationInvocation, type OperationInterruptSource } from "./invocation.ts";

/** CLI adapter for file/process operations; connected adapters await host lifecycle support. */
export function operationVerb<P extends TSchema, V, Code extends string = never>(
	operation: Operation<P, V, "none", unknown, Code>,
	options: {
		readonly positionals?: readonly string[];
		/** Findings are advisory unless this adapter explicitly opts into exit 3. */
		readonly failOnFindings?: boolean;
		/** Inject file/process ports and cancellation, without granting world access. */
		readonly context?: (ctx: SkContext) => OperationContext;
		/** Override process SIGINT subscription, for embedded callers and tests. */
		readonly interrupts?: OperationInterruptSource;
		/** Override forced exit 130 on a second interrupt. */
		readonly exit?: (status: 130) => void;
		/** Render through the CLI sink; operations never print. */
		readonly render?: (outcome: OperationOutcome<V, Code>, ctx: SkContext) => void;
	} = {},
): SkVerb<P> {
	return defineVerb({
		name: operation.name, description: operation.description, parameters: operation.parameters,
		...(options.positionals === undefined ? {} : { positionals: options.positionals }),
		async run(params, ctx) {
			return runOperationCli(operation, ctx, async () => {
				const supplied = options.context?.(ctx);
				return withOperationInvocation({
					...(supplied ? { signal: supplied.signal } : {}),
					...(options.interrupts ? { interrupts: options.interrupts } : {}),
					...(options.exit ? { exit: options.exit } : {}),
					stderr: line => ctx.out.err(line),
					open: () => supplied ?? {
						host: createNodeOperationHost(ctx.host.env, ctx.host.cwd), config: ctx.config,
					},
					close() {},
				}, (context, signal) => operation.run(params, {
					...context, signal,
					progress(event) {
						ctx.out.err(event.message);
						supplied?.progress?.(event);
					},
				}));
			}, options);
		},
	});
}

/** Shared rendering and exit mapping for adapters that own their operation lifetime. */
export async function runOperationCli<V, Code extends string, Context extends Pick<SkContext, "out"> = SkContext>(
	operation: { readonly name: string }, ctx: Context,
	run: () => Promise<OperationOutcome<V, Code>>,
	options: {
		readonly failOnFindings?: boolean;
		readonly render?: (outcome: OperationOutcome<V, Code>, ctx: Context) => void | Promise<void>;
		/** Customize typed-error presentation while retaining the shared exit 1 policy. */
		readonly renderError?: (error: OperationError | ToolArgumentValidationError | ToolCapabilityUnavailableError, ctx: Context) => void | Promise<void>;
	} = {},
): Promise<ExitCode> {
	try {
		const outcome = await run();
		if (options.render) await options.render(outcome, ctx);
		else ctx.out.record({ kind: "operation_result", operation: operation.name, outcome });
		if (outcome.kind === "rejected") return EXIT_IN_WORLD;
		return options.failOnFindings && outcome.findings?.length ? EXIT_LINT : EXIT_OK;
	} catch (error) {
		if (!(error instanceof ToolArgumentValidationError || error instanceof ToolCapabilityUnavailableError || error instanceof OperationError)) throw error;
		if (options.renderError) { await options.renderError(error, ctx); return EXIT_USAGE; }
		const usage = error instanceof ToolArgumentValidationError ||
			(error instanceof OperationError && error.reason === "configuration");
		const scope: "usage" | "infra" = usage ? "usage" : "infra";
		const issues = error instanceof ToolArgumentValidationError ? error.issues : undefined;
		const message = issues?.length
			? `${error.message} ${issues.map(issue => `${issue.path || "/"} ${issue.message}`).join("; ")}`
			: error.message;
		ctx.out.record({
			kind: "error", scope, command: operation.name, message,
			...(issues === undefined ? {} : { issues }),
			...(error instanceof OperationError ? { reason: error.reason } : {}),
			...(error instanceof ToolCapabilityUnavailableError ? { code: error.code, capability: error.capability } : {}),
		});
		return EXIT_USAGE;
	}
}
