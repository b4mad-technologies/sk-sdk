import type { DbConnection } from "@spellkave/bindings";
import type { SnapshotDb, SpellkaveSession } from "../connection";
import { snapshotFromDb } from "../connection";

/**
 * Supply a connected session or connection to use its reducer ports, or a snapshot to use
 * the same query methods with injected reducers.
 */
export type ActorClientSource = SpellkaveSession | DbConnection | SnapshotDb;
/**
 * Reducer dispatch override receiving the actor, current node, destination node, and edge
 * selected by the movement client.
 */
export type RMoveFn = DbConnection["reducers"]["rMove"];
/**
 * Reducer dispatch override for a typed actor, action, target, and decoded manipulation
 * payload.
 */
export type RManipulateFn = DbConnection["reducers"]["rManipulate"];
/**
 * Reducer dispatch override receiving a session ID and its requested terminal outcome.
 */
export type RSessionCloseFn = DbConnection["reducers"]["rSessionClose"];
/**
 * Reducer dispatch override applying a move template to a specific numeric session.
 */
export type RSessionMoveFn = DbConnection["reducers"]["rSessionMove"];
/**
 * Reducer dispatch override for opening an authored session definition with its selected
 * participants.
 */
export type RSessionOpenFn = DbConnection["reducers"]["rSessionOpen"];
/**
 * Reducer dispatch override that takes the actor, query kind, and visibility class for a
 * sensing request.
 */
export type RSenseFn = DbConnection["reducers"]["rSense"];
/**
 * Reducer port for submitting a trace’s payload, location, author, visibility, and
 * optional expiry.
 */
export type RInscribeTraceFn = DbConnection["reducers"]["rInscribeTrace"];
/**
 * Reducer dispatch override for an actor’s response to a pending window, including a draw
 * index when applicable.
 */
export type RReactFn = DbConnection["reducers"]["rReact"];
/**
 * Reducer dispatch override submitting the actor and target of a claimed control
 * relationship to release.
 */
export type RReleaseClaimFn = DbConnection["reducers"]["rReleaseClaim"];
/**
 * Reducer dispatch override submitting a wake-up request for a numeric actor body.
 */
export type RActorWakeUpFn = DbConnection["reducers"]["rActorWakeUp"];
/**
 * Reducer dispatch override that advances one identified session, with any captured
 * control context.
 */
export type RAdvanceTurnFn = DbConnection["reducers"]["rAdvanceTurn"];

/**
 * Reducer ports a client can obtain from its connection. Missing ports can be provided by
 * actor client overrides.
 */
export interface ActorClientReducers {
	rMove?: RMoveFn;
	rManipulate?: RManipulateFn;
	rSessionClose?: RSessionCloseFn;
	rSessionMove?: RSessionMoveFn;
	rSessionOpen?: RSessionOpenFn;
	rSense?: RSenseFn;
	rInscribeTrace?: RInscribeTraceFn;
	rReact?: RReactFn;
	rReleaseClaim?: RReleaseClaimFn;
	rActorWakeUp?: RActorWakeUpFn;
	rAdvanceTurn?: RAdvanceTurnFn;
}

export function toConnDb(source: ActorClientSource): {
	db: SnapshotDb;
	reducers?: ActorClientReducers;
} {
	const conn = ("conn" in source ? source.conn : source) as Record<string, unknown>;
	if (typeof conn !== "object" || conn === null)
		throw new Error("actor client source is not an object");
	if ("db" in conn && conn.db && typeof conn.db === "object") {
		return {
			db: conn.db as SnapshotDb,
			reducers: (conn as { reducers?: ActorClientReducers }).reducers,
		};
	}
	return { db: conn as SnapshotDb, reducers: undefined };
}

export function actorReaders(db: SnapshotDb) {
	const s = snapshotFromDb(db);
	return {
		actors: { locations: () => Array.from(s.actors.locations()) },
		movement: {
			edges: () => Array.from(s.movement.edges()),
			nodes: () => Array.from(s.movement.nodes()),
		},
	};
}
