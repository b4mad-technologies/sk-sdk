// embedded-manifest: {"category": "schema_object_oracle", "rationale": "Typed rows show that explore matches search tags on a row's own tags, never on its definition's."}
// What the contract texts of the read tools (spellkave_query with its flat
// fields and `explore`, spellkave_map_graph, spellkave_get, spellkave_describe,
// spellkave_can_i, spellkave_export, spellkave_docs) state about sources,
// answers and refusals, checked on the bound tools. Offline: in-memory
// workspace, stub targets, stub ports and a stub map port.
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import type { NodeToolCapabilities } from "@spellkave/tool-contracts/runtime";
import { createOwnerInstanceRead } from "@spellkave/world-manifest";
import { describe, expect, it } from "vitest";
import type { AuthorTarget } from "../author-target";
import type { AuthorToolContext } from "../authoring";
import type { CanIPort } from "../can-i-tools";
import { explore } from "../exploration";
import { projectExplorationManifest } from "../exploration-manifest";
import { createFileExplorationPort } from "../node/authoring/exploration";
import { createSpatialFixtureBoundTools } from "./helpers/authoring";

const invocation = () => ({ host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal });

type Details = Record<string, unknown>;
type Rows = Record<string, unknown>[];

const unused = (): never => {
	throw new Error("not used by this test");
};

/** Records what the map port is handed; the backdrop stub draws a marker asset. */
function mapCapabilities(seen: { layers?: Rows }, written: { path?: string; text?: string } = {}): NodeToolCapabilities {
	return {
		node: {
			filesystem: {
				exists: unused,
				isFile: unused,
				readText: unused,
				writeText: (path, text) => {
					written.path = path;
					written.text = text;
				},
				ensureDirectory: () => undefined,
				dirname: (path) => path.slice(0, path.lastIndexOf("/")),
				join: (...parts) => parts.join("/"),
				resolve: (...parts) => `/cwd/${parts.join("/")}`,
				moduleDirectory: unused,
			},
			map: {
				writeJpeg: unused,
				mapLayersToBackdrops: (layers) => {
					seen.layers = [...layers];
					return {
						backdrops: layers.map((row) => ({
							graph_id: String(row.place_graph_id),
							scene: "scene",
							module: "",
							asset: "BACKDROP-MARK",
							width_cells: 4,
							height_cells: 4,
							image_origin_cells: [0, 0],
							image_bounds_cells: [[0, 0], [0, 4], [4, 4], [4, 0]],
							rotation_deg: 0,
							state: "aligned",
						})),
						resolved: layers.length,
						skipped: 0,
					};
				},
				backdropAssetDataHref: unused,
				attachSpatialGraphImage: async (result) => result,
				probeAssetDimensions: () => ({ width: 400, height: 400 }),
			},
			telemetry: { createRunEmitter: unused },
		},
	};
}

/** A target of the given kind holding the given rows. */
const target = (kind: "local" | "live", rows: Record<string, Rows>): AuthorTarget => ({
	kind,
	lookup: (rowKind) => rows[rowKind] ?? [],
	resolveRef: () => false,
	applyBatch: async () => {
		throw new Error("read only");
	},
});

function memoryWorkspace(): AuthorToolContext["workspace"] {
	let toml: string | null = null;
	return {
		readToml: () => toml,
		writeToml: (next) => {
			toml = next;
			return "<memory>";
		},
	};
}

/** The scratch workspace is shared when the context names one, so a second setup can read rows a first one wrote. */
function setup(context: Partial<AuthorToolContext> = {}, seen: { layers?: Rows } = {}, written: { path?: string; text?: string } = {}) {
	const workspace = context.workspace ?? memoryWorkspace();
	const tools = createSpatialFixtureBoundTools({ ...context, workspace }, invocation(), mapCapabilities(seen, written));
	const tool = (name: string) => tools.find((candidate) => candidate.name === name)!;
	const call = async (name: string, args: object) => (await tool(name).execute(`call-${name}`, args as never)).details as Details;
	const content = async (name: string, args: object) => await tool(name).execute(`call-${name}`, args as never);
	return { call, content, workspace };
}

