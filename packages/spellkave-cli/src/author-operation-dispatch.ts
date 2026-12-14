import { createAuthorFacingOperations, type AuthorToolContext, type AuthorToolResult } from "@spellkave/author-tools";
import { createNodeOperationHost, projectOperationCli, withOperationInvocation, type OperationInterruptSource } from "@spellkave/cli-plugin";
import { isOperationError, isToolArgumentValidationError, OperationError, ToolArgumentValidationError, ToolCapabilityUnavailableError, type OperationHost, type OperationContext, type OperationConnection } from "@spellkave/tool-contracts/operation";
import type { RosterOperationOutcome, NodeToolCapabilities } from "@spellkave/tool-contracts/runtime";
import { UsageError } from "./args.ts";
import type { RecordIo } from "./output.ts";

/** Real invocation ports; optional overrides support embedded callers and offline tests. */
export interface AuthorInvocationPorts {
	readonly host?: OperationHost;
	readonly signal?: AbortSignal;
	readonly interrupts?: OperationInterruptSource;
	readonly exit?: (status: 130) => void;
}
export interface AuthorOperationResource {
	readonly author: AuthorToolContext;
	readonly capabilities?: NodeToolCapabilities;
	readonly connection?: OperationConnection;
	close(): void | Promise<void>;
}
type Result = AuthorToolResult<unknown>;

/** The usage projector retains the original result as the typed error's cause. */
export function authorUsageResult(error: unknown): Result | undefined {
	if (!isOperationError(error) || error.reason !== "configuration") return undefined;
	const cause = error.cause;
	if (typeof cause !== "object" || cause === null || !("content" in cause) || !("details" in cause) || !Array.isArray(cause.content)) return undefined;
	return cause as Result;
}

/** One native AUTHOR invocation, with cleanup awaited and one shared CLI exit boundary. */
export async function runAuthorOperation<Resource extends AuthorOperationResource>(options: {
	readonly name: string;
	readonly failOnFindings?: boolean;
	readonly params: unknown;
	readonly io: RecordIo;
	readonly config: OperationContext["config"];
	readonly ports?: AuthorInvocationPorts;
	readonly open: (signal: AbortSignal) => Resource | Promise<Resource>;
	readonly onResult?: (result: Result, rejected: boolean, resource: Resource) => void;
	readonly onFailure?: (error: unknown, resource: Resource) => void;
	readonly render: (result: Result, rejected: boolean, resource: Resource) => void | Promise<void>;
	readonly renderError: (error: OperationError | ToolArgumentValidationError | ToolCapabilityUnavailableError, resource: Resource | undefined, executionFailure: boolean) => void | Promise<void>;
}) {
	const host = options.ports?.host ?? createNodeOperationHost(process.env, process.cwd());
	let resource: Resource | undefined, signal: AbortSignal | undefined, executionFailure = false;
	let workspaceLocked = false;
	const status = await projectOperationCli({ name: options.name }, { out: options.io }, (async () => {
		try {
			return await withOperationInvocation({
				...options.ports, stderr: line => options.io.err(line),
				open: async invocationSignal => { signal = invocationSignal; resource = await options.open(invocationSignal); return resource; },
				close: resource => resource.close(),
			}, async (resource, signal) => {
				const base = { host, config: options.config, signal, progress: (event: { message: string }) => options.io.err(event.message) };
				const invoke = <W extends "none" | "per-call">(world: W, ctx: OperationContext<W, AuthorToolContext>) => {
					const operation = createAuthorFacingOperations<W, AuthorToolContext>({ world, context: () => resource.author, capabilities: () => resource.capabilities ?? {}, toolCallId: () => "sk" });
					const selected = operation.find(operation => operation.name === options.name);
					if (!selected) throw new OperationError("configuration", "AUTHOR operation not registered.");
					return selected.run(options.params, ctx);
				};
				let outcome: RosterOperationOutcome<Result>;
				try {
					outcome = resource.connection
						? await invoke("per-call", { ...base, world: { kind: "per-call", connection: resource.connection, client: resource.author } })
						: await invoke("none", base);
					if (signal.aborted) throw new OperationError("aborted", "Operation cancelled.");
				} catch (error) {
					executionFailure = true;
					const result = authorUsageResult(error);
					if (result) options.onResult?.(result, true, resource);
					else options.onFailure?.(error, resource);
					throw error;
				}
				workspaceLocked = outcome.kind === "rejected" && (outcome.result.details as { code?: string } | undefined)?.code === "workspace_locked";
				options.onResult?.(outcome.kind === "ok" ? outcome.value : outcome.result, outcome.kind === "rejected", resource);
				return outcome;
			});
		} catch (error) {
			if (signal?.aborted || options.ports?.signal?.aborted) throw new OperationError("aborted", "Operation cancelled.", { cause: error });
			if (isOperationError(error) || isToolArgumentValidationError(error) || error instanceof ToolCapabilityUnavailableError) throw error;
			throw new OperationError(error instanceof UsageError ? "configuration" : "connection", error instanceof Error ? error.message : String(error), { cause: error });
		}
	})(), {
		failOnFindings: options.failOnFindings,
		render(outcome) {
			const roster = outcome as RosterOperationOutcome<Result>;
			return options.render(roster.kind === "ok" ? roster.value : roster.result, roster.kind === "rejected", resource!);
		},
		renderError: error => options.renderError(error, resource, executionFailure),
	});
	// Lock contention is a failed write (exit 1), retaining the shared refusal envelope.
	return workspaceLocked && status === 2 ? 1 : status;
}
