// Reader: location snapshot (place_node + place_edge + actor_spatial_location).

import type {
	ActorSpatialLocationRow,
	PlaceEdgeAffordanceRow,
	PlaceEdgeRow,
	PlaceGraphDefinitionRow,
	PlaceNodeRow,
} from "../../binding_rows";
import {
	type RequiredTables,
	registerReaderManifest,
	type SnapshotDb,
} from "../../reader-manifest";
import {
	type CompassLabel,
	createPlaceFrames,
	exitDirection,
	type FrameGraph,
	type FrameNode,
	type PlaceFrames,
} from "@spellkave/world-events";
import { geographicDisplacement } from "../place_frame_geo";
import { asString, buildEntityFactionMap, buildEntityNameMap, rows } from "./_helpers";

export const requiredTables: RequiredTables<
	[
		"place_node",
		"place_edge",
		"place_edge_affordance",
		"actor_spatial_location",
		"place_graph_definition",
		"entity",
		"entity_tag",
		"entity_tag_coverage",
	]
> = [
	"place_node",
	"place_edge",
	"place_edge_affordance",
	"actor_spatial_location",
	"place_graph_definition",
	"entity",
	"entity_tag",
	"entity_tag_coverage",
];
registerReaderManifest({ requiredTables });

/**
 * One `place_edge_affordance` row paired with an edge — ADR-0101 D-1 added
 * `mode_id` (open author-chosen traversal-mode id; `""` = the implicit
 * default mode) alongside the template it names.
 */
export interface EdgeAffordanceBinding {
	template_id: string;
	mode_id: string;
}

/**
 * Visible outgoing topology edge with destination, optional compass direction and authored
 * edge-affordance bindings. These bindings describe gates rather than permission to traverse.
 */
export interface LocationOutgoingEdge {
	edge_id: string;
	to_node_id: string;
	/**
	 * Compass label of the exit in the oriented map frame, as the world labels
	 * the departure (world epoch 3): the source graph's authored side bearing
	 * for `from_anchor_side` when registered, else the bearing between the two
	 * resolved positions on one map. Larger `pos_y` is further south on an
	 * unrotated graph. `null` for coincident points, different substrates,
	 * invalid geographic datums, or rows the caller cannot see.
	 */
	direction: CompassLabel | null;
	/**
	 * Affordance templates paired with this edge (`place_edge_affordance`),
	 * i.e. what an actor would have to satisfy to traverse it (#1987), each
	 * with its `mode_id` (ADR-0101 D-1) — rows sharing one `mode_id` AND-join;
	 * distinct `mode_id`s on the same edge are alternatives (OR, the kernel
	 * picks the cheapest passing one). NOTE: this reads ONLY authored
	 * `place_edge_affordance` rows on the edge itself — a `movement_default`
	 * resolved via edge > graph > bundle inheritance (ADR-0101 D-2) is NOT
	 * projected here yet, so a zero-per-edge-row edge (A-1's own idiom) shows
	 * an empty array even though it may still be traversable.
	 *
	 * TOPOLOGY, not permission: this says which gate stands here, never whether
	 * a given actor passes it — that answer lives in the actor's affordance
	 * palette, which is deliberately a different question and a different
	 * layer. A caller joins the two to tell "there is a way, currently shut"
	 * apart from "there is no way", which was previously indistinguishable.
	 *
	 * Empty for an edge with no paired template.
	 */
	affordance_bindings: EdgeAffordanceBinding[];
}

/**
 * An actor present at this node, enriched with authored identity (#1849).
 * Sibling of the bare `actors_here` id list (kept for existing identity/
 * co-location callers — SDK CLAUDE.md §2 host-neutral row types stay stable);
 * this is the display-oriented view for a perceiver that needs to know WHO is
 * here, not just that someone is.
 */
export interface LocationActorEntry {
	entity_id: string;
	/** Authored instance name from the `entity` table. */
	name: string;
	/** First `faction:<name>` tag suffix on this entity, or `null` if untagged. */
	faction: string | null;
}

/**
 * Visible place-node description, outgoing edges and present actors, with authored display and
 * elevation metadata.
 */
export interface LocationSnapshot {
	node_id: string;
	/**
	 * Authored display name for this place node (`place_node.display_name`) —
	 * e.g. for `{place_name}` interpolation in authored observation prose
	 * (#1968 B-9). Distinct from `node_description`: a name, not atmospheric
	 * prose.
	 */
	node_display_name: string;
	/**
	 * Authored atmospheric prose for this place node. Graph-static authored
	 * content; empty string when no description has been authored.
	 * NOT a hidden-state channel — conditional reveals use affordance +
	 * observer_knowledge, never gated description text (ADR-0021 perception
	 * residual).
	 */
	node_description: string;
	/**
	 * Authored atmospheric prose for the graph containing this node. Empty
	 * string when no description has been authored on the graph.
	 * Same static-prose guarantee as node_description.
	 */
	graph_description: string;
	/**
	 * Authored Z-axis elevation of the node in world units (positive = above
	 * ground, negative = underground). `null` when `pose_elevation_present=false`
	 * (elevation not authored for this node).
	 */
	pose_elevation: number | null;
	outgoing_edges: LocationOutgoingEdge[];
	/** Bare entity ids of actors present — the identity/co-location list existing
	 * callers filter/compare against. */
	actors_here: string[];
	/** Same actors as `actors_here`, enriched with name + faction (#1849) — the
	 * display list for surfaces that must not leave a target anonymous. */
	actor_details: LocationActorEntry[];
}