const RESOURCE = { bundle: "w", id: "hp", display_name: "Hit Points", min_value: 0, max_value: 10 };
const CAPABILITY = { capability_id: "w/fly", bundle_id: "w", actor_kind: "entity", display_name: "Fly", description: "" };
const AFFORDANCE = {
	template_id: "w/fly/use",
	bundle_id: "w",
	niche_id: "capability:w/fly",
	capability_id: "w/fly",
	display_name: "Use",
	outcome_template_id: "",
};

describe("spellkave_query flat mode reads what its text states", () => {
	it("adds a host's connected world when no target is configured", async () => {
		const db = { resource_definition: { iter: () => [{ resourceDefinitionId: "live/mana", bundleId: "live", valueKind: "int" }] } };
		const s = setup({ db: () => db as never });
		await s.call("spellkave_define_resource", RESOURCE);
		const list = await s.call("spellkave_query", { kind: "resource_definitions" });
		expect(list).toMatchObject({ shape: "list", source: "workspace+live" });
		expect((list.items as { id: string }[]).map((item) => item.id)).toEqual(["live/mana", "w/hp"]);
	});

	it("keeps the scratch row when the live source holds the same key, even with source 'live'", async () => {
		const live = target("live", {
			resource_definitions: [{ resource_definition_id: "w/hp", bundle_id: "other", display_name: "Live HP" }],
		});
		const writer = setup();
		await writer.call("spellkave_define_resource", RESOURCE);
		const s = setup({ target: live, workspace: writer.workspace });
		const list = await s.call("spellkave_query", { kind: "resource_definitions", source: "live" });
		expect(list.items).toEqual([{ id: "w/hp", bundle_id: "w" }]);
		const detail = await s.call("spellkave_query", { kind: "resource_definitions", id: "w/hp", source: "live" });
		expect(detail).toMatchObject({ found: true, source: "workspace", row: { display_name: "Hit Points" } });
	});

	it("labels neither a detail miss nor a schema answer with a source, and ignores bundle with id", async () => {
		const s = setup();
		await s.call("spellkave_define_resource", RESOURCE);
		const miss = await s.call("spellkave_query", { kind: "resource_definitions", id: "w/none" });
		expect(miss).toEqual({ shape: "detail", kind: "resource_definitions", id: "w/none", found: false });
		const schema = await s.call("spellkave_query", { schema: true, kind: "resource_definitions", source: "live" });
		expect(schema).toMatchObject({ shape: "schema", found: true });
		expect(schema).not.toHaveProperty("source");
		const unknown = await s.call("spellkave_query", { schema: true, kind: "no_such_rows" });
		expect(unknown).toMatchObject({ found: false, ok: false });
		const other = await s.call("spellkave_query", { kind: "resource_definitions", id: "w/hp", bundle: "elsewhere" });
		expect(other).toMatchObject({ found: true, source: "workspace" });
	});

	it("searches inbound references only in the source the row came from", async () => {
		const local = target("local", { affordance_templates: [AFFORDANCE], capability_definitions: [CAPABILITY] });
		const fromTarget = setup({ target: local });
		const targetRow = await fromTarget.call("spellkave_query", { kind: "capability_definitions", id: "w/fly" });
		expect(targetRow).toMatchObject({ found: true, source: "local" });
		expect(targetRow.inbound_refs).toContainEqual({ kind: "affordance_templates", id: "w/fly/use", field: "capability_id" });

		const scratch = setup({ target: target("local", { affordance_templates: [AFFORDANCE] }) });
		await scratch.call("spellkave_write_rows", { bundle: "w", kind: "capability_definitions", rows: [CAPABILITY] });
		const scratchRow = await scratch.call("spellkave_query", { kind: "capability_definitions", id: "w/fly" });
		expect(scratchRow).toMatchObject({ found: true, source: "workspace" });
		expect(scratchRow.inbound_refs ?? []).not.toContainEqual(expect.objectContaining({ id: "w/fly/use" }));
	});

	it("throws its failures instead of answering ok false", async () => {
		await expect(setup().call("spellkave_query", { kind: "no_such_kind" })).rejects.toThrow();
		await expect(setup().call("spellkave_query", { id: "x" })).rejects.toThrow();
	});

	it("copies only scalar columns and keeps id and bundle_id in a list", async () => {
		const s = setup();
		await s.call("spellkave_define_resource", RESOURCE);
		const list = await s.call("spellkave_query", { kind: "resource_definitions", fields: ["display_name", "id"] });
		expect(list.items).toEqual([{ id: "w/hp", bundle_id: "w", display_name: "Hit Points" }]);
	});
});

