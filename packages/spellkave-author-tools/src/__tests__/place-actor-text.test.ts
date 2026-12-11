// What the contract texts of the place and actor tools (spellkave_author_place,
// _bind_edge_affordance, _set_movement_default, _attach_map_layer, _bind_actor,
// _tag_entity, _equip_item, _stow_item, _remove_entity) state about checks,
// repeat calls and answers, checked on the rows the bound tools write.
// Offline: in-memory workspace, optional stub target, stub map port.
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import type { NodeToolCapabilities } from "@spellkave/tool-contracts/runtime";
import { inspectManifest } from "@spellkave/world-manifest";
import { describe, expect, it } from "vitest";
import type { AuthorTarget } from "../author-target";
import type { AuthorToolContext } from "../authoring";
import { createAuthorFacingBoundTools } from "./helpers/authoring";

const invocation = () => ({ host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal });

type Details = {
	ok?: boolean;
	rows_added?: number;
	rows_replaced?: number;
	diagnostics?: { code: string; severity: string }[];
	detail?: string;
	[key: string]: unknown;
};

type Rows = Record<string, unknown>[];

const unused = (): never => {
	throw new Error("not used by this test");
};

/** A map port whose image probe reports a fixed PNG size. */
const capabilities = (size?: { width: number; height: number }): NodeToolCapabilities => ({
	node: {
		filesystem: {
			exists: unused,
			isFile: unused,
			readText: unused,
			writeText: unused,
			ensureDirectory: unused,
			dirname: unused,
			join: unused,
			resolve: unused,
			moduleDirectory: unused,
		},
		map: {
			writeJpeg: unused,
			mapLayersToBackdrops: unused,
			backdropAssetDataHref: unused,
			attachSpatialGraphImage: unused,
			probeAssetDimensions: () => size,
		},
		telemetry: { createRunEmitter: unused },
	},
});

/** A local target holding the given rows, found by lookup and by natural key. */
const target = (rows: Record<string, Rows> = {}, keys: Record<string, string> = {}): AuthorTarget => ({
	kind: "local",
	lookup: (kind) => rows[kind] ?? [],
	resolveRef: (kind, id) => (rows[kind] ?? []).some((row) => row[keys[kind] ?? ""] === id),
	applyBatch: async () => {
		throw new Error("read only");
	},
});

function setup(options: { target?: AuthorTarget; size?: { width: number; height: number } } = {}) {
	let toml: string | null = null;
	const workspace: AuthorToolContext["workspace"] = {
		readToml: () => toml,
		writeToml: (next) => {
			toml = next;
			return "<memory>";
		},
	};
	const tools = createAuthorFacingBoundTools(
		{ workspace, target: options.target },
		invocation(),
		capabilities(options.size),
	);
	const call = async (name: string, args: object) =>
		(await tools.find((tool) => tool.name === name)!.execute(`call-${name}`, args as never)).details as Details;
	const rows = (kind: string) =>
		((toml === null ? {} : (inspectManifest(toml).manifest as Record<string, unknown>))[kind] ?? []) as Rows;
	const codes = (details: Details) => (details.diagnostics ?? []).map((d) => `${d.severity}:${d.code}`);
	return { call, rows, codes, scratch: () => toml };
}

type Setup = ReturnType<typeof setup>;

/** Graph w/g with nodes a and b and edge a->b, plus an actor-provided step template. */
async function graphWithTemplate(s: Setup) {
	await s.call("spellkave_write_rows", {
		bundle: "w",
		kind: "niche_definitions",
		rows: [{ niche_id: "creature", bundle_id: "w", display_name: "Creature", description: "", predicate_source: "", provider: "actor" }],
	});
	await s.call("spellkave_write_rows", {
		bundle: "w",
		kind: "affordance_templates",
		rows: [
			{
				template_id: "w/step",
				bundle_id: "w",
				niche_id: "creature",
				capability_id: "",
				display_name: "Step",
				predicate_bool: true,
				outcome_template_id: "",
				range_m: 0,
				accepts_global_storm: false,
			},
		],
	});
	await s.call("spellkave_author_place", {
		bundle: "w",
		nodes: [{ id: "w/g/a" }, { id: "w/g/b" }],
		edges: [["w/g/a", "w/g/b"], ["w/g/b", "w/g/a"]],
	});
}

