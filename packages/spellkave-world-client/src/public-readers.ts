/** Public access identifiers are selectors, never credentials. */
export interface PublicReader {
	id: string;
	name: string;
	/** Exact graph IDs, ["*"] for the whole world, [] for clock only. */
	graphs: string[];
	actors: boolean;
	states: string[];
	clock: boolean;
	/** Definition IDs allowed as direct ground records, or ["*"]. Omitted means none. */
	ground_items?: string[];
}

/** Complete operator policy entry, submitted through the ops readers operation. */
export interface PublicReaderPolicy extends Omit<PublicReader, "name"> {
	bundle: string;
	role: string;
}

/** A direct ground placement disclosed by an opted-in reader. */
export interface PublicGroundItem extends Record<string, unknown> {
	entity_id: string;
	name: string;
	entity_def_id: string;
	place_node_id: string;
	quantity: string;
}

const keys = {
	actors: ["actor_id", "name", "current_body"],
	entities: ["entity_id", "name"],
	actor_spatial_locations: ["entity_id", "place_node_id"],
	place_graphs: ["place_graph_id", "display_name"],
	place_nodes: ["node_id", "place_graph_id", "display_name"],
	place_edges: ["edge_id", "from_node_id", "to_node_id"],
	object_state: ["key", "target_id", "target_kind", "state_id"],
	world_time: ["id", "tick", "last_tick_at_micros"],
} as const;

/** A full replacement of the selected public projection at one transaction. */
export interface PublicFrame {
	version: 1;
	reader: string;
	rows: Record<string, Record<string, unknown>[]> & { [K in keyof typeof keys]: Array<Record<(typeof keys)[K][number], string> & Record<string, unknown>> }
		& { ground_items?: PublicGroundItem[] };
}

function object(value: unknown): value is Record<string, unknown> {
	return !!value && typeof value === "object" && !Array.isArray(value);
}

const idPattern = /^[a-zA-Z0-9_-]{1,64}$/;
function strings(value: unknown): value is string[] {
	return Array.isArray(value) && value.every(item => typeof item === "string");
}
function reader(value: unknown): value is PublicReader {
	return object(value) && typeof value.id === "string" && idPattern.test(value.id)
		&& typeof value.name === "string" && typeof value.clock === "boolean"
		&& (value.ground_items === undefined || strings(value.ground_items))
		&& typeof value.actors === "boolean" && strings(value.graphs) && strings(value.states);
}

function validRows(value: unknown): value is PublicFrame["rows"] {
	return object(value) && Object.values(value).every(rows => Array.isArray(rows) && rows.every(object))
		&& (value.ground_items === undefined || (Array.isArray(value.ground_items) && value.ground_items.every(row => object(row)
			&& ["entity_id", "name", "entity_def_id", "place_node_id", "quantity"].every(field => typeof row[field] === "string")
			&& /^(0|[1-9][0-9]*)$/.test(String(row.entity_id))
			&& /^(0|[1-9][0-9]*)$/.test(String(row.quantity)))))
		&& Object.entries(keys).every(([kind, fields]) => {
			const rows = value[kind];
			return Array.isArray(rows) && rows.every(row => object(row)
				&& fields.every(field => typeof row[field] === "string"));
		});
}

/**
 * Read a world module's public HTTP projection. No session, game connection,
 * credentials, redirects or fallback. Pass the operator-selected origin and
 * database name. Plain HTTP is limited to loopback development.
 */
export function publicReaders(target: { url: string; db: string }, request: typeof fetch = globalThis.fetch) {
	const url = new URL(target.url);
	if (url.origin !== target.url || !(url.protocol === "https:" ||
		(url.protocol === "http:" && url.hostname === "127.0.0.1")) || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(target.db))
		throw new Error("Invalid public world target");
	const endpoint = url.origin + "/v1/database/" + target.db + "/route/public-readers";
	async function get(query: string, signal?: AbortSignal) {
		const response = await request(endpoint + query, {
			method: "GET", credentials: "omit", redirect: "error", cache: "no-store",
			referrerPolicy: "no-referrer", signal,
		});
		if (!response.ok) throw new Error("Public reader unavailable (" + response.status + ")");
		const result: unknown = await response.json();
		if (!object(result) || result.version !== 1) throw new Error("Invalid public reader response");
		return result;
	}
	return {
		async discover(signal?: AbortSignal): Promise<PublicReader[]> {
			const { readers } = await get("", signal);
			if (!Array.isArray(readers) || !readers.every(reader)
				|| new Set(readers.map(r => r.id)).size !== readers.length)
				throw new Error("Invalid public reader list");
			return readers;
		},
		async read(id: string, signal?: AbortSignal): Promise<PublicFrame> {
			if (!idPattern.test(id)) throw new Error("Invalid public reader ID");
			const { reader, rows } = await get("?reader=" + id, signal);
			if (reader !== id || !validRows(rows)) throw new Error("Invalid public frame");
			return { version: 1, reader, rows };
		},
	};
}