/** The issue messages of a refused call's argument error. */
async function argumentIssues(call: Promise<unknown>): Promise<string> {
	try {
		await call;
	} catch (error) {
		return ((error as { issues?: { message: string }[] }).issues ?? []).map((issue) => issue.message).join("\n");
	}
	throw new Error("the call was not refused");
}

describe("spellkave_query explore reads what its text states", () => {
	it("refuses explore mixed with a flat field", async () => {
		const s = setup();
		expect(await argumentIssues(s.call("spellkave_query", { kind: "resource_definitions", explore: { operation: "summary" } }))).toMatch(
			/explore is exclusive/,
		);
	});

	it("reads the connected world by default and answers unavailable when no reader serves a source", async () => {
		const s = setup();
		for (const source of [undefined, "workspace"] as const) {
			const answer = await s.call("spellkave_query", { explore: { operation: "summary", ...(source ? { source } : {}) } });
			expect(answer).toMatchObject({ ok: false, status: "unavailable", reason: "reader_unavailable", source: { source: source ?? "live" } });
		}
	});

	it("reads only the scratch workspace with source 'workspace', never a configured target", async () => {
		const local = target("local", { resource_definitions: [{ resource_definition_id: "t/mana", bundle_id: "t" }] });
		const writer = setup();
		await writer.call("spellkave_define_resource", RESOURCE);
		const exploration = createFileExplorationPort({ workspace: writer.workspace, workspacePath: "/offline-workspace" });
		const e = setup({ target: local, exploration, workspace: writer.workspace });
		const answer = await e.call("spellkave_query", {
			explore: { operation: "search", source: "workspace", kind: "resource_definitions" },
		});
		const ids = (answer.items as { ref: { id: string } }[]).map((item) => item.ref.id);
		expect(ids).toContain("w/hp");
		expect(ids).not.toContain("t/mana");
	});

	it("matches search tags on a row's own tags, never on its definition's", async () => {
		const snapshot = await projectExplorationManifest(
			{
				entity_definitions: [{ entity_def_id: "chest", display_name: "Chest", bundle_id: "t" }],
				entity_definition_tag: [{ entity_def_id: "chest", tag: "wooden", bundle_id: "t", source: "manifest" }],
				entities: [{ entity_key: "placed", entity_def_id: "chest", place_node_id: "", name: "Chest", bundle_id: "t" }],
			},
			{ source: "local", source_id: "fixture", world: null, world_instance: null, connection_epoch: "files-v1" },
		);
		const port = { snapshot: async () => snapshot };
		const search = (collection: "definitions" | "instances") =>
			explore(port, { operation: "search", source: "local", collection, tags: ["wooden"] });
		expect((await search("definitions")).items.map((item) => item.ref.id)).toEqual(["chest"]);
		expect((await search("instances")).items).toEqual([]);
	});

	it("refuses fields the operation does not take, naming the declared ones", async () => {
		const writer = setup();
		await writer.call("spellkave_define_resource", RESOURCE);
		const e = setup({ workspace: writer.workspace, exploration: createFileExplorationPort({ workspace: writer.workspace, workspacePath: "/offline-workspace" }) });
		expect(await argumentIssues(e.call("spellkave_query", { explore: { operation: "summary", source: "workspace", fields: ["label"] } }))).toMatch(
			/invalid_input/,
		);
		expect(
			await argumentIssues(
				e.call("spellkave_query", { explore: { operation: "search", source: "workspace", kind: "resource_definitions", fields: ["nope"] } }),
			),
		).toMatch(/unsupported_field; valid: .*label/);
	});

	it("returns long field text in parts continued by cursor", async () => {
		const writer = setup();
		await writer.call("spellkave_define_resource", { ...RESOURCE, description: "d".repeat(5000) });
		const e = setup({ workspace: writer.workspace, exploration: createFileExplorationPort({ workspace: writer.workspace, workspacePath: "/offline-workspace" }) });
		const found = await e.call("spellkave_query", { explore: { operation: "search", source: "workspace", kind: "resource_definitions" } });
		const item = (found.items as { ref: Record<string, string> }[])[0]!;
		const source_id = (found.source as { source_id: string }).source_id;
		const first = await e.call("spellkave_query", { explore: { operation: "field", source: "workspace", source_id, ref: item.ref, field: "description" } });
		const page = first.page as { complete: boolean; next_cursor?: string };
		expect(page.complete).toBe(false);
		expect(String((first.items as { fields: Record<string, string> }[])[0]!.fields.description).length).toBeLessThan(5000);
		const rest = await e.call("spellkave_query", {
			explore: { operation: "field", source: "workspace", source_id, ref: item.ref, field: "description", cursor: page.next_cursor },
		});
		expect((rest.page as { complete: boolean }).complete).toBe(true);
	});

	it("refuses text over 256 characters and 'objects' with a kind as argument errors", async () => {
		const workspace = memoryWorkspace();
		const e = setup({ workspace, exploration: createFileExplorationPort({ workspace, workspacePath: "/offline-workspace" }) });
		expect(
			await argumentIssues(e.call("spellkave_query", { explore: { operation: "search", source: "workspace", text: "x".repeat(257) } })),
		).toMatch(/invalid_input/);
		expect(
			await argumentIssues(
				e.call("spellkave_query", { explore: { operation: "search", source: "workspace", kind: "place_nodes", view: "objects" } }),
			),
		).toMatch(/invalid_input/);
	});
});