describe("spellkave_author_place writes what its text states", () => {
	it("names bundle, place_graph_id, layout and edges, and adds the bundle header", async () => {
		const s = setup();
		const answer = await s.call("spellkave_author_place", {
			bundle: "w",
			nodes: [{ id: "w/g/a", x: 0, y: 0 }, { id: "w/g/b", x: 3, y: 0, elevation: -3 }],
			edges: [["w/g/a", "w/g/b"]],
		});
		expect(answer).toMatchObject({
			ok: true,
			rows_added: 5,
			bundle: "w",
			place_graph_id: "w/g",
			layout: ['w/g/a "A" @ (0, 0, z=0)', 'w/g/b "B" @ (3, 0, z=-3)'],
			edges: ["w/g/a—w/g/b"],
		});
		expect(s.rows("bundles").map((row) => row.bundle_id)).toEqual(["w"]);
	});

	it("lays out every node when any node lacks x or y", async () => {
		const s = setup();
		const answer = await s.call("spellkave_author_place", {
			bundle: "w",
			nodes: [{ id: "w/g/a", x: 50, y: 50 }, { id: "w/g/b" }],
			edges: [],
		});
		expect(answer.layout).toEqual(['w/g/a "A" @ (0, 0, z=0)', 'w/g/b "B" @ (10, 0, z=0)']);
	});

	it("a re-run resets the graph fields it omits and keeps nodes and edges it does not name", async () => {
		const s = setup();
		await s.call("spellkave_author_place", {
			bundle: "w",
			substrate: "indoor",
			display_name: "Hall",
			description: "A hall.",
			bearing: 90,
			metres_per_unit: 2,
			parent_graph_id: "w/outer",
			nodes: [{ id: "w/g/a", description: "Door." }, { id: "w/g/b" }],
			edges: [["w/g/a", "w/g/b"]],
		});
		const again = await s.call("spellkave_author_place", { bundle: "w", nodes: [{ id: "w/g/a" }], edges: [] });
		expect(again).toMatchObject({ ok: true, rows_replaced: 2 });
		const graph = s.rows("place_graphs")[0];
		expect(graph).toMatchObject({ display_name: "G", substrate_id: "outdoor", bearing: 0, metres_per_unit: 1, parent_graph_id: "" });
		expect(graph?.description).toBe("");
		const a = s.rows("place_nodes").find((row) => row.node_id === "w/g/a");
		expect(a).toMatchObject({ substrate_id: "outdoor", description: "" });
		expect(s.rows("place_nodes").map((row) => row.node_id).sort()).toEqual(["w/g/a", "w/g/b"]);
		expect(s.rows("place_edges").map((row) => row.edge_key)).toEqual(["w/g/a->w/g/b"]);
	});

	it("rewriting an edge resets an inherit_movement_default set by spellkave_bind_edge_affordance", async () => {
		const s = setup();
		await graphWithTemplate(s);
		const bound = await s.call("spellkave_bind_edge_affordance", {
			from: "w/g/a",
			to: "w/g/b",
			affordance_template_id: "w/step",
			inherit_movement_default: false,
		});
		expect(bound.ok).toBe(true);
		const edge = () => s.rows("place_edges").find((row) => row.edge_key === "w/g/a->w/g/b");
		expect(edge()).toMatchObject({ inherit_movement_default: false });
		await s.call("spellkave_author_place", {
			bundle: "w",
			nodes: [{ id: "w/g/a" }, { id: "w/g/b" }],
			edges: [["w/g/a", "w/g/b"]],
		});
		expect(edge()).toMatchObject({ inherit_movement_default: true });
		expect(s.rows("place_edge_affordance")).toHaveLength(2);
	});
});

