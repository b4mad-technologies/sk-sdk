import { readMapLayers, readPlaceTopology, type SnapshotDb } from "@spellkave/world-client/readers";

/** Shared actorless geometry projection. Roster and tactical composition stay in the actor tool. */
export function readMapGeometry(db: SnapshotDb) {
	return { ...readPlaceTopology(db), map_layers: readMapLayers(db) };
}
