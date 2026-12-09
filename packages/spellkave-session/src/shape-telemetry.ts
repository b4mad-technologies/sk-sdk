// Session owns the OTLP sink; the SDK only supplies mismatch fields.
import {
	AGENT_RUN_EVENTS_VERSION,
	type AgentRunEvent,
	createOtlpHttpSink,
} from "@spellkave/agent-observability";
import {
	logSinkResourceAttributesFromEnv,
	parseOtelPairs,
	serviceVersionFromEnv,
} from "@spellkave/agent-observability/resource";
import type { ShapeMismatchFields, ShapeMismatchEmitter } from "@spellkave/world-client";
const CONTRACT_SHAPE_MISMATCH = "contract_shape_mismatch";

/** The `agent-run-events/v1` form of the mismatches (a service row, no actor decision). */
export function shapeMismatchEvents(
	fields: readonly ShapeMismatchFields[],
	envelope: {
		readonly runId: string;
		readonly actorId: string;
		readonly driver: string;
		readonly now: Date;
	},
): AgentRunEvent[] {
	return fields.map((data) => ({
		v: AGENT_RUN_EVENTS_VERSION,
		run_id: envelope.runId,
		run_kind: "contract_check",
		actor_id: envelope.actorId,
		role: "SERVICE",
		controller_kind: "service",
		driver: envelope.driver,
		seed: "",
		ts: envelope.now.toISOString(),
		type: CONTRACT_SHAPE_MISMATCH,
		data: { ...data },
	}));
}

type Env = Record<string, string | undefined>;

function processEnv(): Env | undefined {
	return (globalThis as { process?: { env?: Env } }).process?.env;
}

/**
 * Ships the events to the world-actor OTLP logs endpoint when the host has
 * one configured; resolves `false` (and sends nothing) otherwise. Never
 * throws: a lost telemetry copy must not change whether the client connects.
 */
export async function exportShapeMismatches(
	events: readonly AgentRunEvent[],
	env: Env | undefined = processEnv(),
	fetchFn?: typeof fetch,
): Promise<boolean> {
	const endpoint = env?.SPELLKAVE_AGENT_OBS_OTLP_ENDPOINT?.trim();
	if (!endpoint || events.length === 0) return false;
	try {
		const serviceVersion = serviceVersionFromEnv(env as NodeJS.ProcessEnv);
		const sink = createOtlpHttpSink({
			endpoint,
			headers: parseOtelPairs(
				env?.OTEL_EXPORTER_OTLP_LOGS_HEADERS ?? env?.OTEL_EXPORTER_OTLP_HEADERS,
			),
			resourceAttributes: logSinkResourceAttributesFromEnv(env as NodeJS.ProcessEnv),
			...(serviceVersion === undefined ? {} : { serviceVersion }),
			...(fetchFn === undefined ? {} : { fetchFn }),
		});
		for (const event of events) sink.write(event);
		await sink.close?.();
		return true;
	} catch {
		return false;
	}
}

/** The driver name for the OTLP envelope: the host's own service name when set. */
export function shapeTelemetryDriver(env: Env | undefined = processEnv()): string {
	return env?.OTEL_SERVICE_NAME?.trim() || env?.SPELLKAVE_SERVICE_NAME?.trim() || "spellkave-world-client";
}

/** Default session adapter, also available to hosts that open the SDK directly. */
export const emitShapeMismatchTelemetry: ShapeMismatchEmitter = async (fields, actorId) => {
	await exportShapeMismatches(shapeMismatchEvents(fields, {
		runId: `contract-check-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
		actorId,
		driver: shapeTelemetryDriver(),
		now: new Date(),
	}));
};
