import type { VisibleEconomyChannelSpendRow } from "../../binding_rows";
import {
	type RequiredTables,
	registerReaderManifest,
	type SnapshotDb,
} from "../../reader-manifest";
import type { EntityRef } from "../ids";
import { asString, resolveEntityId, rows } from "./_helpers";
import { readRecentChannelSpends } from "./action_economy_events";
import { isDirectlyControlled } from "./self";

export const requiredTables: RequiredTables<
	[
		"economy_channel_spend",
		"event_channel_spend",
		"manifest_authored_entity",
		"manifest_authored_entity_coverage",
		"directly_controlled_actor_spatial_location",
	]
> = [
	"economy_channel_spend",
	"event_channel_spend",
	"manifest_authored_entity",
	"manifest_authored_entity_coverage",
	"directly_controlled_actor_spatial_location",
];
registerReaderManifest({ requiredTables });

const RECENT_EVENT_SCAN_CAP = 2_000;

export interface CompactSelfEconomyLastSpend {
	event_id: string;
	cost_ms: string;
	remaining_ms: string;
}

export interface CompactSelfEconomySpend {
	channel_id: string;
	/** Cumulative fiction-ms spent from this channel in `window_start_ms`
	 * (current-window standing, `economy_channel_spend`). */
	spent_ms: string;
	window_start_ms: string;
	/** The most recent same-window `event_channel_spend` detail admitted
	 * by the caller-scoped view. Absent when the matching header is no
	 * longer visible in `world_event` or falls outside the scan window. */
	last_spend?: CompactSelfEconomyLastSpend;
}

/** The connected actor's current-window spend standing, joined with any
 * visible same-window spend detail. Both views are scoped by the server;
 * the actor filter keeps this self projection focused on the requested body. */
export function readSelfEconomyChannelSpends(
	db: SnapshotDb,
	actorId: EntityRef,
): CompactSelfEconomySpend[] {
	if (!isDirectlyControlled(db, actorId)) return [];
	const entityId = resolveEntityId(db, actorId);
	if (entityId === undefined) return [];
	const state = rows<VisibleEconomyChannelSpendRow>(db, "economy_channel_spend").filter(
		(row) => String(row.actorId) === String(entityId),
	);
	const events = readRecentChannelSpends(db, RECENT_EVENT_SCAN_CAP).filter(
		(row) => row.actor === String(entityId),
	);
	return state
		.map((row) => {
			const channelId = asString(row.channelId);
			const windowStartMs = asString(row.windowStartMs);
			const lastEvent = events.find(
				(event) => event.channel === channelId && event.window === windowStartMs,
			);
			return {
				channel_id: channelId,
				spent_ms: asString(row.spentMs),
				window_start_ms: windowStartMs,
				...(lastEvent === undefined
					? {}
					: {
							last_spend: {
								event_id: lastEvent.event_id,
								cost_ms: lastEvent.cost_ms,
								remaining_ms: lastEvent.remaining_ms,
							},
						}),
			};
		})
		.sort((a, b) => a.channel_id.localeCompare(b.channel_id));
}
