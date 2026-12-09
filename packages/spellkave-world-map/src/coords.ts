/**
 * Client-side place-graph projection (ADR-0029 D-1/D-3, ADR-0123 D-1).
 *
 * Consolidated from the retired spatial compatibility layer; this package now
 * owns the projection and layout math for every host.
 *
 * Concepts:
 * - **Sheet frame**: authored pos_x/pos_y; +x east, +y south (image rows).
 * - **Local frame** (ADR-0029): +x east, +y north. Flip: ly = anchor_y − pos_y.
 * - **Bearing**: clockwise degrees from north (projectLocalPosition).
 * - **Map frames** (world epoch 3): node placement follows
 *   `@spellkave/sdk/place-frame`, the port of the world module's frames —
 *   graph offsets, placement nodes, the portal with the smallest edge key and
 *   rotations accumulated up the chain.
 * - **H3 origin**: a root graph's anchor sits on cellToLatLng(origin_cell_res10)
 *   plus its metre offset.
 * - **Indoor children included** (ADR-0123 D-1 case 3).
 * - **No fake plane**: orphan roots without an origin cell are unplaced (D-1.5).
 */

import { createPlaceFrames } from "@spellkave/sdk/place-frame";
import { cellToLatLng, isValidCell, latLngToCell } from "h3-js";

import type { UnplacedGraph } from "./model.ts";
import type { EdgeRow, GraphRow, NodeRow, WorldOsmInput } from "./rows.ts";
import { normalizeWorldOsmInput } from "./rows.ts";
import { buildCoordinateKindMap, spatialClassOf } from "./tags.ts";

// ─── Projection math ─────────────────────────────────────────────────────────

/**
 * East and north displacement in metres in the shared world projection frame.
 */
export interface WorldOffset {
	east_m: number;
	north_m: number;
}

/**
 * Clockwise bearing in degrees and the scale from graph-local units to metres.
 */
export interface ProjectionParams {
	bearing_deg: number;
	scale: number;
}

/**
 * Clockwise bearing; scale: graph unit → metres.
 * Canonical `projectLocalPosition`; keep its established math byte-identical.
 */
export function projectLocalPosition(
	params: ProjectionParams,
	localX: number,
	localY: number,
): WorldOffset {
	const bearingRad = (params.bearing_deg * Math.PI) / 180;
	const cosB = Math.cos(bearingRad);
	const sinB = Math.sin(bearingRad);
	const scale = params.scale > 0 ? params.scale : 1;
	return {
		east_m: scale * (localX * cosB + localY * sinB),
		north_m: scale * (-localX * sinB + localY * cosB),
	};
}

/** Port of shared tool runtime `composeProjection`. */
export function composeProjection(parent: WorldOffset, child: WorldOffset): WorldOffset {
	return {
		east_m: parent.east_m + child.east_m,
		north_m: parent.north_m + child.north_m,
	};
}

/** Mean metres per degree of latitude (WGS84 equirectangular; ADR-0123 G-3). */
export const METRES_PER_DEG_LAT = 111_320;

/**
 * Converts an east/north metre offset around a latitude/longitude origin using the
 * equirectangular approximation.
 */
export function worldOffsetToLatLng(
	off: WorldOffset,
	lat0: number,
	lng0: number,
): { lat: number; lon: number } {
	const cosLat = Math.cos((lat0 * Math.PI) / 180);
	const lat = lat0 + off.north_m / METRES_PER_DEG_LAT;
	const lon = lng0 + off.east_m / (METRES_PER_DEG_LAT * (cosLat === 0 ? 1e-12 : cosLat));
	return { lat, lon };
}

/** Lat/lng → plane (+x east, +y south for SVG y-down). */
export function latLngToPlane(
	lat: number,
	lng: number,
	lat0: number,
	lng0: number,
): { x: number; y: number } {
	const cosLat = Math.cos((lat0 * Math.PI) / 180);
	const east = (lng - lng0) * METRES_PER_DEG_LAT * cosLat;
	const north = (lat - lat0) * METRES_PER_DEG_LAT;
	return { x: east, y: -north };
}

/**
 * Converts east/north offsets to an origin-relative drawing plane with positive y pointing
 * south.
 */
