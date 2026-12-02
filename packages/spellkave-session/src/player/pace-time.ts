/** Time controls use the caller's own connection; publisher ports are refused. */
import {
	connectionIdentity,
	invokeLiveReducer,
	readLiveRows,
	type SpellkaveSession,
} from "@spellkave/sdk";
import { PACE_TIME_PARAMS, SPELLKAVE_PACE_TIME_TOOL } from "@spellkave/tool-contracts/schemas";
import { bindTool, defineTool } from "@spellkave/tool-contracts/runtime";
import type { Static } from "typebox";

/**
 * Supplies the live caller connection used both to inspect time-control authority and to
 * dispatch the time-control reducer.
 */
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
		readLiveRows(conn, "visibleActorIdentity")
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
		readLiveRows(conn, "visibleRoleBinding")
			.filter(
				(b) =>
					bodies.has(b.presenceEntityId) &&
					b.realisedAtTick !== undefined &&
					(b.expiresAtTick === undefined || tick < b.expiresAtTick),
			)
			.map((b) => b.presenceEntityId),
	);
	return readLiveRows(conn, "visibleCapability").some(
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

/**
 * Binds the shared time-control contract to live reducer dispatch and returns the event
 * correlated with the request. Execution rejects publisher connections, callers without a
 * current grant, and calls whose correlated event is missing after acknowledgement.
 */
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
		await invokeLiveReducer(conn, "paceTime", {
			op: args.op,
			ticks: args.ticks,
			seconds: args.seconds === undefined ? undefined : BigInt(args.seconds),
			requestId: nonce,
		});
		const event = readLiveRows(conn, "visibleWorldEvent").find((e) => e.requestId === nonce);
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
export function createPaceTimeTools(port?: PaceTimePort) {
	if (!port || !hasPaceTimeAuthority(port)) return [];
	return paceTimeToolDefinitions.map((definition) =>
		bindTool(definition, { context: port, capabilities: {} }),
	);
}
