/** One detached observation. Keys belong to the caller, fields use API spelling. */
export interface VisibleEntry {
	readonly key: string;
	readonly kind: string;
	readonly row: Readonly<Record<string, unknown>>;
}

const families = new Map<string, readonly [string, string]>([
	["actors", ["instances", "actor_id"]],
	["entities", ["instances", "entity_id"]],
	["ground_items", ["instances", "entity_id"]],
	["place_graphs", ["places", "place_graph_id"]],
	["place_nodes", ["places", "node_id"]],
	["place_edges", ["places", "edge_id"]],
	["actor_spatial_locations", ["locations", "entity_id"]],
	["object_state", ["state", "key"]],
	["world_time", ["time", "id"]],
] as const);

function scalar(value: unknown): string | undefined {
	if (typeof value === "string") return value || undefined;
	if (typeof value === "bigint" || (typeof value === "number" && Number.isSafeInteger(value)))
		return String(value);
	return undefined;
}

/**
 * Annotate exactly one visible frame. No manifest assumptions, fetches, retained
 * state or completeness inference. Duplicate identifiers cannot resolve a link.
 */
export function describeVisibleRows<T extends VisibleEntry>(entries: readonly T[]) {
	const byId = new Map<string, T | null>();
	const keys = new Map<string, T | null>();
	const index = (map: Map<string, T | null>, key: string, entry: T) =>
		map.set(key, map.has(key) ? null : entry);
	const subjects = entries.map((entry) => {
		const { kind, row, key } = entry;
		const family = families.get(kind);
		const id = family && scalar(row[family[1]]);
		index(keys, key, entry);
		if (id) index(byId, kind + "/" + id, entry);
		const label = scalar(row.display_name) ?? scalar(row.name) ??
			(kind === "place_edges" ? scalar(row.edge_key) : undefined) ??
			(kind === "object_state" ? scalar(row.state_id) : undefined) ?? id ?? key;
		return { entry, collection: family?.[0] ?? "records", label };
	});
	const relations: { from: string; to: string; label: string }[] = [];
	function find(kind: string, value: unknown) {
		const id = scalar(value);
		const target = id && byId.get(kind + "/" + id);
		return target && keys.get(target.key) ? target : undefined;
	}
	for (const { key, kind, row } of entries) {
		if (!keys.get(key)) continue;
		function link(label: string, target: T | undefined) {
			if (target) relations.push({ from: key, to: target.key, label });
		}
		switch (kind) {
			case "actors": {
				if (scalar(row.current_body) === "0") break;
				link("body", find("entities", row.current_body));
				const location = find("actor_spatial_locations", row.current_body);
				if (location) link("place", find("place_nodes", location.row.place_node_id));
				break;
			}
			case "ground_items":
				link("place", find("place_nodes", row.place_node_id));
				break;
			case "actor_spatial_locations":
				link("entity", find("entities", row.entity_id));
				link("place", find("place_nodes", row.place_node_id));
				break;
			case "place_edges":
				link("from", find("place_nodes", row.from_node_id));
				link("to", find("place_nodes", row.to_node_id));
				link("graph", find("place_graphs", row.place_graph_id));
				break;
			case "place_nodes":
				link("graph", find("place_graphs", row.place_graph_id));
				break;
			case "object_state":
				if (typeof row.target_kind === "string" && row.target_kind.toLowerCase() === "entity")
					link("target", find("entities", row.target_id));
				break;
		}
	}
	return { subjects, relations };
}
