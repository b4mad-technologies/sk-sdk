import { describe, expect, it } from "vitest";
import { exitDirection, type MapPosition } from "../core/place_frame";
import { geographicDisplacement } from "../core/place_frame_geo";
import { readLocationSnapshot } from "../core/readers/location_snapshot";
import { snapshotDbFromFixture } from "../connection";

// Server direction.rs vector; exact decimal strings preserve the u64 cells.
const westCell = 0x8a1f8894c68ffffn.toString();
const eastCell = 0x8a1f8d7994dffffn.toString();
function position(origin_cell: string, east_m = 0, north_m = 0): MapPosition {
	return {
		root_graph_id: origin_cell,
		substrate_id: "earth",
		origin_cell,
		offset: { east_m, north_m },
		bearing_deg: 0,
	};
}

describe("geographic exit directions (server geographic_index.rs)", () => {
	it("labels the server's different-datum vector east and west", () => {
		const west = position(westCell);
		const east = position(eastCell);
		expect(exitDirection(west, east, null)).toBeNull();
		expect(exitDirection(west, east, null, geographicDisplacement)).toBe("east");
		expect(exitDirection(east, west, null, geographicDisplacement)).toBe("west");
	});

	it.each([
		"0", "", "bad", "-1", "1",
		((1n << 64n) + 0x8a1f8894c68ffffn).toString(),
		0x891f8894c6bffffn.toString(),
	])(
		"returns null for an absent, invalid or wrong-resolution datum: %s",
		(cell) => {
			expect(geographicDisplacement(position(cell), position(eastCell))).toBeNull();
			expect(geographicDisplacement(position(westCell), position(cell))).toBeNull();
		},
	);

	it("applies tangent-plane offsets before computing the great-circle bearing", () => {
		const source = position(westCell);
		const target = position(westCell, 100, 100);
		const displacement = geographicDisplacement(source, target);
		expect(displacement).not.toBeNull();
		expect(displacement!.east).toBeCloseTo(displacement!.north, 7);
		expect(displacement!.east).toBeGreaterThan(0);
		expect(geographicDisplacement(source, source)).toBeNull();
		expect(geographicDisplacement(source, position(westCell, Infinity))).toBeNull();
	});

	it("uses H3 by default in location snapshots and preserves the zero-datum fallback", () => {
		const db = snapshotDbFromFixture({
			entity_tag: [],
			entity_tag_coverage: [{ status: "complete", projectionVersion: 1 }],
			place_graph_definition: [westCell, eastCell, "0"].map((cell) => ({
				placeGraphId: cell,
				parentGraphId: "",
				anchorNodeId: "",
				substrateId: "earth",
				bearing: 0,
				metresPerUnit: 1,
				originCellRes10: BigInt(cell),
				originEastM: 0,
				originNorthM: 0,
				placementNodeId: "",
				anchorSideBearings: [],
			})),
			place_node: [westCell, eastCell, "0"].map((cell) => ({
				nodeId: cell,
				placeGraphId: cell,
				posPresent: true,
				posX: 0,
				posY: 0,
			})),
			place_edge: [
				{ edgeId: 1n, fromNodeId: westCell, toNodeId: eastCell },
				{ edgeId: 2n, fromNodeId: eastCell, toNodeId: westCell },
				{ edgeId: 3n, fromNodeId: westCell, toNodeId: "0" },
			],
		});
		expect(readLocationSnapshot(db, westCell)?.outgoing_edges.map((e) => e.direction))
			.toEqual(["east", null]);
		expect(readLocationSnapshot(db, eastCell)?.outgoing_edges[0]?.direction).toBe("west");
	});
});
