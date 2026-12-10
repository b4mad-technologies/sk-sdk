/** Time controls use the caller's own connection; publisher ports are refused. */
import { bindRosterOperations } from "@spellkave/tool-contracts/runtime";
import {
	connectionIdentity,
	invokeLiveReducer,
	readLiveRows,
	type SpellkaveSession,
} from "@spellkave/world-client";
import { PACE_TIME_PARAMS, SPELLKAVE_PACE_TIME_TOOL } from "@spellkave/tool-contracts/schemas";
import { OperationError, ToolCapabilityUnavailableError, type OperationContext } from "@spellkave/tool-contracts/operation";
import { defineTool, operationFromTool, projectRosterResult } from "@spellkave/tool-contracts/runtime";
import type { Static } from "typebox";
import { refusalResult } from "./refusal-result";

export interface PaceTimePort {
	connection: SpellkaveSession["conn"];
}

/** Registry exposure is capability-based, independent of preset role names. */
export function hasPaceTimeAuthority(port: PaceTimePort): boolean {
	const conn = port.connection;
	const identity = connectionIdentity(conn);
	const config = readLiveRows(conn, "config")[0];
	if (!identity || !config || identity.toHexString() === config.operatorIdentity.toHexString())
		return false;
	const owned = new Set(
		readLiveRows(conn, "actorIdentity")
			.filter((i) => i.identity.toHexString() === identity.toHexString())
			.map((i) => i.actorId),
	);
	const bodies = new Set(
		readLiveRows(conn, "actor")
			.filter((a) => owned.has(a.actorId))
			.map((a) => a.currentBody),
	);
	const tick = readLiveRows(conn, "worldTime")[0]?.tick ?? 0n;
	const presences = new Set(
		readLiveRows(conn, "roleBinding")
			.filter(
				(b) =>
					bodies.has(b.presenceEntityId) &&
					b.realisedAtTick !== undefined &&
					(b.expiresAtTick === undefined || tick < b.expiresAtTick),
			)
			.map((b) => b.presenceEntityId),
	);
	return readLiveRows(conn, "capability").some(
		(c) =>
			presences.has(c.entityId) &&
			c.capabilityId === "frontier.pace_time" &&
			c.grantedAtTick <= tick &&
			(c.expiresAtTick === undefined || tick < c.expiresAtTick),
	);
}

function requestId(): string {
	const bytes = crypto.getRandomValues(new Uint8Array(16));
	return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export const paceTimeToolDefinition = defineTool({
	contract: SPELLKAVE_PACE_TIME_TOOL,
	schema: PACE_TIME_PARAMS,
	run: async (port: PaceTimePort, args: Static<typeof PACE_TIME_PARAMS>) => {
		const conn = port.connection;
		const config = readLiveRows(conn, "config")[0];
		const identity = connectionIdentity(conn);
		if (!identity || !config)
			throw new Error("pace_time: identity or config unavailable");
		if (identity.toHexString() === config.operatorIdentity.toHexString()) {
			throw new Error("pace_time: publisher connection cannot pace through the time tool");
		}
		if (!hasPaceTimeAuthority(port)) throw new Error("pace_time: frontier.pace_time unavailable");
		const nonce = requestId();
		try {
			await invokeLiveReducer(conn, "paceTime", {
				op: args.op,
				ticks: args.ticks,
				seconds: args.seconds === undefined ? undefined : BigInt(args.seconds),
				requestId: nonce,
			});
		} catch (error) {
			const details = refusalResult(error);
			if (details === undefined) throw error;
			return { content: [{ type: "text" as const, text: JSON.stringify(details) }], details };
		}
		const event = readLiveRows(conn, "worldEvent").find((e) => e.requestId === nonce);
		if (!event)
			throw new Error("pace_time: correlated event not observed after reducer acknowledgement");
		const details = {
			event_id: event.id.toString(),
			tick: event.tick.toString(),
			paused: readLiveRows(conn, "worldTickTimer").length === 0,
			tick_interval_secs: readLiveRows(conn, "config")[0]?.tickIntervalSecs.toString(),
		};
		return { content: [{ type: "text" as const, text: JSON.stringify(details) }], details };
	},
});

/** Caller-connection execution registry, separate from snapshot-context gameplay tools. */
export const paceTimeToolDefinitions = [paceTimeToolDefinition] as const;


/** A publisher-only host or a connection without a current grant exposes none. */
export function createPaceTimeTools(invocation: OperationContext<"session", PaceTimePort | undefined>) {
	const port = invocation.world.client;
	if (!port) return [];
	const granted = { ...invocation, world: { ...invocation.world, client: port } };
	return bindRosterOperations(granted, toolCallId => createPaceTimeOperations(port, { toolCallId }), (_name, error) => {
		// Agent delivery keeps the existing revoked-grant diagnostic.
		if (error instanceof ToolCapabilityUnavailableError && error.capability === "paceTime") throw new Error("pace_time: frontier.pace_time unavailable");
		return undefined;
	});
}

/**
 * Authority-selected pacing operation over a held caller connection, outside all
 * static role menus. The unchanged body rechecks the live grant on every run.
 */
export function createPaceTimeOperations(port: PaceTimePort | undefined, options: {
	readonly toolCallId: (ctx: OperationContext<"session", PaceTimePort>) => string;
}) {
	if (!port || !hasPaceTimeAuthority(port)) return [];
	return paceTimeToolDefinitions.map(definition => operationFromTool(definition, {
		world: "session",
		ports(ctx) {
			if (ctx.world.client !== port) throw new OperationError("configuration", "Operation requires its held pacing connection.");
			if (!hasPaceTimeAuthority(port)) throw new ToolCapabilityUnavailableError(definition.name, "paceTime");
			return { context: port, capabilities: {} };
		},
		toolCallId: options.toolCallId,
		outcome: result => projectRosterResult(result),
	}));
}