export function worldOffsetToPlane(
	off: WorldOffset,
	originEast = 0,
	originNorth = 0,
): {
	x: number;
	y: number;
} {
	return {
		x: off.east_m - originEast,
		y: -(off.north_m - originNorth),
	};
}

// ─── H3 cell helpers ─────────────────────────────────────────────────────────

/** Accept decimal string / hex / number / bigint → H3 hex index, or null. */
export function cellRes10ToHex(value: unknown): string | null {
	if (value === null || value === undefined) return null;
	if (typeof value === "bigint") {
		if (value <= 0n) return null;
		const hex = value.toString(16);
		return isValidCell(hex) ? hex : null;
	}
	if (typeof value === "number") {
		// H3 res10 ids exceed Number.MAX_SAFE_INTEGER — refuse rather than corrupt.
		if (!(value > 0) || !Number.isFinite(value)) return null;
		if (!Number.isSafeInteger(value)) return null;
		const hex = BigInt(value).toString(16);
		return isValidCell(hex) ? hex : null;
	}
	if (typeof value === "string") {
		const s = value.trim();
		if (s === "" || s === "0") return null;
		if (/^\d+$/.test(s)) {
			try {
				const hex = BigInt(s).toString(16);
				return isValidCell(hex) ? hex : null;
			} catch {
				return null;
			}
		}
		if (/^0x[0-9a-f]+$/i.test(s) || /^[0-9a-f]*[a-f][0-9a-f]*$/i.test(s)) {
			const hex = s.replace(/^0x/i, "").toLowerCase();
			return isValidCell(hex) ? hex : null;
		}
	}
	return null;
}

/**
 * Returns an accepted H3 cell’s latitude/longitude centroid, or null when the input cannot
 * resolve to a valid cell.
 */
export function cellCentroidLatLng(cell: unknown): { lat: number; lon: number } | null {
	const hex = cellRes10ToHex(cell);
	if (hex === null || !isValidCell(hex)) return null;
	const [lat, lon] = cellToLatLng(hex);
	return { lat, lon };
}

/** Acceptance helper: res-10 cell containing a WGS84 point (decimal string). */
export function latLngToRes10Decimal(lat: number, lon: number): string {
	const hex = latLngToCell(lat, lon, 10);
	return BigInt(`0x${hex}`).toString(10);
}

// ─── Sheet → local flip ──────────────────────────────────────────────────────

/** Sheet (y-down) → local (y-north) relative to an anchor sheet point. */
export function sheetToLocal(
	posX: number,
	posY: number,
	anchorX: number,
	anchorY: number,
): { lx: number; ly: number } {
	return { lx: posX - anchorX, ly: anchorY - posY };
}

// ─── Full-world composition ──────────────────────────────────────────────────

/**
 * Normalized place node with its world metre offsets, geographic position and accumulated
 * graph bearing.
 */
export interface PlacedNode {
	node: NodeRow;
	east_m: number;
	north_m: number;
	lat: number;
	lon: number;
	/** Composed bearing along the ancestor chain (degrees clockwise). */
	composed_bearing_deg: number;
}

/**
 * Placed node coordinates and rich placement records, plus unplaced graph reasons, diagnostics
 * and the selected geographic origin.
 */
export interface ProjectWorldResult {
	/** node_id → WGS84 */
	positions: Map<string, { lat: number; lon: number }>;
	/** Rich placement (used by export). */
	placed: Map<string, PlacedNode>;
	unplaced: UnplacedGraph[];
	diagnostics: string[];
	/** Root origin used as the equirectangular frame. */
	origin: { lat: number; lon: number; hex: string } | null;
}

/**
 * Optional diagnostics prepended to the world projection’s own placement findings.
 */
export interface ProjectWorldOpts {
	/** Extra diagnostics to prepend (e.g. loader notes). */
	diagnostics?: string[];
}

/**
 * Place every placeable node in WGS84 via ADR-0123 D-1.
 * Accepts plain row bags (`readPlaceTopology` / TOML) without knowing origin.
 */