describe("spellkave_bind_edge_affordance writes what its text states", () => {
	it("binds both directions by default, adds no bundle header and names no bundle", async () => {
		const s = setup();
		await graphWithTemplate(s);
		const headers = s.rows("bundles").length;
		const answer = await s.call("spellkave_bind_edge_affordance", { from: "w/g/a", to: "w/g/b", affordance_template_id: "w/step" });
		expect(answer).toMatchObject({
			ok: true,
			rows_added: 2,
			edge_keys: ["w/g/a->w/g/b", "w/g/b->w/g/a"],
			affordance_template_id: "w/step",
			bindings_json: "",
			mode_id: "",
			bidirectional: true,
			inherit_movement_default: null,
		});
		expect(answer).not.toHaveProperty("bundle");
		expect(s.rows("bundles")).toHaveLength(headers);
		expect(s.rows("place_edge_affordance")[0]).toEqual({
			edge_key: "w/g/a->w/g/b",
			affordance_template_id: "w/step",
			bindings_json: "",
			mode_id: "",
		});
	});

	it("refuses a template that does not exist and a missing reverse edge", async () => {
		const s = setup();
		await graphWithTemplate(s);
		await expect(
			s.call("spellkave_bind_edge_affordance", { from: "w/g/a", to: "w/g/b", affordance_template_id: "w/none" }),
		).rejects.toThrow(/`affordance_template_id`/);
		await s.call("spellkave_author_place", {
			bundle: "w",
			nodes: [{ id: "w/h/a" }, { id: "w/h/b" }],
			edges: [["w/h/a", "w/h/b"]],
		});
		await expect(
			s.call("spellkave_bind_edge_affordance", { from: "w/h/a", to: "w/h/b", affordance_template_id: "w/step" }),
		).rejects.toThrow(/edge 'w\/h\/b->w\/h\/a' does not exist/);
	});

	it("accepts an edge found only in the target, but not with inherit_movement_default", async () => {
		const edges = [{ edge_key: "w/g/a->w/g/b" }];
		const templates = [{ template_id: "w/step" }];
		const t = target({ place_edges: edges, affordance_templates: templates }, { place_edges: "edge_key", affordance_templates: "template_id" });
		const s = setup({ target: t });
		const answer = await s.call("spellkave_bind_edge_affordance", {
			from: "w/g/a",
			to: "w/g/b",
			affordance_template_id: "w/step",
			bidirectional: false,
		});
		expect(answer).toMatchObject({ ok: true, rows_added: 1, edge_keys: ["w/g/a->w/g/b"] });
		await expect(
			s.call("spellkave_bind_edge_affordance", {
				from: "w/g/a",
				to: "w/g/b",
				affordance_template_id: "w/step",
				bidirectional: false,
				inherit_movement_default: false,
			}),
		).rejects.toThrow(/`inherit_movement_default`/);
	});
});

describe("spellkave_set_movement_default writes what its text states", () => {
	it("names the row it wrote and replaces the same scope, mode and template on a repeat call", async () => {
		const s = setup();
		await graphWithTemplate(s);
		const first = await s.call("spellkave_set_movement_default", { bundle: "w", affordance_template_id: "w/step", bindings_json: '{"a":1}' });
		expect(first).toMatchObject({ ok: true, bundle: "w", place_graph_id: "", mode_id: "", affordance_template_id: "w/step", bindings_json: '{"a":1}' });
		const again = await s.call("spellkave_set_movement_default", { bundle: "w", affordance_template_id: "w/step" });
		expect(again).toMatchObject({ ok: true, rows_replaced: 1 });
		expect(s.rows("movement_defaults")).toEqual([
			{ bundle_id: "w", place_graph_id: "", mode_id: "", affordance_template_id: "w/step", bindings_json: "" },
		]);
	});
});

