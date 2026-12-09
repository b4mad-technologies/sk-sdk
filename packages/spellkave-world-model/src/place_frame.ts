// Oriented map frames of place graphs (world epoch 3, sk-server #262).
//
// A port of the world module's `places/model/map_frame.rs`,
// `places/rules/projection.rs` and `places/model/direction.rs`, so a client
// places nodes and labels exits the way the server labels a departure:
//
// - Sheet positions: +x east, +y south (larger `pos_y` is further south on an
//   unrotated graph). A node is measured from its graph's portal node, else its
//   declared anchor node, else local (0, 0).
// - Each graph rotates its local offsets clockwise by `bearing` and scales them
//   by `metres_per_unit`, then adds `origin_east_m` / `origin_north_m` in the
//   containing frame. Rotations accumulate up the chain.
// - A graph with `placement_node_id` attaches at that node. Otherwise a nested
//   graph aligns its portal with the parent: of the directed edges joining one
//   of its nodes and a parent node, the one with the smallest `edge_key` wins.
//   Without such an edge it sits at the parent's anchor (or origin).
// - A root graph sits on its substrate map; `origin_cell_res10` is its datum.
//
// Rows are plain snake_case objects so hosts can pass view rows or manifest
// rows alike. A graph, placement node or declared anchor the caller cannot see
// makes a position unresolved (`null`). A hidden portal edge cannot be told
// apart from a missing one: the smallest visible edge key is used then.

/** Visible graph placement, scale, rotation, datum and authored anchor sides. */
export interface FrameGraph {
	place_graph_id: string;
	parent_graph_id: string;
	anchor_node_id: string;
	substrate_id: string;
	bearing: number;
	metres_per_unit: number;
	/** Decimal string of the root datum cell; "0" or "" when none. */
	origin_cell_res10: string;
	origin_east_m: number;
	origin_north_m: number;
	placement_node_id: string;
	anchor_side_bearings: readonly { side: string; bearing_deg: number }[];
}

/** Visible node with its graph-local sheet coordinates and presence flag. */
export interface FrameNode {
	node_id: string;
	place_graph_id: string;
	pos_x: number;
	pos_y: number;
	pos_present: boolean;
}

/** Visible directed edge used to resolve graph portals and authored sides. */
export interface FrameEdge {
	edge_key: string;
	from_node_id: string;
	to_node_id: string;
	from_anchor_side?: string;
}

/** Metre displacement along the containing map frame’s east and north axes. */
export interface WorldOffset {
	east_m: number;
	north_m: number;
}

/** A node's place on its root substrate map. */
export interface MapPosition {
	/** The root graph whose substrate map holds the node. */
	root_graph_id: string;
	substrate_id: string;
	/** Datum cell of the root graph (decimal string; "0" when none). */
	origin_cell: string;
	offset: WorldOffset;
	/** Accumulated clockwise rotation of the node's graph chain. */
	bearing_deg: number;
}

/** Clockwise rotation, as the server's `rotate_offset`. */
export function rotateOffset(offset: WorldOffset, bearingDeg: number): WorldOffset {
	const rad = (bearingDeg * Math.PI) / 180;
	const sin = Math.sin(rad);
	const cos = Math.cos(rad);
	return {
		east_m: offset.east_m * cos + offset.north_m * sin,
		north_m: -offset.east_m * sin + offset.north_m * cos,
	};
}

function add(a: WorldOffset, b: WorldOffset): WorldOffset {
	return { east_m: a.east_m + b.east_m, north_m: a.north_m + b.north_m };
}

/** Sheet point relative to a sheet anchor, rotated and scaled (y flipped to north). */
export function projectSheetPosition(
	bearingDeg: number,
	scale: number,
	point: readonly [number, number],
	anchor: readonly [number, number],
): WorldOffset {
	return rotateOffset(
		{ east_m: (point[0] - anchor[0]) * scale, north_m: (anchor[1] - point[1]) * scale },
		bearingDeg,
	);
}