export function projectWorld(
	input: WorldOsmInput,
	opts: ProjectWorldOpts = {},
): ProjectWorldResult {
	const rows = normalizeWorldOsmInput(input);
	const { kindBySubstrate, usedBootstrapFallback } = buildCoordinateKindMap(
		rows.substrate_definitions,
	);
	const diagnostics: string[] = [...(opts.diagnostics ?? [])];
	if (usedBootstrapFallback) {
		diagnostics.push(
			"substrate_kind_fallback: no substrate_definitions rows; using kernel bootstrap seed (outdoor→h3_cell, indoor→graph_local, tactical→tactical_grid)",
		);
	}

	const graphs = rows.place_graphs.filter(
		(g) => spatialClassOf(g.substrate_id, kindBySubstrate) !== "drop",
	);
	const nodes = rows.place_nodes.filter(
		(n) => spatialClassOf(n.substrate_id, kindBySubstrate) !== "drop",
	);
	const edges = rows.place_edges;

	// Frames resolve over every row: a dropped node can still be the portal
	// or placement node that positions a drawn graph. Dropped rows are only
	// left out of the drawing.
	const placement = placeWorld(rows.place_graphs, rows.place_nodes, edges);
	const drawnNodes = new Set(nodes.map((n) => n.node_id));
	const drawnGraphs = new Set(graphs.map((g) => g.place_graph_id));
	for (const id of [...placement.placed.keys()]) {
		if (!drawnNodes.has(id)) placement.placed.delete(id);
	}
	placement.unplacedGraphs = placement.unplacedGraphs.filter((u) =>
		drawnGraphs.has(u.place_graph_id),
	);
	const positions = new Map<string, { lat: number; lon: number }>();
	for (const [id, p] of placement.placed) {
		positions.set(id, { lat: p.lat, lon: p.lon });
	}

	return {
		positions,
		placed: placement.placed,
		unplaced: placement.unplacedGraphs,
		diagnostics,
		origin: placement.origin,
	};
}

/** Decimal string of an H3 cell value, or "0" when it is not a valid cell. */
function cellDecimal(value: unknown): string {
	const hex = cellRes10ToHex(value);
	return hex === null ? "0" : BigInt(`0x${hex}`).toString(10);
}

/**
 * Internal placer over already-normalized typed rows.
 * Follows the world's oriented map frames (`@spellkave/sdk/place-frame`,
 * world epoch 3): graph offsets, explicit placement nodes, the portal with the
 * smallest edge key, and rotations accumulated up the chain. Every root with a
 * geographic datum is drawn on the equirectangular plane of the first one.
 */