describe("spellkave_map_graph reads what its text states", () => {
	const NODES = { bundle: "w", nodes: [{ id: "w/g/a", x: 0, y: 0 }, { id: "w/g/b", x: 2, y: 0 }], edges: [["w/g/a", "w/g/b"]] };
	const LAYER = { bundle: "w", place_graph_id: "w/g", asset_module: "maps", asset_path: "maps/hall.png", posture: "cc-by-4.0", source_kind: "first-party" };

	it("takes map layers from the scratch workspace only, whatever source says", async () => {
		const seen: { layers?: Rows } = {};
		const writer = setup();
		await writer.call("spellkave_author_place", NODES);
		await writer.call("spellkave_attach_map_layer", LAYER);
		const local = target("local", { map_layers: [{ map_layer_id: "t/layer", place_graph_id: "w/g", bundle_id: "t" }] });
		const s = setup({ target: local, workspace: writer.workspace }, seen);
		const answer = await s.call("spellkave_map_graph", { source: "local", graph: "w/g" });
		expect(answer).toMatchObject({ source: "workspace+local", places: 2, routes: 1 });
		expect(seen.layers?.map((row) => row.bundle_id)).toEqual(["w"]);
	});

	it("draws backdrops only when graph is set", async () => {
		const seen: { layers?: Rows } = {};
		const s = setup({}, seen);
		await s.call("spellkave_author_place", NODES);
		await s.call("spellkave_attach_map_layer", LAYER);
		const withGraph = await s.call("spellkave_map_graph", { graph: "w/g" });
		expect(seen.layers).toHaveLength(1);
		expect(String(withGraph.svg)).toContain("BACKDROP-MARK");
		const withoutGraph = await s.call("spellkave_map_graph", {});
		expect(withoutGraph.has_layout).toBe(true);
		expect(String(withoutGraph.svg)).not.toContain("BACKDROP-MARK");
	});

	it("draws a graph without positions only when slice 'topology_only' is passed", async () => {
		const node = (node_id: string) => ({ node_id, place_graph_id: "w/h", bundle_id: "w", display_name: node_id, substrate_id: "indoor", pos_present: false });
		const local = target("local", {
			place_graphs: [{ place_graph_id: "w/h", bundle_id: "w", display_name: "Hall", substrate_id: "indoor" }],
			place_nodes: [node("w/h/a"), node("w/h/b")],
			place_edges: [{ edge_key: "w/h/a->w/h/b", from_node_id: "w/h/a", to_node_id: "w/h/b", place_graph_id: "w/h", bundle_id: "w" }],
		});
		const s = setup({ target: local });
		const auto = await s.call("spellkave_map_graph", { graph: "w/h" });
		expect(auto).toMatchObject({ has_layout: false, svg: null });
		expect(await s.call("spellkave_map_graph", { graph: "w/h", slice: "topology_only" })).toMatchObject({ has_layout: true });
	});

	it("lists places with an actor count, not occupant names, in the inventory", async () => {
		const s = setup();
		await s.call("spellkave_author_place", NODES);
		const answer = await s.call("spellkave_map_graph", { output_type: "inventory" });
		expect(String(answer.inventory)).toMatch(/w\/g\/a .*adjacent=\[w\/g\/b\]/);
	});

	it("returns only the requested artifact", async () => {
		const s = setup();
		await s.call("spellkave_author_place", NODES);
		const inventory = await s.call("spellkave_map_graph", { output_type: "inventory" });
		for (const field of ["svg", "utf8", "ascii", "braille", "jpg_path"]) expect(inventory).not.toHaveProperty(field);
		expect(inventory).toMatchObject({ has_layout: true, places: 2, routes: 1, actors: 0, unreachable: [] });
		const ascii = await s.call("spellkave_map_graph", { output_type: "ascii" });
		expect(typeof ascii.ascii).toBe("string");
		expect(ascii).not.toHaveProperty("svg");
	});
});