describe("spellkave_attach_map_layer writes what its text states", () => {
	const layer = {
		bundle: "w",
		place_graph_id: "w/g",
		asset_module: "maps",
		asset_path: "maps/hall.png",
		posture: "cc-by-4.0",
		source_kind: "first-party",
	};

	it("looks for the graph in the scratch workspace only", async () => {
		const t = target({ place_graphs: [{ place_graph_id: "w/g" }] }, { place_graphs: "place_graph_id" });
		const s = setup({ target: t });
		await expect(s.call("spellkave_attach_map_layer", layer)).rejects.toThrow(/not in workspace/);
	});

	it("fills the image size from the probe, derives cells and names the layer", async () => {
		const s = setup({ size: { width: 1400, height: 700 } });
		await s.call("spellkave_author_place", { bundle: "w", nodes: [{ id: "w/g/a" }], edges: [] });
		const answer = await s.call("spellkave_attach_map_layer", { ...layer, grid_size_px: 140 });
		expect(answer).toMatchObject({
			ok: true,
			bundle: "w",
			map_layer_id: "w/g/backdrop",
			place_graph_id: "w/g",
			asset_module: "maps",
			asset_path: "maps/hall.png",
			image_width_px: 1400,
			image_height_px: 700,
		});
		expect(s.rows("map_layers")[0]).toMatchObject({
			display_name: "G",
			state: "template",
			local_width_cells: 10,
			local_height_cells: 5,
		});
		expect(s.rows("map_layers")[0]?.grid_distance_m).toBeCloseTo(1.524);
	});

	it("a repeat call replaces the layer and adds another provenance attachment; provenance false adds none", async () => {
		const s = setup();
		await s.call("spellkave_author_place", { bundle: "w", nodes: [{ id: "w/g/a" }], edges: [] });
		await s.call("spellkave_attach_map_layer", layer);
		const again = await s.call("spellkave_attach_map_layer", { ...layer, asset_path: "maps/hall2.png" });
		expect(s.rows("map_layers").map((row) => row.asset_path)).toEqual(["maps/hall2.png"]);
		expect(again).toMatchObject({ ok: true, rows_replaced: 1, diagnostics: [] });
		expect(s.rows("metadata_attachments").map((row) => row.namespace)).toEqual(["provenance.source", "provenance.source"]);
		const plain = setup();
		await plain.call("spellkave_author_place", { bundle: "w", nodes: [{ id: "w/g/a" }], edges: [] });
		await plain.call("spellkave_attach_map_layer", { ...layer, provenance: false });
		expect(plain.rows("metadata_attachments")).toEqual([]);
		expect(plain.rows("metadata_namespaces")).toEqual([]);
	});
});

describe("spellkave_bind_actor writes what its text states", () => {
	async function actor(s: Setup) {
		await s.call("spellkave_author_place", { bundle: "w", nodes: [{ id: "w/g/a" }], edges: [] });
		await s.call("spellkave_place", { as: "actor", bundle: "w", kind: "npc", at: "w/g/a", entity_key: "w/hero" });
		await s.call("spellkave_write_rows", {
			bundle: "w",
			kind: "capability_definitions",
			rows: [{ capability_id: "w/walk", bundle_id: "w", actor_kind: "any", display_name: "Walk", description: "" }],
		});
	}

	it("always writes the identity row and keeps earlier grants on a call without capabilities", async () => {
		const s = setup();
		await actor(s);
		const first = await s.call("spellkave_bind_actor", { bundle: "w", entity_key: "w/hero", capabilities: [{ capability_id: "w/walk" }] });
		expect(first).toMatchObject({ ok: true, rows_added: 2, bundle: "w", entity_key: "w/hero" });
		expect(s.rows("actor_identities")).toEqual([{ entity_key: "w/hero", identity: "$sender", role: "primary", bundle_id: "w" }]);
		const again = await s.call("spellkave_bind_actor", { bundle: "w", entity_key: "w/hero", identity: "abc" });
		expect(again).toMatchObject({ ok: true, rows_added: 1, rows_replaced: 1 });
		expect(s.rows("actor_identities")).toEqual([{ entity_key: "w/hero", identity: "abc", role: "primary", bundle_id: "w" }]);
		expect(s.rows("actor_capabilities")).toMatchObject([{ actor_entity_key: "w/hero", capability_id: "w/walk", source: "manifest" }]);
	});

	it("does not look up a capability id; validation refuses an unknown one", async () => {
		const s = setup();
		await actor(s);
		const answer = await s.call("spellkave_bind_actor", { bundle: "w", entity_key: "w/hero", capabilities: [{ capability_id: "w/none" }] });
		expect(answer.ok).toBe(false);
		expect(s.codes(answer)).toEqual(["fatal:MF-VAL-365"]);
	});

	it("accepts an actor found only in the target", async () => {
		const t = target({ actor_spatial_locations: [{ entity_key: "w/hero" }] });
		const s = setup({ target: t });
		const answer = await s.call("spellkave_bind_actor", { bundle: "w", entity_key: "w/hero" });
		expect(answer.entity_key).toBe("w/hero");
	});
});

