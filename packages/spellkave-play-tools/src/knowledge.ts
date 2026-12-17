import type { EntityRef } from "@spellkave/world-client";
import {
	readEntity,
	readObserverKnowledge,
	resolveEntityId,
	type SnapshotDb,
} from "@spellkave/world-client/readers";

/** Memory is authorized by observer_knowledge, never by the public entity catalog.
 * The server stores neither the learned place nor a current placement in that view. */
export interface PlayerKnownEntity {
	entity_id: string;
	name: string | null;
	learned_at_tick: number;
}

/** Body-scoped retained memory, or explicit unavailability of its authorized view. */
export type PlayerKnowledge =
	{ status: "available"; source: "observer_knowledge"; entities: PlayerKnownEntity[] }
	| { status: "unavailable"; source: "observer_knowledge"; entities: null };

/** Only this body's memory, even when the caller can read several bodies. */
export function playerKnowledge(db: SnapshotDb, actorId: EntityRef): PlayerKnowledge {
	try {
		if (!db.observer_knowledge) throw new Error("Knowledge view missing");
		const observer = resolveEntityId(db, actorId);
		if (observer === undefined) throw new Error("Observer unresolved");
		const entries = readObserverKnowledge(db, String(observer));
		return {
			status: "available",
			source: "observer_knowledge",
			entities: entries.map((entry) => ({
				entity_id: entry.known_entity_id,
				name: readEntity(db, entry.known_entity_id as EntityRef)?.name || null,
				learned_at_tick: entry.learned_at_tick,
			})),
		};
	} catch {
		return { status: "unavailable", source: "observer_knowledge", entities: null };
	}
}

/** A delta from an admitted sense, not a reconstruction of current occupancy.
 * Repeated sensing may teach nothing new while remembered entities still exist. */
export function senseKnowledge(before: PlayerKnowledge, after: PlayerKnowledge, place: string | null) {
	if (before.status !== "available" || after.status !== "available") {
		return {
			status: "unavailable" as const,
			source: "observer_knowledge" as const,
			place_node_id: place,
			learned: null,
		};
	}
	const prior = new Set(before.entities.map((entry) => entry.entity_id));
	const learned = after.entities.filter((entry) => !prior.has(entry.entity_id));
	return {
		status: learned.length > 0 ? "learned" as const : "nothing_new" as const,
		source: "observer_knowledge" as const,
		place_node_id: place,
		learned,
	};
}
