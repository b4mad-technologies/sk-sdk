/** Live SDK composition for canonical AUTHOR execution. */
import type { SnapshotDb } from "@spellkave/world-client/snapshot";
import {
	createLiveAuthorTarget as createSessionLiveAuthorTarget,
	type LiveAuthorTargetDeps,
} from "./live-author-target.ts";

export * from "@spellkave/author-tools";

/**
 * Live author-target dependencies whose snapshot can be supplied directly, resolved lazily or
 * currently unavailable.
 */
export interface SessionLiveAuthorTargetDeps extends Omit<LiveAuthorTargetDeps, "db"> {
	db: SnapshotDb | (() => SnapshotDb | undefined) | undefined;
}

/**
 * Creates a live author target from session-owned snapshot and execution ports.
 */
export function createLiveAuthorTarget(deps: SessionLiveAuthorTargetDeps) {
	return createSessionLiveAuthorTarget(deps);
}

export { createCallerSessionOperationTools, createPublicReaderPort } from "./caller-tools";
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
export { createSessionScratch, type SessionScratch } from "./session-scratch";
