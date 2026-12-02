/**
 * In-memory OSM document model (ADR-0123 D-3/D-4).
 *
 * **Id representation:** every OSM id is a decimal **string** of a positive
 * 63-bit integer (FNV-1a-64 masked). Never `number` — values exceed
 * Number.MAX_SAFE_INTEGER. Writers emit the string verbatim; consumers that
 * need bigint parse with `BigInt(id)`.
 */

export interface OsmMeta {
	/** Decimal string of a positive 63-bit OSM id. */
	id: string;
	version: number;
	changeset: number;
	uid: number;
	user: string;
	visible: boolean;
	timestamp: string;
}

/**
 * Represents a WGS84 point and its string-valued tags in the OSM export model.
 */
export interface OsmNode extends OsmMeta {
	type: "node";
	lat: number;
	lon: number;
	tags: Record<string, string>;
}

/**
 * Represents an ordered path or closed area through OSM node IDs, with tags used by
 * serializers and map layers.
 */
export interface OsmWay extends OsmMeta {
	type: "way";
	/** Ordered node id refs (decimal strings). Closed areas repeat the first ref last. */
	refs: string[];
	tags: Record<string, string>;
}

/**
 * References a node, way, or relation and supplies its role within an exported relation.
 */
export interface OsmMember {
	type: "node" | "way" | "relation";
	ref: string;
	role: string;
}

/**
 * Collects references to existing OSM elements under a shared relation identity and tags.
 */
export interface OsmRelation extends OsmMeta {
	type: "relation";
	members: OsmMember[];
	tags: Record<string, string>;
}

/**
 * Carries the complete node, way, and relation export with the generator, world tick, and
 * timestamp used by writers.
 */
export interface OsmDocument {
	generator: string;
	tick: number;
	timestamp: string;
	nodes: OsmNode[];
	ways: OsmWay[];
	relations: OsmRelation[];
}

/**
 * Reports a graph omitted from geographic placement together with the reason.
 */
export interface UnplacedGraph {
	place_graph_id: string;
	reason: string;
}

/**
 * Carries a backdrop's asset identity, image dimensions, and geographic corners for image
 * overlays in exported maps.
 */
export interface BackdropEntry {
	id: string;
	graph: string;
	relation_id: string;
	name: string;
	// no description — map_layer has no such column (ADR-0123 G-4)
	url: string;
	asset: { module: string; path: string };
	source: string;
	license: string;
	state: string;
	size_px: [number, number];
	/** MapLibre image source order: TL, TR, BR, BL as [lon, lat]. */
	coordinates: [[number, number], [number, number], [number, number], [number, number]];
	grid_distance_m?: number;
	minzoom?: number;
	maxzoom?: number;
}

/**
 * Summarizes the export tick, origin, element counts, and projection diagnostics,
 * including graphs that could not be placed.
 */
export interface ExportManifest {
	generator: string;
	timestamp: string;
	tick: number;
	origin: {
		lat: number;
		lon: number;
		cell_res10_hex: string;
		cell_res10_decimal: string;
	} | null;
	counts: {
		nodes: number;
		ways: number;
		relations: number;
		backdrops: number;
		unplaced_graphs: number;
	};
	unplaced_graphs: UnplacedGraph[];
	/** Human-readable notes (bootstrap fallback, substrate gaps, …). */
	diagnostics: string[];
}

/**
 * Returns the geographic document and its separate backdrop and diagnostic artifacts.
 */
export interface OsmExport {
	doc: OsmDocument;
	backdrops: BackdropEntry[];
	manifest: ExportManifest;
}