describe("spellkave_get and spellkave_describe answer as their texts state", () => {
	it("answers not_publisher without an instance reader and reads no workspace", async () => {
		const s = setup();
		await s.call("spellkave_define_resource", RESOURCE);
		expect(await s.call("spellkave_get", { kind: "entities" })).toMatchObject({ ok: false, code: "not_publisher" });
		expect(await s.call("spellkave_describe", { key: "w/hp" })).toMatchObject({ ok: false, code: "not_publisher" });
	});

	it("refuses a kind that is not an instance kind, pointing at spellkave_query with source 'live'", async () => {
		const read = createOwnerInstanceRead({ snapshot: unused, worldTick: () => 1n, readsAsPublisher: true });
		const s = setup({ readInstance: read });
		const answer = await s.call("spellkave_get", { kind: "place_nodes" });
		expect(answer).toMatchObject({ ok: false, code: "usage" });
		expect(String(answer.message)).toContain("spellkave_query and source 'live'");
		expect(String(answer.message)).not.toContain("--");
		for (const kind of ["autonomy_jobs", "spatial_environment_state"]) {
			expect(String((await s.call("spellkave_get", { kind })).message)).toContain("spellkave_query and source 'live'");
		}
		for (const kind of ["pending_autonomy_job", "event_autonomy_job"]) {
			const table = await s.call("spellkave_get", { kind });
			expect(table).toMatchObject({ ok: false, code: "usage" });
			expect(String(table.message)).toContain("is not a manifest row kind; spellkave_query with schema lists");
			expect(String(table.message)).not.toContain("source 'live'");
		}
	});
});