function placeFrames(
	db: SnapshotDb,
	graphs: readonly PlaceGraphDefinitionRow[],
	nodes: readonly PlaceNodeRow[],
): PlaceFrames {
	const frameGraphs: FrameGraph[] = graphs.map((g) => ({
		place_graph_id: g.placeGraphId,
		parent_graph_id: g.parentGraphId,
		anchor_node_id: g.anchorNodeId,
		substrate_id: g.substrateId,
		bearing: g.bearing,
		metres_per_unit: g.metresPerUnit,
		origin_cell_res10: asString(g.originCellRes10),
		origin_east_m: g.originEastM,
		origin_north_m: g.originNorthM,
		placement_node_id: g.placementNodeId,
		anchor_side_bearings: (g.anchorSideBearings ?? []).map((entry) => ({
			side: entry.side,
			bearing_deg: entry.bearingDeg,
		})),
	}));
	const frameNodes: FrameNode[] = nodes.map((n) => ({
		node_id: n.nodeId,
		place_graph_id: n.placeGraphId,
		pos_x: n.posX,
		pos_y: n.posY,
		pos_present: n.posPresent,
	}));
	const edges = rows<PlaceEdgeRow>(db, "place_edge").map((e) => ({
		edge_key: e.edgeKey,
		from_node_id: e.fromNodeId,
		to_node_id: e.toNodeId,
	}));
	return createPlaceFrames(frameGraphs, frameNodes, edges);
}

/**
 * Read per-location snapshot. Returns `null` if `place_node` does not contain `nodeId`.
 */
export function readLocationSnapshot(db: SnapshotDb, nodeId: string): LocationSnapshot | null {
	const allNodes = rows<PlaceNodeRow>(db, "place_node");
	const nodeMap = new Map(allNodes.map((n) => [n.nodeId, n]));
	const node = nodeMap.get(nodeId);
	if (!node) return null;

	const graphRows = rows<PlaceGraphDefinitionRow>(db, "place_graph_definition");
	const graphRow = graphRows.find((g) => g.placeGraphId === node.placeGraphId);
	const frames = placeFrames(db, graphRows, allNodes);
	const here = frames.mapPosition(nodeId);

	// `place_edge_affordance` keys by the AUTHORED `edge_key`, not the runtime
	// `edge_id`, so the join goes through `place_edge`'s own `edge_key` column.
	const bindingsByEdgeKey = new Map<string, EdgeAffordanceBinding[]>();
	for (const row of rows<PlaceEdgeAffordanceRow>(db, "place_edge_affordance")) {
		const key = asString(row.edgeKey);
		const binding: EdgeAffordanceBinding = {
			template_id: asString(row.affordanceTemplateId),
			mode_id: asString(row.modeId),
		};
		const list = bindingsByEdgeKey.get(key);
		if (list === undefined) bindingsByEdgeKey.set(key, [binding]);
		else list.push(binding);
	}

	const outgoing_edges = rows<PlaceEdgeRow>(db, "place_edge")
		.filter((r) => r.fromNodeId === nodeId)
		.map((r): LocationOutgoingEdge => {
			const direction =
				here === null
					? null
					: exitDirection(
							here,
							frames.mapPosition(r.toNodeId),
							frames.sideBearing(node.placeGraphId, r.fromAnchorSide),
							geographicDisplacement,
						);
			return {
				edge_id: asString(r.edgeId),
				to_node_id: r.toNodeId,
				direction,
				affordance_bindings: bindingsByEdgeKey.get(asString(r.edgeKey)) ?? [],
			};
		});

	const entityNames = buildEntityNameMap(db);
	const entityFactions = buildEntityFactionMap(db);
	const actors_here = rows<ActorSpatialLocationRow>(db, "actor_spatial_location")
		.filter((r) => r.placeNodeId === nodeId)
		.map((r) => String(r.entityId))
		.filter((s) => s.length > 0);
	const actor_details: LocationActorEntry[] = actors_here.map((entityId) => ({
		entity_id: entityId,
		name: entityNames.get(entityId) ?? "",
		faction: entityFactions.get(entityId) ?? null,
	}));

	return {
		node_id: nodeId,
		node_display_name: node.displayName ?? "",
		node_description: node.description ?? "",
		graph_description: graphRow?.description ?? "",
		pose_elevation: node.poseElevationPresent ? node.poseElevation : null,
		outgoing_edges,
		actors_here,
		actor_details,
	};
}
