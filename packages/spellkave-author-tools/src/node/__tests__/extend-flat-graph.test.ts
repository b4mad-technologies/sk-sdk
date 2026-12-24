// embedded-manifest: {"category": "dynamic_authoring_proof", "rationale": "A flat one-graph world as local target shows that author_place and link_places extend its graph without rewriting it."}
// embedded-manifest: {"category": "exact_text_oracle", "rationale": "The literal root is the earlier chapter whose graph row, anchor and bundle header must survive the apply unchanged."}
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import { inspectManifest, memoryWorkspace, validateManifestToml } from "@spellkave/world-manifest";
import { afterEach, expect, it } from "vitest";
import { createAuthorFacingBoundTools } from "../../__tests__/helpers/authoring";
import { createLocalAuthorTarget } from "../authoring/local-target";

// A flat graph: no elevation component, a default extent on the bundle, the Pool as anchor.
const WORLD = `#:schema https://spellkave.dev/schema/world-manifest-1.0.0.json
schema_version = "1.0.0"

[[bundles]]
bundle_id = "pond"
author = "test"
display_name = "Pond"
version = "1.0.0"
depends_on = []
default_extent_shape_id = "pond/extent"
default_extent_params_json = '{"extent_m": 1.0}'

[[coordinate_kind_definitions]]
bundle_id = "pond"
coordinate_kind_id = "pond/local"
encoding = "GraphLocal"

[[substrate_definitions]]
bundle_id = "pond"
substrate_id = "pond/water"
coordinate_kind_id = "pond/local"

[[area_shape_definitions]]
bundle_id = "pond"
shape_id = "pond/extent"
geometry = "Cube"
parameter_schema_json = '{"extent_m":"f32"}'

[[place_graphs]]
bundle_id = "pond"
place_graph_id = "pond/water_graph"
display_name = "Still Water"
substrate_id = "pond/water"
anchor_node_id = "pond/water_graph/pool"

[[place_nodes]]
bundle_id = "pond"
node_id = "pond/water_graph/pool"
local_id = "pool"
place_graph_id = "pond/water_graph"
display_name = "Pool"
substrate_id = "pond/water"
pos_x = 0
pos_y = 0

[[place_nodes]]
bundle_id = "pond"
node_id = "pond/water_graph/shallow"
local_id = "shallow"
place_graph_id = "pond/water_graph"
display_name = "Shallow"
substrate_id = "pond/water"
pos_x = 1
pos_y = 0
`;

const POOL = "pond/water_graph/pool";
const SHALLOW = "pond/water_graph/shallow";
const VENT = "pond/water_graph/vent";

const dirs: string[] = [];
afterEach(() => {
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function session() {
	const dir = mkdtempSync(join(tmpdir(), "spellkave-flat-graph-"));
	dirs.push(dir);
	const root = join(dir, "manifest.toml");
	writeFileSync(root, WORLD);
	expect(validateManifestToml(WORLD).filter((d) => d.severity === "fatal")).toEqual([]);
	const workspace = memoryWorkspace();
	const tools = createAuthorFacingBoundTools({ workspace, target: createLocalAuthorTarget(root) }, {
		host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal,
	});
	const call = async (name: string, params: object) =>
		(await tools.find((tool) => tool.name === name)!.execute(name, params)).details as Record<string, unknown>;
	const rows = (toml: string | null, kind: string) =>
		((inspectManifest(toml ?? "").manifest as Record<string, unknown>)[kind] ?? []) as Record<string, unknown>[];
	return { workspace, call, rows, root };
}

it("adds a node and its edges to a graph of the target without rewriting the graph", async () => {
	const { workspace, call, rows, root } = session();
	const placed = await call("spellkave_author_place", {
		bundle: "pond",
		nodes: [{ id: VENT, name: "Warm Vent", x: -1, y: 0 }],
		edges: [[POOL, VENT], [VENT, POOL]],
	});
	expect(placed, JSON.stringify(placed)).toMatchObject({ ok: true, place_graph_id: "pond/water_graph", extends_target_graph: true });
	const scratch = workspace.readToml();
	expect(rows(scratch, "place_graphs")).toEqual([]);
	expect(rows(scratch, "place_nodes")).toMatchObject([{ node_id: VENT, substrate_id: "pond/water", pos_x: -1, pos_y: 0 }]);
	expect(rows(scratch, "place_nodes")[0]).toMatchObject({ pose_elevation_present: false });
	expect(rows(scratch, "place_edges").map((edge) => edge.edge_key)).toEqual([`${POOL}->${VENT}`, `${VENT}->${POOL}`]);

	// Both nodes of this link are in the target only.
	const linked = await call("spellkave_link_places", { bundle: "pond", from: POOL, to: SHALLOW });
	expect(linked, JSON.stringify(linked)).toMatchObject({ ok: true, edge_keys: [`${POOL}->${SHALLOW}`, `${SHALLOW}->${POOL}`] });

	expect(await call("spellkave_apply_manifest_delta", {})).toMatchObject({ ok: true });
	const applied = readFileSync(root, "utf8");
	expect(validateManifestToml(applied).filter((d) => d.severity === "fatal")).toEqual([]);
	expect(rows(applied, "place_graphs")).toMatchObject([{ anchor_node_id: POOL, display_name: "Still Water" }]);
	expect(rows(applied, "place_graphs")[0]).not.toHaveProperty("elevation_component_id");
	expect(rows(applied, "bundles")).toMatchObject([{ default_extent_shape_id: "pond/extent" }]);
	expect(rows(applied, "place_nodes").map((node) => node.node_id)).toEqual([POOL, SHALLOW, VENT]);
	expect(rows(applied, "place_edges")).toHaveLength(4);
});

it("refuses what it cannot keep: an elevation on a flat graph, an edge or link to an unknown node", async () => {
	const { workspace, call } = session();
	await expect(call("spellkave_author_place", { bundle: "pond", nodes: [{ id: VENT, x: -1, y: 0, elevation: 2 }], edges: [] }))
		.rejects.toThrow(/elevation/);
	await expect(call("spellkave_author_place", { bundle: "pond", nodes: [{ id: VENT, x: -1, y: 0 }], edges: [["pond/water_graph/nowhere", VENT]] }))
		.rejects.toThrow(/references a node/);
	await expect(call("spellkave_link_places", { bundle: "pond", from: POOL, to: "pond/water_graph/nowhere" }))
		.rejects.toThrow(/pond\/water_graph\/nowhere/);
	expect(workspace.readToml()).toBeNull();
});

it("still rewrites the graph when the call names a graph field", async () => {
	const { workspace, call } = session();
	const result = await call("spellkave_author_place", {
		bundle: "pond", substrate: "pond/water", display_name: "Renamed",
		nodes: [{ id: VENT, x: -1, y: 0 }], edges: [],
	});
	// The rewritten graph names the scaffold elevation component, which this world lacks.
	expect(result.ok).toBe(false);
	expect((result.diagnostics as { code: string }[]).map((d) => d.code)).toContain("MF-VAL-415");
	expect(workspace.readToml()).toBeNull();
});
