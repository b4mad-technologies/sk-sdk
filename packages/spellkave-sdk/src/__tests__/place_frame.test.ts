import { describe, expect, it } from "vitest";
import {
	compassLabel,
	createPlaceFrames,
	exitDirection,
	type FrameGraph,
	type FrameNode,
	type MapPosition,
	rotateOffset,
} from "../core/place_frame";

function graph(id: string, over: Partial<FrameGraph> = {}): FrameGraph {
	return {
		place_graph_id: id,
		parent_graph_id: "",
		anchor_node_id: "",
		substrate_id: "town",
		bearing: 0,
		metres_per_unit: 1,
		origin_cell_res10: "0",
		origin_east_m: 0,
		origin_north_m: 0,
		placement_node_id: "",
		anchor_side_bearings: [],
		...over,
	};
}

function node(id: string, graphId: string, x: number, y: number): FrameNode {
	return { node_id: id, place_graph_id: graphId, pos_x: x, pos_y: y, pos_present: true };
}

function close(position: MapPosition | null, east: number, north: number, bearing = 0) {
	expect(position).not.toBeNull();
	expect(position?.offset.east_m).toBeCloseTo(east, 9);
	expect(position?.offset.north_m).toBeCloseTo(north, 9);
	expect(position?.bearing_deg).toBeCloseTo(bearing, 9);
}

describe("projection kernel (server projection.rs)", () => {
	it("rotates clockwise", () => {
		const a = rotateOffset({ east_m: 2, north_m: 0 }, 90);
		expect(a.east_m).toBeCloseTo(0, 9);
		expect(a.north_m).toBeCloseTo(-2, 9);
		const b = rotateOffset({ east_m: 0, north_m: 2 }, 90);
		expect(b.east_m).toBeCloseTo(2, 9);
		expect(b.north_m).toBeCloseTo(0, 9);
	});
});

describe("compass (server direction.rs)", () => {
	it("wraps each sector and uses clockwise ties", () => {
		const labels = ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"];
		labels.forEach((label, index) => {
			const angle = index * 45;
			expect(compassLabel(angle - 360)).toBe(label);
			expect(compassLabel(angle - 22.5)).toBe(label);
			expect(compassLabel(angle + 22.499)).toBe(label);
		});
	});

	it("needs exit orientation for coincident points", () => {
		const point: MapPosition = {
			root_graph_id: "town",
			substrate_id: "town",
			origin_cell: "0",
			offset: { east_m: 2, north_m: 3 },
			bearing_deg: 90,
		};
		expect(exitDirection(point, point, null)).toBeNull();
		expect(exitDirection(point, point, 90)).toBe("south");
	});

	it("gives no label across substrates, or across datums without a resolver", () => {
		const a: MapPosition = { root_graph_id: "earth", substrate_id: "earth", origin_cell: "1", offset: { east_m: 0, north_m: 0 }, bearing_deg: 0 };
		expect(exitDirection(a, { ...a, substrate_id: "moon", offset: { east_m: 5, north_m: 0 } }, null)).toBeNull();
		const b = { ...a, origin_cell: "2" };
		expect(exitDirection(a, b, null)).toBeNull();
		expect(exitDirection(a, b, null, () => ({ east: 1, north: 0 }))).toBe("east");
	});
});

