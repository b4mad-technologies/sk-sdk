import {
	readMapLayers, readMetadataAttachmentRows, readPlaceTopology, readSubstrateDefinitions,
	type ReaderManifest,
} from "@spellkave/sdk";
import type { SnapshotDb } from "@spellkave/sdk/snapshot";
import type { WorldOsmInput } from "@spellkave/world-map";

type Row = Record<string, unknown>;
export const MAP_READER_MANIFEST: ReaderManifest = {
	requiredTables: ["place_node", "place_edge", "place_graph_definition", "map_layer",
		"substrate_definition", "world_time", "public_metadata_attachment", "metadata_attachment",
		"place_edge_affordance", "spatial_environment_state", "spatial_niche_attachment", "niche_definition"],
};

// Explicit projection into world-map's plain-row contract; nested DSL values stay intact.
function plain(row: object): Row {
	return Object.fromEntries(Object.entries(row).map(([key, value]) => [
		key.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase(), value,
	]));
}
function rows(db: SnapshotDb, table: string): Row[] {
	const accessor = (db as Record<string, { iter(): Iterable<object> } | undefined>)[table];
	return [...(accessor?.iter() ?? [])].map(plain);
}
function states(input: Row[]): Pick<WorldOsmInput, "edge_states" | "spatial_environment_states"> {
	// world-map applies the shared environment-state precedence to each target stream.
	const edge = (r: Row) => r.target_kind === "place_edge" ||
		(r.place_edge_id !== undefined && String(r.place_edge_id) !== "0");
	return {
		edge_states: input.filter(edge).map((r) => ({ ...r, edge_id: String(r.place_edge_id ?? ""), edge_key: r.place_edge_key })),
		spatial_environment_states: input.filter((r) => !edge(r)),
	};
}
/** Shared with the actor/tactical map tool; no roster or knowledge policy here. */
export function readMapGeometry(db: SnapshotDb) {
	return { ...readPlaceTopology(db), map_layers: readMapLayers(db) };
}
export function readCallerMapRows(db: SnapshotDb): WorldOsmInput {
	return {
		...readMapGeometry(db),
		substrate_definitions: readSubstrateDefinitions(db),
		metadata_attachments: readMetadataAttachmentRows(db).map(plain),
		place_edge_affordances: rows(db, "place_edge_affordance"),
		spatial_niche_attachments: rows(db, "spatial_niche_attachment"),
		niche_definitions: rows(db, "niche_definition"),
		...states(rows(db, "spatial_environment_state")),
	};
}

/** Private names only ever cross HTTP SQL, never a subscription manifest. */
export const PUBLISHER_MAP_TABLES = [
	"raw_place_node", "raw_place_edge", "raw_place_graph_definition", "raw_map_layer",
	"raw_metadata_attachment", "raw_spatial_environment_state", "raw_spatial_niche_attachment",
	"substrate_definition", "place_edge_affordance", "niche_definition", "world_time",
] as const;
export type PublisherMapTable = typeof PUBLISHER_MAP_TABLES[number];
export function publisherMapRows(tables: Record<PublisherMapTable, Row[]>): WorldOsmInput {
	return {
		place_nodes: tables.raw_place_node,
		place_edges: tables.raw_place_edge.map((r) => ({ ...r, edge_id: String(r.edge_id) })),
		place_graphs: tables.raw_place_graph_definition, map_layers: tables.raw_map_layer,
		metadata_attachments: tables.raw_metadata_attachment,
		substrate_definitions: tables.substrate_definition,
		place_edge_affordances: tables.place_edge_affordance,
		spatial_niche_attachments: tables.raw_spatial_niche_attachment,
		niche_definitions: tables.niche_definition,
		...states(tables.raw_spatial_environment_state),
	};
}
export function mapStamp(time: Row | undefined, now: number): { tick: number; timestamp: string } {
	const tick = Number(time?.tick ?? 0);
	if (!Number.isSafeInteger(tick) || tick < 0) throw new Error("Map tick exceeds JSON number range");
	const last = time?.lastTickAt ?? time?.last_tick_at;
	let stamp = now;
	if (typeof last === "string") stamp = Date.parse(last);
	else if (last && typeof last === "object") {
		const r = last as Row;
		stamp = Number(r.microsSinceUnixEpoch ?? r.__timestamp_micros_since_unix_epoch__) / 1000;
	}
	return { tick, timestamp: new Date(stamp).toISOString() };
}
export function callerMapStamp(db: SnapshotDb, now: number) {
	return mapStamp(rows(db, "world_time")[0], now);
}
