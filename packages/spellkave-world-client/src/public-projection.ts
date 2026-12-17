import type { PublicFrame, PublicReader } from "./public-readers";

type Row = Record<string, unknown>;
type Entry = { kind: string; key: string; label: string; row: Row };
const families = new Map<string, [string, string]>([
	["actors", ["actor", "actor_id"]],
	["entities", ["entity", "entity_id"]],
	["actor_spatial_locations", ["actor_spatial_location", "entity_id"]],
	["place_graphs", ["place_graph_definition", "place_graph_id"]],
	["place_nodes", ["place_node", "node_id"]],
	["place_edges", ["place_edge", "edge_id"]],
	["object_state", ["object_state", "key"]],
	["world_time", ["world_time", "id"]],
]);

/**
 * Index one public response for observation. Preserve every received row and
 * field, including additional families. Unknown rows without declared keys
 * use frame-local identifiers. No missing positions or clock ticks are inferred.
 */
export function projectPublicFrame({ rows }: PublicFrame, name: string) {
	const entries: Entry[] = [];
	const coverage: Record<string, { table?: string; rows: number }> = Object.create(null);
	const grouped = new Map<string, Entry[]>();
	for (const [kind, records] of Object.entries(rows)) {
		const family = families.get(kind);
		coverage[kind] = { rows: records.length, ...(family ? { table: family[0] } : {}) };
		const items: Entry[] = [];
		grouped.set(kind, items);
		for (const [i, row] of records.entries()) {
			const idField = kind === "ground_items" ? "entity_id" : family?.[1];
			const id = idField ? String(row[idField]) : String(i);
			const key = idField ? kind + "/" + id : JSON.stringify([kind, i]);
			const title = row.display_name ?? row.name;
			const label = typeof title === "string" && title ? title : id;
			const entry = { kind, key, label, row };
			entries.push(entry);
			items.push(entry);
		}
	}
	const of = (kind: string) => grouped.get(kind) ?? [];
	const locations = new Map(rows.actor_spatial_locations.map(r => [r.entity_id, r.place_node_id]));
	const placeFor = (entry: Entry) => entry.kind === "ground_items" ? String(entry.row.place_node_id)
		: entry.row.current_body === "0" ? undefined : locations.get(String(entry.row.current_body));
	const world = { name, entries, actors: of("actors"), groundItems: of("ground_items"), places: of("place_nodes"), edges: of("place_edges"), placeFor, partial: true };
	const places = world.places.map(({ key, row, label }) => ({
		key, label, nodeId: String(row.node_id), graphId: String(row.place_graph_id),
		position: row.pos_present === true && typeof row.pos_x === "number" && typeof row.pos_y === "number"
			&& Number.isFinite(row.pos_x) && Number.isFinite(row.pos_y) ? { x: row.pos_x, y: row.pos_y } : null,
	}));
	const placeKeys = new Map(places.map(p => [p.nodeId, p.key]));
	const actors = world.actors.map(actor => {
		const placeNodeId = placeFor(actor) ?? null;
		return {
			key: actor.key, actorId: String(actor.row.actor_id),
			entityId: actor.row.current_body === "0" ? null : String(actor.row.current_body),
			placeNodeId, placeKey: placeNodeId === null ? null : placeKeys.get(placeNodeId) ?? null,
		};
	});
	const regions = of("place_graphs").map(({ key, label, row }) => ({
		key, label, graphId: String(row.place_graph_id),
	}));
	const links = rows.place_edges.map(edge => ({ from: edge.from_node_id, to: edge.to_node_id }));
	const clock = rows.world_time.map(r => ({ id: r.id, tick: r.tick, lastTickAtMicros: r.last_tick_at_micros }));
	const groundItems = world.groundItems.map(entry => {
		const placeNodeId = String(entry.row.place_node_id);
		return { key: entry.key, entityId: String(entry.row.entity_id), entityDefId: String(entry.row.entity_def_id),
			name: String(entry.row.name), quantity: String(entry.row.quantity), placeNodeId,
			placeKey: placeKeys.get(placeNodeId) ?? null };
	});
	return { world, coverage, places, actors, groundItems, clock, regions, links };
}

/** Describe the advertised scope separately from the rows actually received. */
export function describePublicReader(reader: PublicReader) {
	return [
		reader.graphs.includes("*") ? "All regions" : reader.graphs.join(", ") || "No regions",
		reader.actors ? "Actors and positions" : "No actors",
		...(reader.ground_items?.length ? ["Ground items"] : []),
		reader.states.length ? "Selected public state only" : "No state",
		reader.clock ? "World clock" : "No clock",
	];
}
