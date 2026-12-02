/** Live SDK composition for canonical AUTHOR execution. */
import type { SnapshotDb } from "@spellkave/sdk/replay";
import {
	createLiveAuthorTarget as createSessionLiveAuthorTarget,
	type LiveAuthorTargetDeps,
} from "./live-author-target.ts";

export * from "@spellkave/tool-authoring";

/**
 * Supplies session authoring with a snapshot or a callback that can return a fresh
 * snapshot after a connection change.
 */
export interface SessionLiveAuthorTargetDeps extends Omit<LiveAuthorTargetDeps, "db"> {
	db: SnapshotDb | (() => SnapshotDb | undefined) | undefined;
}

/**
 * Builds a live authoring target for reference resolution, inventory lookup, and manifest
 * application. Apply operations reject when no apply driver is supplied.
 */
export function createLiveAuthorTarget(deps: SessionLiveAuthorTargetDeps) {
	return createSessionLiveAuthorTarget(deps);
}

export { createCallerSessionTools } from "./caller-tools";
export {
	type ApplysetPortSession,
	createLiveApplysetPort,
} from "./live-applyset-port.ts";
export type { LiveAuthorTargetDeps } from "./live-author-target.ts";
export { createLiveCanIPort, mapProcedureResult } from "./live-can-i-port";
export { createLiveExplorationPort } from "./live-exploration-port";
export { createLiveGrantsPort } from "./live-grants-port";
export { createLiveScenesPort } from "./live-scenes-port";
export { createLiveScopedSnapshotPort } from "./live-scoped-instance-port";