describe("createPlaceFrames (server map_frame.rs)", () => {
	it("reads larger pos_y as south on an unrotated graph", () => {
		const frames = createPlaceFrames([graph("g")], [node("a", "g", 0, 0), node("b", "g", 0, 1)], []);
		const a = frames.mapPosition("a");
		const b = frames.mapPosition("b");
		close(b, 0, -1);
		expect(a && exitDirection(a, b, null)).toBe("south");
	});

	it("measures from the declared anchor, scales and adds the graph origin", () => {
		const frames = createPlaceFrames(
			[graph("g", { anchor_node_id: "a", metres_per_unit: 2, origin_east_m: 10, origin_north_m: 5 })],
			[node("a", "g", 3, 3), node("b", "g", 4, 3)],
			[],
		);
		close(frames.mapPosition("a"), 10, 5);
		close(frames.mapPosition("b"), 12, 5);
	});

	it("aligns a nested graph on the portal with the smallest edge key and turns it by the parent", () => {
		const graphs = [graph("town", { bearing: 90 }), graph("inn", { parent_graph_id: "town", bearing: 0 })];
		const nodes = [
			node("square", "town", 0, 0),
			node("door", "town", 5, 0),
			node("back", "town", 0, 5),
			node("hall", "inn", 0, 0),
			node("yard", "inn", 0, 2),
			node("bar", "inn", 1, 0),
		];
		const edges = [
			{ edge_key: "z-back", from_node_id: "yard", to_node_id: "back" },
			{ edge_key: "a-door", from_node_id: "door", to_node_id: "hall" },
		];
		const frames = createPlaceFrames(graphs, nodes, edges);
		expect(frames.nestLink("inn")?.child.node_id).toBe("hall");
		// door: sheet (5, 0) east of square, turned 90° clockwise → south.
		close(frames.mapPosition("door"), 0, -5, 90);
		// hall coincides with door; bar is one unit east in the inn, turned by the town.
		close(frames.mapPosition("hall"), 0, -5, 90);
		close(frames.mapPosition("bar"), 0, -6, 90);
	});

	it("places a graph at its placement node and ignores portals then", () => {
		const graphs = [
			graph("map"),
			graph("ship", { parent_graph_id: "map", placement_node_id: "dock", origin_east_m: 1 }),
		];
		const nodes = [node("dock", "map", 3, 0), node("pier", "map", 0, 0), node("deck", "ship", 0, 0)];
		const edges = [{ edge_key: "a", from_node_id: "pier", to_node_id: "deck" }];
		const frames = createPlaceFrames(graphs, nodes, edges);
		expect(frames.nestLink("ship")).toBeNull();
		close(frames.mapPosition("deck"), 4, 0);
	});

	it("puts a nested graph without portal at the parent's anchor", () => {
		const graphs = [graph("map", { anchor_node_id: "centre" }), graph("cellar", { parent_graph_id: "map" })];
		const nodes = [node("centre", "map", 2, 2), node("other", "map", 4, 2), node("c", "cellar", 1, 0)];
		const frames = createPlaceFrames(graphs, nodes, []);
		close(frames.mapPosition("c"), 1, 0);
	});

	it("labels an oriented exit by the side bearing turned by the frame, even for coincident ends", () => {
		const graphs = [
			graph("quay", { bearing: 90, anchor_side_bearings: [{ side: "quayside", bearing_deg: 0 }] }),
			graph("boat", { placement_node_id: "q" }),
		];
		const nodes = [node("q", "quay", 0, 0), node("b", "boat", 0, 0)];
		const frames = createPlaceFrames(graphs, nodes, []);
		const from = frames.mapPosition("q");
		const to = frames.mapPosition("b");
		expect(from && exitDirection(from, to, null)).toBeNull();
		expect(frames.sideBearing("quay", "quayside")).toBe(0);
		expect(from && exitDirection(from, to, frames.sideBearing("quay", "quayside"))).toBe("east");
		expect(frames.sideBearing("quay", "unknown")).toBeNull();
	});

	it("leaves a position unresolved for an unseen graph, a missing position or a cycle", () => {
		const unseen = createPlaceFrames([], [node("a", "g", 0, 0)], []);
		expect(unseen.mapPosition("a")).toBeNull();
		const missing = createPlaceFrames([graph("g")], [{ ...node("a", "g", 0, 0), pos_present: false }], []);
		expect(missing.mapPosition("a")).toBeNull();
		const hiddenAnchor = createPlaceFrames([graph("g", { anchor_node_id: "hidden" })], [node("a", "g", 1, 0)], []);
		expect(hiddenAnchor.mapPosition("a")).toBeNull();
		const cycle = createPlaceFrames(
			[graph("x", { placement_node_id: "b" }), graph("y", { placement_node_id: "a" })],
			[node("a", "x", 0, 0), node("b", "y", 0, 0)],
			[],
		);
		expect(cycle.mapPosition("a")).toBeNull();
	});
});
