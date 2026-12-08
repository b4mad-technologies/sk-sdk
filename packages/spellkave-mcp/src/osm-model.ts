/**
 * Pure OSM selection helpers and request-local export adapters.
 *
 * Bbox index: simple linear scan over nodes. Fine for <10k nodes (kavemouth
 * is ~280); replace with an R-tree when a world exceeds that.
 */

import {
	type BackdropEntry,
	type ExportManifest,
	type ExportWorldResult,
	type OsmDocument,
	type OsmNode,
	type OsmRelation,
	type OsmWay,
} from "@spellkave/world-map";
import {
	backdropsOf,
	buildWorldTilesCache,
	buildWorldTilesCacheFromExport,
	GEOJSON_VT_OPTIONS,
	manifestOf,
	splitTileLayers,
	TILE_LAYER_NAMES,
	type TileLayerFields,
	type TileLayerName,
	vectorLayerFields,
	type WorldTilesCache,
} from "@spellkave/world-map/tiles";

/** OSM API 0.6 `map` / Overpass default area cap (square degrees). */
export const OSM_AREA_MAXIMUM_DEG2 = 0.25;

export const OSM_WAYNODES_MAXIMUM = 2_000;

export interface WorldOsmSnapshot {
	doc: OsmDocument;
	backdrops: BackdropEntry[];
	manifest: ExportManifest;
	tick: number;
	builtAt: string;
	/** Lazily populated on first tiles request for this snapshot. */
	tiles?: WorldTilesCache;
}

export interface OsmElementSet {
	nodes: OsmNode[];
	ways: OsmWay[];
	relations: OsmRelation[];
}

export interface WorldOsmCache {
	/** Request-local export already authenticated by session; static fixture adapter in tests. */
	ensure(slug: string): Promise<void>;
	get(slug: string): WorldOsmSnapshot | undefined;
	getTiles(slug: string): WorldTilesCache | undefined;
	/** OSM API `map` semantics — see `elementsInBbox`. */
	elementsInBbox(
		slug: string,
		left: number,
		bottom: number,
		right: number,
		top: number,
	): OsmElementSet | undefined;
	close(): Promise<void>;
}

// Tile layer split / geojson-vt / WorldTilesCache: @spellkave/world-map/tiles
export {
	backdropsOf,
	buildWorldTilesCache,
	buildWorldTilesCacheFromExport,
	GEOJSON_VT_OPTIONS,
	manifestOf,
	splitTileLayers,
	TILE_LAYER_NAMES,
	type TileLayerFields,
	type TileLayerName,
	type WorldTilesCache,
	vectorLayerFields,
};

export function buildWorldTilesCacheFromSnapshot(
	slug: string,
	snap: WorldOsmSnapshot,
): WorldTilesCache {
	return buildWorldTilesCacheFromExport(slug, {
		doc: snap.doc,
		backdrops: snap.backdrops,
		manifest: snap.manifest,
	});
}

/** In-memory multi-slug cache with optional refresh hook (test helper / store). */
export class TilesModelStore {
	private readonly bySlug = new Map<string, WorldTilesCache>();

	get(slug: string): WorldTilesCache | undefined {
		return this.bySlug.get(slug);
	}

	set(cache: WorldTilesCache): void {
		this.bySlug.set(cache.slug, cache);
	}

	has(slug: string): boolean {
		return this.bySlug.has(slug);
	}

	clear(): void {
		this.bySlug.clear();
	}
}

/**
 * Nodes in bbox + ways with any ref in that node set + their missing ref nodes
 * + relations with any member in the accumulated set (OSM API `map` semantics).
 */
export function elementsInBboxFromDoc(
	doc: OsmDocument,
	left: number,
	bottom: number,
	right: number,
	top: number,
): OsmElementSet {
	const nodeById = new Map(doc.nodes.map((n) => [n.id, n]));
	const inBbox = new Set<string>();
	for (const n of doc.nodes) {
		// Simple array scan — adequate under 10k nodes.
		if (n.lon >= left && n.lon <= right && n.lat >= bottom && n.lat <= top) {
			inBbox.add(n.id);
		}
	}

	const ways: OsmWay[] = [];
	const wayNodeIds = new Set<string>();
	for (const w of doc.ways) {
		if (w.refs.some((ref) => inBbox.has(ref))) {
			ways.push(w);
			for (const ref of w.refs) wayNodeIds.add(ref);
		}
	}

	const selectedNodeIds = new Set<string>([...inBbox, ...wayNodeIds]);

	const relations: OsmRelation[] = [];
	const memberIds = new Set<string>();
	for (const r of doc.relations) {
		const hits = r.members.some((m) => {
			if (m.type === "node") return selectedNodeIds.has(m.ref);
			if (m.type === "way") return ways.some((w) => w.id === m.ref);
			return false;
		});
		if (hits) {
			relations.push(r);
			for (const m of r.members) {
				if (m.type === "node") memberIds.add(m.ref);
				// relation members of type way that weren't selected via bbox
				// stay omitted unless already in `ways` (OSM map does not pull
				// full recursive relation membership beyond the bbox set).
			}
		}
	}

	for (const id of memberIds) selectedNodeIds.add(id);

	const nodes: OsmNode[] = [];
	for (const id of selectedNodeIds) {
		const n = nodeById.get(id);
		if (n !== undefined) nodes.push(n);
	}

	return { nodes, ways, relations };
}

export function bboxAreaDeg2(left: number, bottom: number, right: number, top: number): number {
	return Math.abs(right - left) * Math.abs(top - bottom);
}

/** Static cache for unit tests — seed from a prebuilt `exportWorld` result. */
export function createStaticWorldOsmCache(bySlug: Record<string, WorldOsmSnapshot>): WorldOsmCache {
	const map = new Map(Object.entries(bySlug));
	return {
		async ensure(slug) {
			if (!map.has(slug)) throw new Error(`unknown catalog world: ${slug}`);
		},
		get(slug) {
			return map.get(slug);
		},
		getTiles(slug) {
			const snap = map.get(slug);
			if (snap === undefined) return undefined;
			if (snap.tiles === undefined) {
				snap.tiles = buildWorldTilesCacheFromSnapshot(slug, snap);
			}
			return snap.tiles;
		},
		elementsInBbox(slug, left, bottom, right, top) {
			const snap = map.get(slug);
			if (snap === undefined) return undefined;
			return elementsInBboxFromDoc(snap.doc, left, bottom, right, top);
		},
		async close() {
			map.clear();
		},
	};
}

export function snapshotFromExport(
	result: Pick<ExportWorldResult, "doc" | "backdrops" | "manifest">,
	tick = result.manifest.tick,
): WorldOsmSnapshot {
	return {
		doc: result.doc,
		backdrops: result.backdrops,
		manifest: result.manifest,
		tick,
		builtAt: new Date().toISOString(),
	};
}