describe("spellkave_tag_entity writes what its text states", () => {
	async function placed(s: Setup) {
		await s.call("spellkave_author_place", { bundle: "v", nodes: [{ id: "v/g/a" }], edges: [] });
		await s.call("spellkave_place", { as: "entity", bundle: "v", kind: "item", at: "v/g/a", entity_key: "v/lamp", tags: ["v.lit"] });
	}

	it("stamps the call's bundle on another bundle's entity and adds that bundle's header", async () => {
		const s = setup();
		await placed(s);
		const answer = await s.call("spellkave_tag_entity", { bundle: "w", entity_key: "v/lamp", tags: ["w.old"] });
		expect(answer).toMatchObject({ ok: true, rows_added: 2, bundle: "w", entity_key: "v/lamp", mode: "add" });
		expect(s.rows("entity_tag").find((row) => row.tag === "w.old")).toMatchObject({ bundle_id: "w" });
		expect(s.rows("bundles").map((row) => row.bundle_id)).toEqual(["v", "w"]);
	});

	it("add skips a tag already on the entity in any bundle; replace removes every bundle's tags", async () => {
		const s = setup();
		await placed(s);
		expect(await s.call("spellkave_tag_entity", { bundle: "w", entity_key: "v/lamp", tags: ["v.lit"] })).toMatchObject({ rows_added: 1 });
		expect(s.rows("entity_tag").filter((row) => row.tag === "v.lit")).toEqual([expect.objectContaining({ bundle_id: "v" })]);
		const replaced = await s.call("spellkave_tag_entity", { bundle: "w", entity_key: "v/lamp", tags: ["w.new"], mode: "replace" });
		expect(replaced).toMatchObject({ ok: true, rows_replaced: 1 });
		expect(s.rows("entity_tag")).toEqual([expect.objectContaining({ tag: "w.new", bundle_id: "w" })]);
	});

	it("without a target a warning blocks the save; with one it does not", async () => {
		const s = setup();
		await placed(s);
		const blocked = await s.call("spellkave_tag_entity", { bundle: "v", entity_key: "v/lamp", tags: ["flat"] });
		expect(blocked.ok).toBe(false);
		expect(s.codes(blocked)).toContain("warning:MF-VAL-297");
		const withTarget = setup({ target: target() });
		await placed(withTarget);
		const saved = await withTarget.call("spellkave_tag_entity", { bundle: "v", entity_key: "v/lamp", tags: ["flat"] });
		expect(saved).toMatchObject({ ok: true, rows_added: 1 });
	});

	it("an entity found only in a live target passes the check but its tag row fails validation", async () => {
		const live: AuthorTarget = {
			...target({ entities: [{ entity_key: "v/lamp", bundle_id: "v" }], bundles: [{ bundle_id: "core" }, { bundle_id: "v" }] }, { entities: "entity_key", bundles: "bundle_id" }),
			kind: "live",
		};
		const s = setup({ target: live });
		const answer = await s.call("spellkave_tag_entity", { bundle: "v", entity_key: "v/lamp", tags: ["v.lit"] });
		expect(answer.ok).toBe(false);
		expect(s.codes(answer)).toContain("fatal:MF-VAL-242");
		const local = setup({ target: target({ entities: [{ entity_key: "v/lamp", bundle_id: "v", name: "Lamp", kind: "item", place_node_id: "" }] }, { entities: "entity_key" }) });
		const saved = await local.call("spellkave_tag_entity", { bundle: "v", entity_key: "v/lamp", tags: ["v.lit"] });
		expect(saved.ok).toBe(true);
	});
});