describe("spellkave_can_i sends what its text states", () => {
	function probe() {
		const sent: { actorId?: string; target?: unknown; args?: unknown } = {};
		const port: CanIPort = {
			resolveAuthoredEntity: async (key) => (key === "core/hero" ? "7" : null),
			probe: async (input) => {
				Object.assign(sent, { actorId: input.actorId, target: input.target, args: input.args });
				return { kind: "refused_caller", code: "MF-APPLY-015" };
			},
		};
		return { port, sent };
	}

	it("resolves an authored key for as, passes an object target and args as given, and reports a refused caller", async () => {
		const { port, sent } = probe();
		const s = setup({ canI: port });
		const answer = await s.call("spellkave_can_i", {
			action: "core/cast_mark",
			as: "core/hero",
			target: { kind: "entity", id: "core/mark" },
		});
		expect(sent).toEqual({ actorId: "7", target: { kind: "entity", id: "core/mark" }, args: {} });
		expect(answer).toEqual({ ok: false, cause: "caller lacks frontier.apply_manifest", refusal_code: "MF-APPLY-015" });
	});

	it("maps 'world' and a numeric id, and answers an unknown authored key with key and cause", async () => {
		const { port, sent } = probe();
		const s = setup({ canI: port });
		await s.call("spellkave_can_i", { action: "a", as: "12", target: "world" });
		expect(sent).toMatchObject({ actorId: "12", target: { kind: "world" } });
		await s.call("spellkave_can_i", { action: "a", as: "12", target: "34" });
		expect(sent.target).toEqual({ kind: "entity", id: "34" });
		expect(await s.call("spellkave_can_i", { action: "a", as: "core/nobody", target: "world" })).toEqual({
			ok: false,
			key: "core/nobody",
			cause: "unknown authored entity",
		});
	});

	it("is refused without a reachable world", async () => {
		await expect(setup().call("spellkave_can_i", { action: "a", as: "1", target: "world" })).rejects.toThrow(/no reachable world/);
	});
});

describe("spellkave_export writes what its text states", () => {
	const exportManifest = async () => ({
		bundleId: "w",
		status: "complete",
		rowCount: 1,
		diagnostics: "",
		manifestJson: JSON.stringify({
			schema_version: "1.0.0",
			bundles: [{ bundle_id: "w", display_name: "W", author: "test", version: "1" }],
		}),
	});

	it("refuses without a connection, and with both or neither of out and out_dir, naming the parameters", async () => {
		await expect(setup().call("spellkave_export", { bundle: "w", out: "x.toml" })).rejects.toThrow(/needs a live connection/);
		const s = setup({ exportManifest });
		for (const args of [{ bundle: "w" }, { bundle: "w", out: "x.toml", out_dir: "d" }]) {
			const refusal = s.call("spellkave_export", args);
			await expect(refusal).rejects.toThrow(/exactly one of out \(a file path\) or out_dir/);
			await expect(refusal).rejects.not.toThrow(/--/);
		}
	});

	it("names the out_dir file after actor, else bundle, with '/' and ':' replaced", async () => {
		const written: { path?: string; text?: string } = {};
		const s = setup({ exportManifest }, {}, written);
		const answer = await s.call("spellkave_export", { bundle: "w/x:y", out_dir: "dump" });
		expect(answer).toMatchObject({ ok: true, out_path: "/cwd/dump/w-x-y.toml", row_count: 1, status: "complete" });
		expect(written.path).toBe("/cwd/dump/w-x-y.toml");
	});

	it("answers a failed export with ok false, error and the MF-EXPORT code", async () => {
		const s = setup({ exportManifest: async () => Promise.reject(new Error("MF-EXPORT-011: too large")) });
		expect(await s.call("spellkave_export", { bundle: "w", out: "x.toml" })).toMatchObject({
			ok: false,
			error: "MF-EXPORT-011: too large",
			code: "MF-EXPORT-011",
			out_path: "",
		});
	});
});

