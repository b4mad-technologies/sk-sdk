import { join } from "node:path";

import { type AgentRunSink, createRunEmitter } from "@spellkave/agent-observability";
import {
	AGENT_RUN_EVENTS_FILENAME,
	createJsonlFileSink,
} from "@spellkave/agent-observability/node";

import { SESSION_ARTIFACTS_ROOT_ENV } from "./observability.ts";

/**
 * Default driver label used by the player run observer.
 */
export const PI_AGENT_DRIVER = "pi-dev";
/**
 * Default experiment directory name used for player run artifacts.
 */
export const PI_AGENT_EXPERIMENT_ID = "pi-agent";

/**
 * Player body, world and artifact settings plus optional clock, sink and run-label overrides.
 */
export interface PlayerRunObserverOptions {
	actorId: string;
	url: string;
	db: string;
	cwd: string;
	env?: NodeJS.ProcessEnv;
	now?: () => Date;
	sinks?: readonly AgentRunSink[];
	driver?: string;
	experimentId?: string;
	artifactsRoot?: string;
}

/**
 * Player-run identifiers and hooks that record tool calls and close the run once.
 */
export interface PlayerRunObserver {
	readonly runId: string;
	readonly artifactPath: string;
	observeToolCall<T>(toolName: string, operation: () => Promise<T>): Promise<T>;
	end(terminal?: string): Promise<void>;
}

/**
 * Builds a run identifier from an ISO timestamp, replacing colons and periods with hyphens.
 */
export function piAgentRunId(now: Date): string {
	return `run-${now.toISOString().replaceAll(":", "-").replaceAll(".", "-")}`;
}

/**
 * Resolves the player event file beneath the explicit artifact root, environment root or
 * worktree-local campaign-runs fallback.
 */
export function piAgentArtifactPath(options: {
	cwd: string;
	runId: string;
	env?: NodeJS.ProcessEnv;
	experimentId?: string;
	artifactsRoot?: string;
}): string {
	const root =
		options.artifactsRoot ??
		options.env?.[SESSION_ARTIFACTS_ROOT_ENV] ??
		join(options.cwd, ".local", "campaign-runs");
	return join(
		root,
		"experiments",
		options.experimentId ?? PI_AGENT_EXPERIMENT_ID,
		"runs",
		options.runId,
		AGENT_RUN_EVENTS_FILENAME,
	);
}

/**
 * Starts a player run, records tool-call duration and success/failure, and emits one run end
 * on close. Uses a JSONL file sink unless sinks are supplied.
 */
export function createPlayerRunObserver(options: PlayerRunObserverOptions): PlayerRunObserver {
	const now = options.now ?? (() => new Date());
	const startedAt = now();
	const runId = piAgentRunId(startedAt);
	const artifactPath = piAgentArtifactPath({
		cwd: options.cwd,
		runId,
		env: options.env,
		experimentId: options.experimentId,
		artifactsRoot: options.artifactsRoot,
	});
	const sinks = options.sinks ?? [createJsonlFileSink(artifactPath)];
	const emitter = createRunEmitter(
		{
			run_id: runId,
			run_kind: "campaign_playthrough",
			actor_id: options.actorId,
			role: "PLAYER",
			controller_kind: "llm_player",
			driver: options.driver ?? PI_AGENT_DRIVER,
			now,
		},
		sinks,
	);
	let ended = false;

	emitter.emit("run_start", {
		url: options.url,
		db: options.db,
		artifact_path: artifactPath,
	});

	return {
		runId,
		artifactPath,
		async observeToolCall(toolName, operation) {
			const toolStartedAt = now().getTime();
			try {
				const result = await operation();
				emitter.emit("tool_call", {
					tool_name: toolName,
					is_error: false,
					duration_ms: Math.max(0, now().getTime() - toolStartedAt),
				});
				return result;
			} catch (error) {
				emitter.emit("tool_call", {
					tool_name: toolName,
					is_error: true,
					duration_ms: Math.max(0, now().getTime() - toolStartedAt),
					summary: "tool execution failed",
				});
				throw error;
			}
		},
		async end(terminal = "disconnect") {
			if (ended) return;
			ended = true;
			emitter.emit("run_end", {
				terminal,
				duration_ms: Math.max(0, now().getTime() - startedAt.getTime()),
			});
			await emitter.close();
		},
	};
}
