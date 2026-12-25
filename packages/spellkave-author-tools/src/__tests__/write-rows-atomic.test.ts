// embedded-manifest: {"category": "dynamic_authoring_proof", "rationale": "Writes an outcome graph and its root node through write_rows and validates the scratch manifest."}
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import { inspectManifest, memoryWorkspace, validateManifestToml } from "@spellkave/world-manifest";
import { expect, it } from "vitest";
import { createAuthorFacingBoundTools } from "./helpers/authoring";

const WRITE_ROWS = "spellkave_write_rows";

const GRAPH = {
	outcome_graph_id: "pond/bask/graph",
	display_name: "Exposure",
	root_node_id: "pulse",
	max_depth: 1,
	max_draws: 1,
	max_nodes: 1,
};
const NODE = {
	outcome_graph_node_id: "pond/bask/graph/pulse",
	outcome_graph_id: "pond/bask/graph",
	node_id: "pulse",
	terminal: true,
	outcome_template_id: "pond/bask/pulse",
};

function session() {
	const workspace = memoryWorkspace();
	const tools = createAuthorFacingBoundTools({ workspace }, {
		host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal,
	});
	const tool = tools.find(t => t.name === WRITE_ROWS)!;
	const write = async (params: object) =>
		(await tool.execute(WRITE_ROWS, params)).details as {
			ok: boolean; rows_added?: number; rows_replaced?: number; diagnostics?: { code: string; param?: string }[];
		};
	const manifest = () => inspectManifest(workspace.readToml()!).manifest as Record<string, unknown[]>;
	return { workspace, write, manifest };
}

/** The outcome the root node names must exist before the graph does. */
async function writeOutcome(write: ReturnType<typeof session>["write"]) {
	expect(await write({ bundle: "pond", kind: "consequence_templates", rows: [
		{ template_id: "pond/bask/harm", description: "A pulse jolts the cell.", effect_refs_csv: "", traces_json: "[]" },
	] })).toMatchObject({ ok: true });
	expect(await write({ bundle: "pond", kind: "outcome_templates", rows: [
		{ outcome_template_id: "pond/bask/pulse", display_name: "A pulse", outcome_bool: true, consequence_template_id: "pond/bask/harm" },
	] })).toMatchObject({ ok: true });
}

it("refuses a graph without its root node and a node without its graph, saving neither", async () => {
	const { workspace, write } = session();
	await writeOutcome(write);
	const before = workspace.readToml();

	const graphFirst = await write({ bundle: "pond", kind: "outcome_graphs", rows: [GRAPH] });
	expect(graphFirst.ok).toBe(false);
	expect(graphFirst.diagnostics?.map(d => d.code)).toContain("MF-VAL-259");
	expect(workspace.readToml()).toBe(before);

	const nodeFirst = await write({ bundle: "pond", kind: "outcome_graph_nodes", rows: [NODE] });
	expect(nodeFirst.ok).toBe(false);
	expect(nodeFirst.diagnostics?.map(d => d.code)).toContain("MF-VAL-258");
	expect(workspace.readToml()).toBe(before);
});

it("writes a graph and its root node in one call", async () => {
	const { workspace, write, manifest } = session();
	await writeOutcome(write);

	const result = await write({
		bundle: "pond",
		kind: "outcome_graphs",
		rows: [GRAPH],
		also: [{ kind: "outcome_graph_nodes", rows: [NODE] }],
	});
	expect(result).toMatchObject({ ok: true, rows_added: 2 });
	expect(validateManifestToml(workspace.readToml()!).filter(d => d.severity === "fatal")).toEqual([]);
	const graph = manifest().outcome_graphs as Record<string, unknown>[];
	const nodes = manifest().outcome_graph_nodes as Record<string, unknown>[];
	expect(graph).toMatchObject([{ ...GRAPH, bundle_id: "pond" }]);
	// The single root resolves to the node written in the same call.
	expect(nodes.filter(n => n.outcome_graph_id === graph[0]!.outcome_graph_id && n.node_id === graph[0]!.root_node_id))
		.toMatchObject([NODE]);
});

it("saves nothing when one kind of the call is refused, and names the offending row", async () => {
	const { workspace, write } = session();
	await writeOutcome(write);
	const before = workspace.readToml();

	const result = await write({
		bundle: "pond",
		kind: "outcome_graphs",
		rows: [GRAPH],
		also: [{ kind: "outcome_graph_nodes", rows: [{ ...NODE, outcome_graph_id: "pond/other/graph" }] }],
	});
	expect(result.ok).toBe(false);
	expect(result.diagnostics?.map(d => [d.code, d.param])).toEqual(expect.arrayContaining([
		["MF-VAL-259", "rows[0].root_node_id"],
		["MF-VAL-258", "also[0].rows[0].outcome_graph_id"],
	]));
	expect(workspace.readToml()).toBe(before);
});

it("replaces the graph and node on a repeated call instead of adding them again", async () => {
	const { write, manifest } = session();
	await writeOutcome(write);
	const call = { bundle: "pond", kind: "outcome_graphs", rows: [GRAPH], also: [{ kind: "outcome_graph_nodes", rows: [NODE] }] };
	await write(call);
	expect(await write(call)).toMatchObject({ ok: true, rows_replaced: 2, kinds: ["outcome_graphs", "outcome_graph_nodes"] });
	expect(manifest().outcome_graphs).toHaveLength(1);
	expect(manifest().outcome_graph_nodes).toHaveLength(1);
});

it("throws on a kind named twice, an unknown kind and empty rows in also", async () => {
	const { workspace, write } = session();
	await expect(write({ bundle: "pond", kind: "outcome_graphs", rows: [GRAPH], also: [{ kind: "outcome_graphs", rows: [GRAPH] }] }))
		.rejects.toThrow(/named more than once.*`also\[0\]\.kind`/);
	await expect(write({ bundle: "pond", kind: "outcome_graphs", rows: [GRAPH], also: [{ kind: "no_such_kind", rows: [NODE] }] }))
		.rejects.toThrow(/unsupported kind 'no_such_kind'.*`also\[0\]\.kind`/);
	await expect(write({ bundle: "pond", kind: "outcome_graphs", rows: [GRAPH], also: [{ kind: "outcome_graph_nodes", rows: [] }] }))
		.rejects.toThrow(/`also\[0\]\.rows` must include at least one row/);
	expect(workspace.readToml()).toBeNull();
});