describe("spellkave_docs answers as its text states", () => {
	it("ignores section without doc and query when doc is set", async () => {
		const s = setup();
		expect(await s.call("spellkave_docs", { section: "Fact shape" })).toMatchObject({ shape: "index" });
		expect(await s.call("spellkave_docs", { doc: "rule-bench", query: "anything" })).toMatchObject({ shape: "doc", doc: { rel: "rule-bench" } });
	});

	it("returns five hit lines by default and at most ten", async () => {
		const s = setup();
		const text = async (args: object) => {
			const result = await s.content("spellkave_docs", args);
			return result.content[0]?.type === "text" ? result.content[0].text : "";
		};
		const lines = (answer: string) => answer.split("\n").filter((line) => / \| .* \| /.test(line) && !line.startsWith("id |"));
		const five = lines(await text({ query: "place graph" }));
		expect(five).toHaveLength(5);
		expect(lines(await text({ query: "the a world place", limit: 50 })).length).toBe(10);
	});

	it("gives hints in parameter names, never CLI flags or commands", async () => {
		const s = setup();
		for (const doc of ["tool-reference", "dm-oversight"]) {
			const answer = await s.content("spellkave_docs", { doc });
			const text = answer.content[0]?.type === "text" ? answer.content[0].text : "";
			expect((answer.details as { doc: { outline?: boolean } }).doc.outline).toBe(true);
			expect(text).toMatch(/full:true/);
			expect(text).not.toMatch(/--|sk docs/);
		}
	});

	it("lets section and full win over outline, and section return the heading with all its subheadings", async () => {
		const s = setup();
		expect(((await s.call("spellkave_docs", { doc: "dm-oversight", outline: true, full: true })).doc as { outline?: boolean }).outline).toBeUndefined();
		const section = await s.content("spellkave_docs", { doc: "tool-reference", section: "spellkave_query", full: true });
		const body = section.content[0]?.type === "text" ? section.content[0].text : "";
		// The whole entry: every parameter table and its examples, up to the next tool.
		expect(body).toContain("#### `explore`");
		expect(body).toContain("### Example");
		expect(body).not.toContain("## `spellkave_eval`");
	});

	it("cuts a section over 8,000 characters unless full is set", async () => {
		const s = setup();
		const title = "Tool reference — AUTHOR surface";
		const cut = (await s.call("spellkave_docs", { doc: "tool-reference", section: title })).doc as { truncated?: boolean; section_chars?: number };
		expect(cut.truncated).toBe(true);
		expect(cut.section_chars).toBeGreaterThan(8_000);
		const whole = await s.content("spellkave_docs", { doc: "tool-reference", section: title, full: true, outline: true });
		expect((whole.details as { doc: { truncated?: boolean } }).doc.truncated).toBeUndefined();
		expect(whole.content[0]?.type === "text" && whole.content[0].text.length).toBe(cut.section_chars);
	});

	it("takes 'Parent > Heading' for a repeated name", async () => {
		const answer = await setup().content("spellkave_docs", { doc: "tool-reference", section: "spellkave_define_behavior > Example 2" });
		expect((answer.details as { doc: { section: string } }).doc.section).toBe("Example 2");
		expect(answer.content[0]?.type === "text" && answer.content[0].text).toContain("aoe_blast");
	});

	it("answers ok false for an unknown or ambiguous section", async () => {
		const s = setup();
		for (const section of ["no-such-heading-zz", "Example 1"]) {
			expect(await s.call("spellkave_docs", { doc: "tool-reference", section })).toMatchObject({ ok: false, doc: null });
		}
	});

	it("opens the sections the texts point to", async () => {
		const s = setup();
		for (const [doc, section] of [["rule-bench", "Fact shape"], ["tool-reference", "spellkave_query"]] as const) {
			expect(await s.call("spellkave_docs", { doc, section })).toMatchObject({ shape: "doc", doc: { rel: doc } });
		}
		for (const doc of ["can-i", "reading-a-world", "place-graph-occupancy", "onramp"]) {
			expect(await s.call("spellkave_docs", { doc })).toMatchObject({ shape: "doc", doc: { rel: doc } });
		}
	});
});