/** Resolver for visible node positions, nested graph portals and side bearings. */
export interface PlaceFrames {
	/** The node's map position, or `null` when its frame cannot be resolved. */
	mapPosition(nodeId: string): MapPosition | null;
	/** The child and parent nodes of the portal a nested graph aligns, if any. */
	nestLink(graphId: string): { child: FrameNode; parent: FrameNode } | null;
	/** The authored clockwise bearing of `side` in `graphId`, if registered. */
	sideBearing(graphId: string, side: string): number | null;
}

/** Build a cached frame resolver from caller-visible graph, node and edge rows. */
export function createPlaceFrames(
	graphs: readonly FrameGraph[],
	nodes: readonly FrameNode[],
	edges: readonly FrameEdge[],
): PlaceFrames {
	const graphById = new Map(graphs.map((g) => [g.place_graph_id, g]));
	const nodeById = new Map(nodes.map((n) => [n.node_id, n]));
	const nodesByGraph = new Map<string, FrameNode[]>();
	for (const node of nodes) {
		const list = nodesByGraph.get(node.place_graph_id);
		if (list) list.push(node);
		else nodesByGraph.set(node.place_graph_id, [node]);
	}
	const links = new Map<string, { child: FrameNode; parent: FrameNode } | null>();
	const positions = new Map<string, MapPosition | null>();

	const nestLink = (graphId: string) => {
		if (links.has(graphId)) return links.get(graphId) ?? null;
		const graph = graphById.get(graphId);
		let best: { key: string; child: FrameNode; parent: FrameNode } | null = null;
		if (graph && graph.parent_graph_id !== "" && graph.placement_node_id === "") {
			const own = new Set((nodesByGraph.get(graphId) ?? []).map((n) => n.node_id));
			for (const edge of edges) {
				const pairs: [string, string][] = [];
				if (own.has(edge.from_node_id)) pairs.push([edge.from_node_id, edge.to_node_id]);
				if (own.has(edge.to_node_id)) pairs.push([edge.to_node_id, edge.from_node_id]);
				for (const [childId, otherId] of pairs) {
					if (best !== null && best.key <= edge.edge_key) continue;
					const parent = nodeById.get(otherId);
					const child = nodeById.get(childId);
					if (parent && child && parent.place_graph_id === graph.parent_graph_id)
						best = { key: edge.edge_key, child, parent };
				}
			}
		}
		const link = best ? { child: best.child, parent: best.parent } : null;
		links.set(graphId, link);
		return link;
	};

	// A declared anchor counts only inside its own graph. An anchor the caller
	// cannot see leaves the frame unresolved rather than guessing (0, 0).
	const declaredAnchor = (graph: FrameGraph): FrameNode | undefined | null => {
		if (graph.anchor_node_id === "") return undefined;
		const anchor = nodeById.get(graph.anchor_node_id);
		if (anchor === undefined) return null;
		return anchor.place_graph_id === graph.place_graph_id ? anchor : undefined;
	};

	const coordinates = (node: FrameNode | undefined): [number, number] | null => {
		if (node === undefined) return [0, 0];
		return node.pos_present ? [node.pos_x, node.pos_y] : null;
	};

	const resolve = (initialGraph: string, initialReference: FrameNode | undefined) => {
		let graphId = initialGraph;
		let reference = initialReference;
		let offset: WorldOffset = { east_m: 0, north_m: 0 };
		let bearing = 0;
		const visited = new Set<string>();
		for (;;) {
			if (visited.has(graphId)) return null;
			visited.add(graphId);
			const graph = graphById.get(graphId);
			if (graph === undefined) return null;
			if (
				!(Number.isFinite(graph.metres_per_unit) && graph.metres_per_unit > 0) ||
				!Number.isFinite(graph.bearing) ||
				!Number.isFinite(graph.origin_east_m) ||
				!Number.isFinite(graph.origin_north_m)
			)
				return null;
			const portal = nestLink(graphId);
			const anchor = declaredAnchor(graph);
			if (anchor === null) return null;
			const point = coordinates(reference ?? anchor);
			const origin = coordinates(portal?.child ?? anchor);
			if (point === null || origin === null) return null;
			const local = add(
				projectSheetPosition(graph.bearing, graph.metres_per_unit, point, origin),
				rotateOffset(offset, graph.bearing),
			);
			offset = add({ east_m: graph.origin_east_m, north_m: graph.origin_north_m }, local);
			if (!Number.isFinite(offset.east_m) || !Number.isFinite(offset.north_m)) return null;
			bearing = (((bearing + graph.bearing) % 360) + 360) % 360;
			if (graph.placement_node_id !== "") {
				const at = nodeById.get(graph.placement_node_id);
				if (at === undefined) return null;
				graphId = at.place_graph_id;
				reference = at;
			} else if (graph.parent_graph_id !== "") {
				graphId = graph.parent_graph_id;
				reference = portal?.parent;
			} else {
				return {
					root_graph_id: graph.place_graph_id,
					substrate_id: graph.substrate_id,
					origin_cell: graph.origin_cell_res10 === "" ? "0" : graph.origin_cell_res10,
					offset,
					bearing_deg: bearing,
				} satisfies MapPosition;
			}
		}
	};

	return {
		mapPosition(nodeId) {
			if (positions.has(nodeId)) return positions.get(nodeId) ?? null;
			const node = nodeById.get(nodeId);
			const position = node ? resolve(node.place_graph_id, node) : null;
			positions.set(nodeId, position);
			return position;
		},
		nestLink,
		sideBearing(graphId, side) {
			const entry = graphById.get(graphId)?.anchor_side_bearings.find((e) => e.side === side);
			return entry === undefined ? null : entry.bearing_deg;
		},
	};
}