describe("spellkave_stow_item and spellkave_equip_item write what their texts state", () => {
	async function hero(s: Setup) {
		await s.call("spellkave_author_place", { bundle: "w", nodes: [{ id: "w/g/a" }], edges: [] });
		await s.call("spellkave_place", { as: "actor", bundle: "w", kind: "npc", at: "w/g/a", entity_key: "w/hero" });
		await s.call("spellkave_place", { as: "entity", bundle: "w", kind: "item", at: "w/g/a", entity_key: "w/sword" });
		await s.call("spellkave_place", { as: "entity", bundle: "w", kind: "item", at: "w/g/a", entity_key: "w/chest" });
	}

	it("stow: a repeat call moves the item; the row has no bundle; no actor is needed with a container", async () => {
		const s = setup();
		await hero(s);
		const answer = await s.call("spellkave_stow_item", { bundle: "w", actor_entity_key: "w/hero", item_entity_key: "w/sword" });
		expect(answer).toMatchObject({ ok: true, bundle: "w", item_entity_key: "w/sword", container_entity_key: "w/hero" });
		const moved = await s.call("spellkave_stow_item", { bundle: "w", item_entity_key: "w/sword", container_entity_key: "w/chest" });
		expect(moved).toMatchObject({ ok: true, rows_replaced: 1 });
		expect(s.rows("entity_containment")).toEqual([
			{ entity_key: "w/sword", container_entity_key: "w/chest", slot_id: "", direction: "" },
		]);
		await expect(s.call("spellkave_stow_item", { bundle: "w", item_entity_key: "w/sword" })).rejects.toThrow(/`container_entity_key`/);
	});

	it("stow copies a target actor into the scratch workspace under the actor's own bundle", async () => {
		const live: AuthorTarget = {
			...target({
				actor_spatial_locations: [{ entity_key: "v/hero", bundle_id: "v", entity_def_id: "v/person", name: "Hero", kind: "player" }],
				bundles: [{ bundle_id: "core" }],
			}, { bundles: "bundle_id" }),
			kind: "live",
		};
		const s = setup({ target: live });
		await s.call("spellkave_author_place", { bundle: "w", nodes: [{ id: "w/g/a" }], edges: [] });
		await s.call("spellkave_place", { as: "entity", bundle: "w", kind: "item", at: "w/g/a", entity_key: "w/sword" });
		const answer = await s.call("spellkave_stow_item", { bundle: "w", actor_entity_key: "v/hero", item_entity_key: "w/sword" });
		expect(answer).toMatchObject({ rows_added: 2 });
		expect(s.rows("entities").find((row) => row.entity_key === "v/hero")).toMatchObject({ bundle_id: "v", kind: "player", place_node_id: "" });
	});

	it("stow accepts an item found only in a live target", async () => {
		const live: AuthorTarget = {
			...target({ entities: [{ entity_key: "v/gem", bundle_id: "v" }], bundles: [{ bundle_id: "core" }, { bundle_id: "v" }] }, { entities: "entity_key", bundles: "bundle_id" }),
			kind: "live",
		};
		const s = setup({ target: live });
		await s.call("spellkave_author_place", { bundle: "w", nodes: [{ id: "w/g/a" }], edges: [] });
		await s.call("spellkave_place", { as: "entity", bundle: "w", kind: "item", at: "w/g/a", entity_key: "w/chest" });
		const answer = await s.call("spellkave_stow_item", { bundle: "w", item_entity_key: "v/gem", container_entity_key: "w/chest" });
		expect(answer).toMatchObject({ ok: true, rows_added: 1, container_entity_key: "w/chest" });
	});

	it("equip: the row has no bundle; a slot held by another item in the target refuses", async () => {
		const s = setup();
		await hero(s);
		await s.call("spellkave_write_rows", { bundle: "w", kind: "equipment_slot_definitions", rows: [{ slot_id: "w/hand", bundle_id: "w", label: "Hand" }] });
		await s.call("spellkave_stow_item", { bundle: "w", actor_entity_key: "w/hero", item_entity_key: "w/sword" });
		const answer = await s.call("spellkave_equip_item", { bundle: "w", actor_entity_key: "w/hero", item_entity_key: "w/sword", slot_id: "w/hand" });
		expect(answer).toMatchObject({ ok: true, bundle: "w", actor_entity_key: "w/hero", item_entity_key: "w/sword", slot_id: "w/hand" });
		expect(s.rows("actor_equipment_slots")).toEqual([{ actor_entity_key: "w/hero", slot_id: "w/hand", item_key: "w/sword" }]);

		const held = target({ actor_equipment_slots: [{ actor_entity_key: "v/hero", slot_id: "w/hand", item_key: "v/axe" }], actor_spatial_locations: [{ entity_key: "v/hero" }], entities: [{ entity_key: "v/knife" }], entity_containment: [{ entity_key: "v/knife", container_entity_key: "v/hero" }] }, { entities: "entity_key" });
		const t = setup({ target: held });
		await expect(
			t.call("spellkave_equip_item", { bundle: "w", actor_entity_key: "v/hero", item_entity_key: "v/knife", slot_id: "w/hand" }),
		).rejects.toThrow(/already occupied by item_key 'v\/axe'/);
	});
});

describe("spellkave_remove_entity", () => {
	it("refuses without a local target, naming no CLI flag", async () => {
		const s = setup();
		const answer = await s.call("spellkave_remove_entity", { entity_key: "w/sword" });
		expect(answer.ok).toBe(false);
		expect(answer.detail).toContain("local target");
		expect(answer.detail).not.toContain("--");
	});
});
