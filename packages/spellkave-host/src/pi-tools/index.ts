/** Node-side Pi delivery of the canonical caller roster. No Pi runtime dependency. */
import type { TSchema } from "typebox";
import { modelToolDescription } from "@spellkave/tool-contracts";
import type { BoundTool } from "@spellkave/tool-contracts/runtime";
import type { OperationContextBase } from "@spellkave/tool-contracts/operation";
import type { SpellkaveToolContext, ToolResult } from "@spellkave/play-tools";
import type { AuthorToolContext } from "@spellkave/author-tools";
import { createCallerSessionOperationTools } from "../authoring/caller-tools.ts";
import type { SessionScratch } from "../authoring/session-scratch.ts";
import type { LiveSession } from "../session.ts";

export { createLocalPiMetricsSink } from "./metrics.ts";
export type { PiToolMeasurement } from "./metrics.ts";
import type { PiToolMeasurement } from "./metrics.ts";

type CallerTool = Omit<BoundTool<TSchema, ToolResult<unknown>>, "execute"> & {
	execute(id: string, args: never): Promise<ToolResult<unknown>>;
};
/** Held canonical caller roster and its owned binding lifetime. */
export interface CallerPiBinding {
	tools(): readonly CallerTool[];
	close(): void;
}

/** Structural subset of Pi's extension API (typebox schemas pass through unchanged). */
export interface PiToolDefinition {
	name: string;
	label: string;
	description: string;
	parameters: TSchema;
	promptSnippet?: string;
	promptGuidelines?: string[];
	executionMode: "sequential";
	execute(id: string, args: unknown, signal?: AbortSignal): Promise<ToolResult<unknown>>;
}
/** Pi registration and exclusive active-tool selection ports. */
export interface CallerPiApi {
	/** Pi emits this even when its schema validation prevents execute from running. */
	on?(event: "tool_result", handler: (event: { toolCallId: string; toolName: string; input: unknown; content: ToolResult<unknown>["content"]; details?: unknown; isError: boolean }) => void): unknown;
	registerTool(tool: PiToolDefinition): void;
	setActiveTools(names: string[]): void;
}
/** Fixed role restriction and optional count-only local measurement sink. */
export interface CallerPiOptions {
	/** Fixed host-selected role, narrowing rather than granting live authority. */
	role: "AUTHOR" | "PLAYER";
	/** Off by default. Receives counts only: no IDs, arguments, results or errors. */
	measure?: (row: PiToolMeasurement) => void;
}

const serialize = (value: unknown) => JSON.stringify(value, (_key, item) =>
	typeof item === "bigint" ? String(item) : item) ?? "";
const size = (value: unknown) => {
	const characters = [...serialize(value)].length;
	return { characters, estimatedTokens: Math.ceil(characters / 4) };
};
function isFailure(result: ToolResult<unknown>): boolean {
	const details = result.details as { ok?: boolean; receipt?: { outcome?: string } } | undefined;
	return details?.ok === false || details?.receipt?.outcome === "rejected";
}

/**
 * Registers one held session's tools, serializes calls, and re-resolves authority on every
 * invocation. Call refresh before each agent turn to reflect role/grant changes in Pi's menu.
 * Owns the caller binding; the host retains ownership of the live session/connection.
 */
export function registerCallerPiTools(pi: CallerPiApi, binding: CallerPiBinding, options: CallerPiOptions) {
	let closed = false;
	let queue = Promise.resolve();
	let sequence = 0;
	const registered = new Set<string>();
	const dispatched = new Set<string>();
	const stopObserving = options.measure ? pi.on?.("tool_result", event => {
		if (dispatched.delete(event.toolCallId) || !registered.has(event.toolName)) return;
		// Pi-level validation/refusal can finish before the canonical execute boundary.
		try {
			const result = { content: event.content, details: event.details };
			options.measure?.({ format: "spellkave-pi-size/v1", call: ++sequence, tool: event.toolName,
				input: size(event.input), result: size(result), failed: event.isError || isFailure(result) });
		} catch { /* Optional observations cannot change the Pi result. */ }
	}) : undefined;
	const roster = () => binding.tools().filter(tool => tool.roles.includes(options.role));
	const invoke = async (name: string, id: string, args: unknown, signal?: AbortSignal) => {
		const call = ++sequence;
		const input = size(args);
		let result: ToolResult<unknown> | undefined;
		let failed = true;
		try {
			if (closed) throw new Error("session_closed: caller binding closed");
			signal?.throwIfAborted();
			const tool = roster().find(candidate => candidate.name === name);
			if (!tool) throw new Error("authority_unavailable: current authority no longer offers this tool");
			result = await tool.execute(id, args as never);
			failed = isFailure(result);
			const details = result.details as { code?: string; message?: string } | undefined;
			if (details?.code === "workspace_locked") throw new Error(details.message);
			return result;
		} catch (error) {
			// Pi understands thrown tool errors; do not turn refusals into successful calls.
			result = { content: [{ type: "text", text: error instanceof Error ? error.message : "Tool failed" }], details: { ok: false } };
			throw error;
		} finally {
			if (options.measure) {
				try {
					options.measure({ format: "spellkave-pi-size/v1", call, tool: name,
						input, result: size(result), failed });
				} catch { /* Optional local metrics must never change a world operation's outcome. */ }
			}
		}
	};
	function refresh() {
		if (closed) { pi.setActiveTools([]); return []; }
		const tools = roster();
		for (const tool of tools) {
			if (registered.has(tool.name)) continue;
			pi.registerTool({
				// Pi has no field for example inputs; the examples reach the model in the description.
				name: tool.name, label: tool.label, description: modelToolDescription(tool),
				parameters: tool.parameters, promptSnippet: tool.promptSnippet,
				promptGuidelines: tool.promptGuidelines ? [...tool.promptGuidelines] : undefined,
				// Caller binding holds acting-body state. Also serialize across tools here,
				// even when a Pi runtime ignores its scheduling hint.
				executionMode: "sequential",
				execute(id, args, signal) {
					if (options.measure && pi.on) dispatched.add(id);
					const pending = queue.then(() => invoke(tool.name, id, args, signal));
					queue = pending.then(() => {}, () => {});
					return pending;
				},
			});
			registered.add(tool.name);
		}
		const names = tools.map(tool => tool.name);
		// Exclusive by design: no built-in shell/filesystem or unrelated extension tools.
		pi.setActiveTools(names);
		return names;
	}
	return {
		refresh,
		close() {
			if (closed) return;
			closed = true;
			if (typeof stopObserving === "function") stopObserving();
			dispatched.clear();
			pi.setActiveTools([]);
			binding.close();
		},
	};
}

/** Binds exactly the supplied live session and invocation; never resolves another profile. */
export function createCallerPiTools(pi: CallerPiApi, options: CallerPiOptions & {
	live: LiveSession;
	playerContext: SpellkaveToolContext;
	invocation: OperationContextBase;
	/** The Pi session's author scratch; kept across transport renewals. */
	scratch?: SessionScratch;
	/** The host's local findings port for the AUTHOR finding tools. */
	onFinding?: AuthorToolContext["onFinding"];
}) {
	return registerCallerPiTools(pi,
		createCallerSessionOperationTools(options.live, options.playerContext, options.invocation, options.scratch,
			options.onFinding), options);
}

export { createLocalPublisherPiTools } from "./local-publisher.ts";

export { verifyPiOwner } from "./owner.ts";