const COMPASS = [
	"north",
	"northeast",
	"east",
	"southeast",
	"south",
	"southwest",
	"west",
	"northwest",
] as const;

/** One of the eight compass directions used to describe an exit. */
export type CompassLabel = (typeof COMPASS)[number];

/** Eight-way label for a clockwise bearing from north. */
export function compassLabel(degrees: number): CompassLabel | null {
	if (!Number.isFinite(degrees)) return null;
	const normalised = ((degrees % 360) + 360) % 360;
	return COMPASS[Math.floor((normalised + 22.5) / 45) % 8] ?? null;
}

/**
 * Displacement (east, north) between two positions on different geographic
 * datums. Pass `geographicDisplacement` from `@spellkave/world-client/place-frame-geo`
 * or a host resolver; without it such pairs get no label. This package stays
 * free of H3. The location snapshot reader uses the H3 resolver by default.
 */
export type GeographicDisplacement = (
	from: MapPosition,
	to: MapPosition,
) => { east: number; north: number } | null;

/**
 * The compass label of a directed exit, as the server labels its departure:
 * an authored side bearing wins (turned by the source frame's rotation);
 * otherwise distinct points on one substrate give their bearing.
 */
export function exitDirection(
	from: MapPosition,
	to: MapPosition | null,
	exitAngle: number | null,
	geographic?: GeographicDisplacement,
): CompassLabel | null {
	if (exitAngle !== null) return compassLabel(exitAngle + from.bearing_deg);
	if (to === null || from.substrate_id !== to.substrate_id) return null;
	let east: number;
	let north: number;
	if (from.origin_cell !== to.origin_cell) {
		const displacement = geographic?.(from, to) ?? null;
		if (displacement === null) return null;
		({ east, north } = displacement);
	} else {
		east = to.offset.east_m - from.offset.east_m;
		north = to.offset.north_m - from.offset.north_m;
		if (Math.hypot(east, north) < 1e-9) return null;
	}
	return compassLabel((Math.atan2(east, north) * 180) / Math.PI);
}