export function placeWorld(
	graphs: readonly GraphRow[],
	nodes: readonly NodeRow[],
	edges: readonly EdgeRow[],
): {
	placed: Map<string, PlacedNode>;
	unplacedGraphs: UnplacedGraph[];
	origin: { lat: number; lon: number; hex: string } | null;
} {
	const gmeta = new Map(graphs.map((g) => [g.place_graph_id, g]));
	const nodeById = new Map(nodes.map((n) => [n.node_id, n]));
	const placed = new Map<string, PlacedNode>();
	const unplacedGraphs: UnplacedGraph[] = [];
	const unplaced = (place_graph_id: string, reason: string) => {
		if (!unplacedGraphs.some((u) => u.place_graph_id === place_graph_id))
			unplacedGraphs.push({ place_graph_id, reason });
	};

	const isRoot = (g: GraphRow) =>
		(g.parent_graph_id ?? "").trim() === "" && (g.placement_node_id ?? "").trim() === "";
	const roots = graphs.filter(isRoot);
	const placeableRoots = roots.filter((g) => cellRes10ToHex(g.origin_cell_res10) !== null);
	for (const g of roots) {
		if (cellRes10ToHex(g.origin_cell_res10) === null && !g.is_ephemeral_instance) {
			unplaced(g.place_graph_id, "root graph without origin_cell_res10 (ADR-0123 D-1.5)");
		}
	}
	if (placeableRoots.length === 0) {
		return { placed, unplacedGraphs, origin: null };
	}

	const root = [...placeableRoots].sort((a, b) =>
		a.place_graph_id.localeCompare(b.place_graph_id),
	)[0]!;
	const originHex = cellRes10ToHex(root.origin_cell_res10)!;
	const [lat0, lng0] = cellToLatLng(originHex);
	const origin = { lat: lat0, lon: lng0, hex: originHex };
	const cosLat0 = Math.cos((lat0 * Math.PI) / 180);
	const datumOffset = (hex: string): WorldOffset => {
		const [lat, lng] = cellToLatLng(hex);
		return {
			east_m: (lng - lng0) * METRES_PER_DEG_LAT * cosLat0,
			north_m: (lat - lat0) * METRES_PER_DEG_LAT,
		};
	};

	const frames = createPlaceFrames(
		graphs.map((g) => ({
			place_graph_id: g.place_graph_id,
			parent_graph_id: (g.parent_graph_id ?? "").trim(),
			anchor_node_id: g.anchor_node_id,
			substrate_id: g.substrate_id,
			bearing: g.bearing ?? 0,
			metres_per_unit: g.metres_per_unit,
			origin_cell_res10: cellDecimal(g.origin_cell_res10),
			origin_east_m: g.origin_east_m ?? 0,
			origin_north_m: g.origin_north_m ?? 0,
			placement_node_id: (g.placement_node_id ?? "").trim(),
			anchor_side_bearings: g.anchor_side_bearings ?? [],
		})),
		nodes,
		edges,
	);

	const commitNode = (n: NodeRow, off: WorldOffset, composedBearing: number): void => {
		const { lat, lon } = worldOffsetToLatLng(off, lat0, lng0);
		placed.set(n.node_id, {
			node: n,
			east_m: off.east_m,
			north_m: off.north_m,
			lat,
			lon,
			composed_bearing_deg: composedBearing,
		});
	};

	for (const n of nodes) {
		if (!gmeta.has(n.place_graph_id)) continue;
		if (!n.pos_present) {
			// Keep D-1.4 until generated grid nodes are verified to always carry positions.
			// Non-metric outdoor nodes with a cell use its centroid.
			const c = cellCentroidLatLng(n.cell_res10);
			if (c) {
				commitNode(
					n,
					{
						east_m: (c.lon - lng0) * METRES_PER_DEG_LAT * cosLat0,
						north_m: (c.lat - lat0) * METRES_PER_DEG_LAT,
					},
					0,
				);
			}
			continue;
		}
		const position = frames.mapPosition(n.node_id);
		if (position === null) {
			unplaced(n.place_graph_id, "graph placement does not resolve to a root map");
			continue;
		}
		const datum = cellRes10ToHex(gmeta.get(position.root_graph_id)?.origin_cell_res10);
		if (datum === null) {
			if (position.root_graph_id !== n.place_graph_id)
				unplaced(n.place_graph_id, `ancestor unplaced (${position.root_graph_id})`);
			continue;
		}
		commitNode(n, composeProjection(datumOffset(datum), position.offset), position.bearing_deg);
	}

	// A graph attached at a node of another graph (placement or anchor there)
	// takes that node's elevation where its own nodes author none.
	for (const g of graphs) {
		const hostId = (g.placement_node_id ?? "").trim() || g.anchor_node_id;
		const host = nodeById.get(hostId);
		if (!host || host.place_graph_id === g.place_graph_id || !host.pose_elevation_present) continue;
		for (const n of nodes) {
			if (n.place_graph_id !== g.place_graph_id || !n.pos_present) continue;
			if (!n.pose_elevation_present || n.pose_elevation === 0) {
				n.pose_elevation = host.pose_elevation;
				n.pose_elevation_present = true;
			}
		}
	}

	return { placed, unplacedGraphs, origin };
}

/**
 * Project a sheet-cell point of a placed graph into WGS84.
 * Used for map_layer image corners (ADR-0123 D-2 map_layer table).
 */
export function projectSheetPoint(
	sheetX: number,
	sheetY: number,
	anchorSheet: { x: number; y: number },
	baseWorld: WorldOffset,
	bearingDeg: number,
	metresPerUnit: number,
	lat0: number,
	lng0: number,
): { lat: number; lon: number } {
	const { lx, ly } = sheetToLocal(sheetX, sheetY, anchorSheet.x, anchorSheet.y);
	const rel = projectLocalPosition({ bearing_deg: bearingDeg, scale: metresPerUnit }, lx, ly);
	return worldOffsetToLatLng(composeProjection(baseWorld, rel), lat0, lng0);
}
