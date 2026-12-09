import type { DbConnection } from "@spellkave/bindings";
import { registerReaderManifest, type SnapshotDb } from "../../reader-manifest";
import type { DriverToken } from "../driver_control";
import { rows } from "./_helpers";

export const requiredTables = [
	"actor_driver_control",
	"actor_control_transition",
	"control_continuation",
	"control_continuation_refusal",
	"event_steering",
] as const;
registerReaderManifest({ requiredTables });
type RowOf<T> = T extends { iter(): Iterable<infer R> } ? R : never;
export type DriverControlRow = RowOf<DbConnection["db"]["actorDriverControl"]>;
/**
 * Returns visible driver-control rows, optionally restricted to a body. Accepts the body as a
 * decimal identifier or an entity-prefixed reference.
 */
export function readDriverControl(db: SnapshotDb, body?: string | bigint): DriverControlRow[] {
	return rows<DriverControlRow>(
		db,
		"actorDriverControl",
		"actor_driver_control",
	).filter(
		(row) =>
			body === undefined || String(row.bodyEntityId) === String(body).replace(/^entity:/, ""),
	);
}
/** Call with the perception snapshot, then carry the returned immutable value with the decision. */
export function captureDriverToken(db: SnapshotDb, body: string | bigint): DriverToken | undefined {
	const row = readDriverControl(db, body)[0];
	if (row === undefined || row.tombstone) return undefined;
	return Object.freeze({
		worldInstanceId: row.worldInstanceId,
		actorId: row.actorId,
		bodyEntityId: row.bodyEntityId,
		generation: row.generation,
	});
}
/**
 * Returns steering events from the supplied snapshot’s camelCase or snake_case accessor,
 * without adding sorting or filtering.
 */
export function readSteeringEvents(db: SnapshotDb) {
	return rows<RowOf<DbConnection["db"]["eventSteering"]>>(
		db,
		"eventSteering",
		"event_steering",
	);
}
/**
 * Returns visible actor control transitions in snapshot iteration order.
 */
export function readControlTransitions(db: SnapshotDb) {
	return rows<RowOf<DbConnection["db"]["actorControlTransition"]>>(
		db,
		"actorControlTransition",
		"actor_control_transition",
	);
}
/**
 * Returns visible control-continuation rows in snapshot iteration order.
 */
export function readControlContinuations(db: SnapshotDb) {
	return rows<RowOf<DbConnection["db"]["controlContinuation"]>>(
		db,
		"controlContinuation",
		"control_continuation",
	);
}
/**
 * Returns visible continuation refusals in snapshot iteration order.
 */
export function readControlContinuationRefusals(db: SnapshotDb) {
	return rows<RowOf<DbConnection["db"]["controlContinuationRefusal"]>>(
		db,
		"controlContinuationRefusal",
		"control_continuation_refusal",
	);
}
