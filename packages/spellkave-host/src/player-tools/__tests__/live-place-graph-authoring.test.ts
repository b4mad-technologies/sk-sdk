// embedded-manifest: {"category":"schema_object_oracle","rationale":"Live adapter rows of one place graph pin that author_place and link_places treat a live world as before: no graph extension, no node lookup."}
import { createAuthorFacingBoundTools } from "@spellkave/author-tools";
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import { inspectManifest } from "@spellkave/world-manifest";
import { describe, expect, it } from "vitest";
import { createLiveAuthorTarget } from "../../authoring";

const GRAPH = "pond/water_graph";
const POOL = `${GRAPH}/pool`;
const SHALLOW = `${GRAPH}/shallow`;
const VENT = `${GRAPH}/vent`;

/** A live world that holds the bundle and one graph with two nodes. */
function liveRows(): Record<string, Record<string, unknown>[]> {
	const node = (localId: string, posX: number) => ({
		nodeId: `${GRAPH}/${localId}`, bundleId: "pond", placeGraphId: GRAPH, localId, substrateId: "pond/water",
		displayName: localId, description: "", posX, posY: 0, posPresent: true, poseElevation: 0, poseElevationPresent: true,
		extentShapeId: "", extentParamsJson: "",
	});
	return {
		mod_bundle: [{ bundleId: "pond", displayName: "Pond", author: "test", version: "1", dependsOn: "" }],
		place_graph_definition: [{
			placeGraphId: GRAPH, bundleId: "pond", substrateId: "pond/water", displayName: "Still Water",
			description: "A quiet pond.", metresPerUnit: 5, bearing: 0, anchorNodeId: POOL, parentGraphId: "",
		}],
		place_node: [node("pool", 0), node("shallow", 1)],
		place_edge: [],
	};
}

function session() {
	const rows = liveRows();
	// Every other table of the world exists and is empty.
	const db = new Proxy({} as Record<string, { iter: () => Record<string, unknown>[] }>, {
		get: (_tables, table) => ({ iter: () => (typeof table === "string" ? (rows[table] ?? []) : []) }),
		has: () => true,
	});
	const target = createLiveAuthorTarget({ db });
	let scratch: string | null = null;
	const tools = createAuthorFacingBoundTools(
		{ target, workspace: { readToml: () => scratch, writeToml: (next) => ((scratch = next), "scratch") } },
		{ host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal },
	);
	const call = async (name: string, params: object) =>
		(await tools.find((tool) => tool.name === name)!.execute(name, params as never)).details as Record<string, unknown>;
	const rowsOf = (kind: string) =>
		scratch === null ? [] : (((inspectManifest(scratch).manifest as Record<string, unknown>)[kind] ?? []) as Record<string, unknown>[]);
	return { target, call, rowsOf };
}

/** The spatial vocabulary a place graph needs, authored into scratch as on a fresh world. */
async function writeVocabulary(call: ReturnType<typeof session>["call"]) {
	for (const [kind, row] of [
		["coordinate_kind_definitions", { coordinate_kind_id: "pond/local", encoding: "GraphLocal" }],
		["substrate_definitions", { substrate_id: "pond/water", coordinate_kind_id: "pond/local" }],
		// The default substrate of author_place; a live graph's own substrate is not taken over.
		["substrate_definitions", { substrate_id: "outdoor", coordinate_kind_id: "pond/local" }],
		["area_shape_definitions", { shape_id: "pond/extent", geometry: "Cube", parameter_schema_json: '{"extent_m":"f32"}' }],
		["pose_component_definitions", { component_id: "elevation", unit: "level_index" }],
	] as const) {
		expect(await call("spellkave_write_rows", { bundle: "pond", kind, rows: [row] }), kind).toMatchObject({ ok: true });
	}
}

const node = (extra: object = {}) => ({
	id: VENT, name: "Warm Vent", x: -1, y: 0, extent_shape_id: "pond/extent", extent_params_json: '{"extent_m": 1.0}', ...extra,
});

describe("place graph authoring against a live target", () => {
	it("reads the graph and its nodes from the live tables", () => {
		const { target } = session();
		expect(target.kind).toBe("live");
		expect(target.lookup("place_graphs")).toMatchObject([{ place_graph_id: GRAPH, anchor_node_id: POOL }]);
		expect(target.lookup("place_nodes").map((row) => row.node_id)).toEqual([POOL, SHALLOW]);
	});

	it("author_place writes a whole graph row, as before, instead of extending the live graph", async () => {
		const { call, rowsOf } = session();
		await writeVocabulary(call);
		const result = await call("spellkave_author_place", { bundle: "pond", nodes: [node()], edges: [] });
		expect(result, JSON.stringify(result)).toMatchObject({ ok: true, place_graph_id: GRAPH });
		expect(result).not.toHaveProperty("extends_target_graph");
		expect(rowsOf("place_graphs")).toMatchObject([{ place_graph_id: GRAPH, anchor_node_id: VENT, elevation_component_id: "elevation" }]);
		expect(rowsOf("place_nodes")).toMatchObject([{ node_id: VENT, substrate_id: "outdoor", pose_elevation_present: true }]);
	});

	it("author_place accepts a node elevation: a live graph is never judged flat", async () => {
		const { call, rowsOf } = session();
		await writeVocabulary(call);
		const result = await call("spellkave_author_place", { bundle: "pond", nodes: [node({ elevation: 2 })], edges: [] });
		expect(result, JSON.stringify(result)).toMatchObject({ ok: true });
		expect(rowsOf("place_nodes")).toMatchObject([{ node_id: VENT, pose_elevation: 2 }]);
	});

	it("author_place refuses an edge to a node that only the live world holds", async () => {
		const { call } = session();
		await writeVocabulary(call);
		await expect(call("spellkave_author_place", { bundle: "pond", nodes: [node()], edges: [[POOL, VENT]] }))
			.rejects.toThrow(/references a node not present in `nodes` —/);
	});

	it("link_places does not look for nodes in the live world", async () => {
		const { call, rowsOf } = session();
		await writeVocabulary(call);
		await expect(call("spellkave_link_places", { bundle: "pond", from: POOL, to: SHALLOW }))
			.rejects.toThrow(/both nodes must already exist in the workspace \(missing pond\/water_graph\/pool\)/);
		expect(rowsOf("place_edges")).toEqual([]);
	});
});
