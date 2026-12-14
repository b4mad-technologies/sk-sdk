// embedded-manifest: {"category": "schema_object_oracle", "rationale": "Typed root and scratch rows show which lookups a local target answers and what removal refuses."}
// What the contract texts of the place and actor tools (spellkave_author_place,
// _bind_edge_affordance, _set_movement_default, _attach_map_layer, _bind_actor,
// _tag_entity, _equip_item, _stow_item, _remove_entity) state about checks,
// repeat calls and answers, checked on the rows the bound tools write.
// Offline: in-memory workspace, optional stub target, stub map port.
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import type { NodeToolCapabilities } from "@spellkave/tool-contracts/runtime";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inspectManifest, renderSchemaManifest } from "@spellkave/world-manifest";
import { describe, expect, it } from "vitest";
import type { AuthorTarget } from "../author-target";
import type { AuthorToolContext } from "../authoring";
import { planEntityRemoval, removalValidationDetail, removeEntityFromScratch } from "../remove-entity";
import { createLocalAuthorTarget } from "../node/authoring/local-target.ts";
import { createSpatialFixtureBoundTools } from "./helpers/authoring";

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

/**
 * A live target as the host's live driver answers these kinds: actor_spatial_locations
 * and bundles have live accessors; entities, entity_containment and
 * actor_equipment_slots have none, so it finds nothing for them (checked against the
 * real driver in the host's author-target tests).
 */
const liveTarget = (actors: Rows = []): AuthorTarget => ({
	kind: "live",
	lookup: (kind) => (kind === "actor_spatial_locations" ? actors : kind === "bundles" ? [{ bundle_id: "core" }] : []),
	resolveRef: (kind, id) =>
		kind === "actor_spatial_locations" ? actors.some((row) => row.entity_key === id) : kind === "bundles" && id === "core",
	applyBatch: async () => {
		throw new Error("read only");
	},
});

/** A real local target whose root manifest holds the given rows; call `done` to delete it. */
function localRoot(rows: Record<string, Rows>) {
	const dir = mkdtempSync(join(tmpdir(), "sk-place-actor-"));
	writeFileSync(
		join(dir, "manifest.toml"),
		renderSchemaManifest({
			schema_version: "1.0.0",
			bundles: [{ bundle_id: "v", display_name: "V", author: "test", version: "1", depends_on: [] }],
			...rows,
		} as never),
	);
	return { target: createLocalAuthorTarget(dir), done: () => rmSync(dir, { recursive: true, force: true }) };
}

const rootEntity = (key: string, kind = "item") => ({ entity_key: key, bundle_id: "v", name: key, kind, place_node_id: "" });

function setup(options: { target?: AuthorTarget; size?: { width: number; height: number } } = {}) {
	let toml: string | null = null;
	const workspace: AuthorToolContext["workspace"] = {
		readToml: () => toml,
		writeToml: (next) => {
			toml = next;
			return "<memory>";
		},
	};
	const tools = createSpatialFixtureBoundTools(
		{ workspace, target: options.target },
		invocation(),
		capabilities(options.size),
	);
	const call = async (name: string, args: object) =>
		(await tools.find((tool) => tool.name === name)!.execute(`call-${name}`, args as never)).details as Details;
	const rows = (kind: string) =>
		((toml === null ? {} : (inspectManifest(toml).manifest as Record<string, unknown>))[kind] ?? []) as Rows;
	const codes = (details: Details) => (details.diagnostics ?? []).map((d) => `${d.severity}:${d.code}`);
	const current = () => toml;
	const seed = (seeded: Record<string, unknown>) => {
		toml = renderSchemaManifest({ schema_version: "1.0.0", ...seeded } as never);
	};
	return { call, rows, codes, seed, toml: current };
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

/** A 64-digit login identity ending in `hex`. */
const login = (hex: string) => hex.padStart(64, "0");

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

	it("keeps a given width when no PNG is found", async () => {
		const s = setup();
		await s.call("spellkave_author_place", { bundle: "w", nodes: [{ id: "w/g/a" }], edges: [] });
		const answer = await s.call("spellkave_attach_map_layer", { ...layer, image_width_px: 800 });
		expect(answer).toMatchObject({ ok: true, image_width_px: 800, image_height_px: 0 });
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
		const again = await s.call("spellkave_bind_actor", { bundle: "w", entity_key: "w/hero", identity: login("abc") });
		expect(again).toMatchObject({ ok: true, rows_added: 1, rows_replaced: 1 });
		expect(s.rows("actor_identities")).toEqual([{ entity_key: "w/hero", identity: login("abc"), role: "primary", bundle_id: "w" }]);
		expect(s.rows("actor_capabilities")).toMatchObject([{ actor_entity_key: "w/hero", capability_id: "w/walk", source: "manifest" }]);
	});

	it("a repeated grant with the same capability_id and source replaces it; another source draws WA-CAP-001", async () => {
		const s = setup();
		await actor(s);
		await s.call("spellkave_bind_actor", { bundle: "w", entity_key: "w/hero", capabilities: [{ capability_id: "w/walk" }] });
		const again = await s.call("spellkave_bind_actor", { bundle: "w", entity_key: "w/hero", capabilities: [{ capability_id: "w/walk", visibility: "Local" }] });
		expect(again).toMatchObject({ ok: true, rows_replaced: 2 });
		expect(s.rows("actor_capabilities")).toMatchObject([{ capability_id: "w/walk", source: "manifest", visibility: "Local" }]);
		const other = await s.call("spellkave_bind_actor", { bundle: "w", entity_key: "w/hero", capabilities: [{ capability_id: "w/walk", source: "kit" }] });
		expect(other.ok).toBe(false);
		expect(s.codes(other)).toEqual(["warning:WA-CAP-001"]);
	});

	it("a 'co-pilot' row is added beside the primary; a later 'primary' keeps it and replaces the direct row", async () => {
		const s = setup();
		await actor(s);
		await s.call("spellkave_bind_actor", { bundle: "w", entity_key: "w/hero", provenance: "service" });
		const copilot = await s.call("spellkave_bind_actor", { bundle: "w", entity_key: "w/hero", identity: login("c0"), role: "co-pilot" });
		expect(copilot).toMatchObject({ ok: true, rows_added: 1 });
		expect(copilot.rows_replaced ?? 0).toBe(0);
		expect(s.rows("actor_identities")).toEqual([
			{ entity_key: "w/hero", identity: "$sender", role: "primary", provenance: "service", bundle_id: "w" },
			{ entity_key: "w/hero", identity: login("c0"), role: "co-pilot", bundle_id: "w" },
		]);
		expect(await s.call("spellkave_bind_actor", { bundle: "w", entity_key: "w/hero", identity: login("c0"), role: "co-pilot" })).toMatchObject({ ok: true, rows_replaced: 1 });
		expect(await s.call("spellkave_bind_actor", { bundle: "w", entity_key: "w/hero", identity: login("abc") })).toMatchObject({ ok: true, rows_replaced: 1 });
		expect(s.rows("actor_identities")).toEqual([
			{ entity_key: "w/hero", identity: login("c0"), role: "co-pilot", bundle_id: "w" },
			{ entity_key: "w/hero", identity: login("abc"), role: "primary", bundle_id: "w" },
		]);
	});

	it("a 'co-pilot' call refuses an identity that holds the direct row", async () => {
		const s = setup();
		await actor(s);
		await s.call("spellkave_bind_actor", { bundle: "w", entity_key: "w/hero" });
		await expect(s.call("spellkave_bind_actor", { bundle: "w", entity_key: "w/hero", role: "co-pilot" })).rejects.toThrow(/`identity`/);
		expect(s.rows("actor_identities")).toEqual([{ entity_key: "w/hero", identity: "$sender", role: "primary", bundle_id: "w" }]);
	});

	it("writes `provenance` 'person' for a human login; a co-pilot beside a person primary fails MF-VAL-377", async () => {
		const s = setup();
		await actor(s);
		const person = await s.call("spellkave_bind_actor", { bundle: "w", entity_key: "w/hero", identity: login("ab12"), provenance: "person" });
		expect(person).toMatchObject({ ok: true });
		expect(s.rows("actor_identities")).toEqual([{ entity_key: "w/hero", identity: login("ab12"), role: "primary", provenance: "person", bundle_id: "w" }]);
		const refused = await s.call("spellkave_bind_actor", { bundle: "w", entity_key: "w/hero", identity: login("c0"), role: "co-pilot" });
		expect(refused.ok).toBe(false);
		expect(s.codes(refused)).toContain("fatal:MF-VAL-377");
	});

	it("an authored seat other than 'primary' or 'co-pilot', such as 'summoner', is refused (MF-VAL-397)", async () => {
		const s = setup({ target: target() });
		await actor(s);
		const summoner = await s.call("spellkave_write_rows", {
			bundle: "w",
			kind: "actor_identities",
			rows: [{ bundle_id: "w", entity_key: "w/hero", identity: login("bb02"), role: "summoner" }],
		});
		expect(s.codes(summoner)).toContain("fatal:MF-VAL-397");
	});

	it("writes a hex login in lower case without '0x', compares it so, and keeps a row's provenance when it is omitted", async () => {
		const s = setup();
		await actor(s);
		await s.call("spellkave_bind_actor", { bundle: "w", entity_key: "w/hero", identity: login("abcdef01"), provenance: "person" });
		await expect(
			s.call("spellkave_bind_actor", { bundle: "w", entity_key: "w/hero", identity: `0x${login("ABCDEF01")}`, role: "co-pilot" }),
		).rejects.toThrow(/`identity`/);
		expect(await s.call("spellkave_bind_actor", { bundle: "w", entity_key: "w/hero", identity: login("ABCDEF01") })).toMatchObject({ ok: true, rows_replaced: 1 });
		expect(s.rows("actor_identities")).toEqual([
			{ entity_key: "w/hero", identity: login("abcdef01"), role: "primary", provenance: "person", bundle_id: "w" },
		]);
	});

	it("resolves '$sender' to the live connection's identity when comparing logins", async () => {
		const tools = createSpatialFixtureBoundTools(
			{
				workspace: (() => {
					let toml: string | null = null;
					return { readToml: () => toml, writeToml: (next: string) => { toml = next; return "<memory>"; } };
				})(),
				target: liveTarget([{ entity_key: "w/hero" }]),
				explainDisclosure: { connectedIdentity: login("ab12") },
			},
			invocation(),
			capabilities(),
		);
		const bind = tools.find((tool) => tool.name === "spellkave_bind_actor")!;
		await bind.execute("one", { bundle: "w", entity_key: "w/hero" } as never);
		await expect(bind.execute("two", { bundle: "w", entity_key: "w/hero", identity: login("ab12"), role: "co-pilot" } as never)).rejects.toThrow(/`identity`/);
	});

	it("a co-pilot as the first identity row answers ok with a warning that a live apply needs a Service primary", async () => {
		const s = setup();
		await actor(s);
		const first = await s.call("spellkave_bind_actor", { bundle: "w", entity_key: "w/hero", identity: login("c0"), role: "co-pilot" });
		expect(first).toMatchObject({ ok: true });
		expect(first.warning).toContain("no 'primary' binding of 'w/hero' is in the scratch workspace");
		expect(first.warning).toContain("a live apply refuses a co-pilot without a Service primary, a local apply does not check it");
		await s.call("spellkave_bind_actor", { bundle: "w", entity_key: "w/hero", identity: login("aa"), provenance: "service" });
		const second = await s.call("spellkave_bind_actor", { bundle: "w", entity_key: "w/hero", identity: login("c1"), role: "co-pilot" });
		expect(second.warning).toBeUndefined();
	});

	it("refuses an identity that is not 64 hex digits or '$sender', naming `identity`", async () => {
		const s = setup();
		await actor(s);
		for (const identity of ["1", "0001", "abc", "zz", login("ab").slice(2), "$caller", `0X${login("ab")}x`])
			await expect(s.call("spellkave_bind_actor", { bundle: "w", entity_key: "w/hero", identity })).rejects.toThrow(/`identity`/);
		await s.call("spellkave_bind_actor", { bundle: "w", entity_key: "w/hero", identity: `0X${login("AB")}` });
		expect(s.rows("actor_identities")).toEqual([{ entity_key: "w/hero", identity: login("ab"), role: "primary", bundle_id: "w" }]);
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

	it("an authored warning blocks the save with or without a target", async () => {
		const s = setup();
		await placed(s);
		const blocked = await s.call("spellkave_tag_entity", { bundle: "v", entity_key: "v/lamp", tags: ["flat"] });
		expect(blocked.ok).toBe(false);
		expect(s.codes(blocked)).toContain("warning:MF-VAL-297");
		const withTarget = setup({ target: target() });
		await placed(withTarget);
		const saved = await withTarget.call("spellkave_tag_entity", { bundle: "v", entity_key: "v/lamp", tags: ["flat"] });
		expect(saved).toMatchObject({ ok: false });
		expect(withTarget.codes(saved)).toContain("warning:MF-VAL-297");
	});

	it("finds the entity in a local target's root but not in a live world", async () => {
		const s = setup({ target: liveTarget() });
		await expect(s.call("spellkave_tag_entity", { bundle: "v", entity_key: "v/lamp", tags: ["v.lit"] })).rejects.toThrow(/`entity_key`/);
		const root = localRoot({
			entities: [rootEntity("v/lamp")],
			tag_value_definitions: [{ tag: "v.lit", prefix: "v", bundle_id: "v", description: "Lit" }],
			bundles: [{
				bundle_id: "v", display_name: "V", author: "test", version: "1", depends_on: [],
				tag_prefixes: [{ prefix: "v", target_kind: "tag_value_definitions", natural_key_field: "tag" }],
			}],
		});
		try {
			const local = setup({ target: root.target });
			const saved = await local.call("spellkave_tag_entity", { bundle: "v", entity_key: "v/lamp", tags: ["v.lit"] });
			expect(saved.ok, JSON.stringify(saved)).toBe(true);
		} finally {
			root.done();
		}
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

	/** A live target whose authored actors are the given rows. */
	const liveActors = (actors: Rows): AuthorTarget => ({
		...target({ actor_spatial_locations: actors, bundles: [{ bundle_id: "core" }] }, { bundles: "bundle_id" }),
		kind: "live",
	});
	const liveHero = (key: string) => ({ entity_key: key, bundle_id: "v", entity_def_id: "v/person", name: "Hero", kind: "player" });

	async function sword(s: Setup) {
		await s.call("spellkave_author_place", { bundle: "w", nodes: [{ id: "w/g/a" }], edges: [] });
		await s.call("spellkave_place", { as: "entity", bundle: "w", kind: "item", at: "w/g/a", entity_key: "w/sword" });
	}

	it("stow refers to a live actor by its key and does not copy it into the scratch workspace", async () => {
		const s = setup({ target: liveActors([liveHero("v/hero")]) });
		await sword(s);
		const entitiesBefore = s.rows("entities");
		const answer = await s.call("spellkave_stow_item", { bundle: "w", actor_entity_key: "v/hero", item_entity_key: "w/sword" });
		expect(answer).toMatchObject({ ok: true, rows_added: 1, container_entity_key: "v/hero" });
		expect(s.rows("entities")).toEqual(entitiesBefore);
		expect(s.rows("entities").some((row) => row.entity_key === "v/hero")).toBe(false);
		expect(s.rows("entity_containment")).toEqual([
			{ entity_key: "w/sword", container_entity_key: "v/hero", slot_id: "", direction: "" },
		]);
	});

	it("stow refuses a live actor whose key's first segment is not the bundle it is authored in", async () => {
		const cases: [string, Rows][] = [
			["v/act/hero", [{ ...liveHero("v/act/hero"), bundle_id: "v/act" }]],
			["hero", [liveHero("hero")]],
			["/hero", [{ ...liveHero("/hero"), bundle_id: "" }]],
		];
		for (const [key, actors] of cases) {
			const s = setup({ target: liveActors(actors) });
			await sword(s);
			await expect(
				s.call("spellkave_stow_item", { bundle: "w", actor_entity_key: key, item_entity_key: "w/sword" }),
			).rejects.toThrow(/first segment of the key.*`actor_entity_key`/s);
			expect(s.rows("entity_containment")).toEqual([]);
		}
	});

	it("stow finds a live actor's own bundle among mappings of the same key from other bundles", async () => {
		const s = setup({ target: liveActors([{ ...liveHero("v/hero"), bundle_id: "x" }, liveHero("v/hero")]) });
		await sword(s);
		expect(
			await s.call("spellkave_stow_item", { bundle: "w", actor_entity_key: "v/hero", item_entity_key: "w/sword" }),
		).toMatchObject({ ok: true, container_entity_key: "v/hero" });
		expect(s.rows("entities").some((row) => row.entity_key === "v/hero")).toBe(false);
		expect(s.rows("entity_containment")).toEqual([
			{ entity_key: "w/sword", container_entity_key: "v/hero", slot_id: "", direction: "" },
		]);
	});

	it("stow checks the key that becomes the row's container, not an actor beside container_entity_key", async () => {
		const s = setup({ target: liveActors([liveHero("hero"), liveHero("v/hero")]) });
		await sword(s);
		await s.call("spellkave_place", { as: "entity", bundle: "w", kind: "item", at: "w/g/a", entity_key: "w/chest" });
		expect(
			await s.call("spellkave_stow_item", {
				bundle: "w",
				actor_entity_key: "hero",
				item_entity_key: "w/sword",
				container_entity_key: "w/chest",
			}),
		).toMatchObject({ ok: true, container_entity_key: "w/chest" });
		expect(
			await s.call("spellkave_stow_item", { bundle: "w", item_entity_key: "w/sword", container_entity_key: "v/hero" }),
		).toMatchObject({ ok: true, container_entity_key: "v/hero" });
		expect(s.rows("entities").some((row) => row.entity_key === "v/hero")).toBe(false);
		await expect(
			s.call("spellkave_stow_item", { bundle: "w", item_entity_key: "w/sword", container_entity_key: "hero" }),
		).rejects.toThrow(/first segment of the key.*`container_entity_key`/s);
	});

	it("an anonymous placement skips keys of actors the active target shows, and numbers from the scratch when it cannot read them", async () => {
		const s = setup({ target: liveActors([{ ...liveHero("w/npc_1"), bundle_id: "w", kind: "npc" }]) });
		await s.call("spellkave_author_place", { bundle: "w", nodes: [{ id: "w/g/a" }], edges: [] });
		const placed = await s.call("spellkave_place", { as: "actor", bundle: "w", kind: "npc", at: "w/g/a" });
		expect(placed.entity_keys).toEqual(["w/npc_2"]);

		const base = liveActors([]);
		const unreadable: AuthorTarget = {
			...base,
			lookup: (kind, filter) => {
				if (kind === "actor_spatial_locations") throw new Error("reader_unavailable: authored mapping coverage missing");
				return base.lookup(kind, filter);
			},
		};
		const u = setup({ target: unreadable });
		await u.call("spellkave_author_place", { bundle: "w", nodes: [{ id: "w/g/a" }], edges: [] });
		await u.call("spellkave_place", { as: "actor", bundle: "w", kind: "npc", at: "w/g/a", entity_key: "w/npc_1" });
		const fallback = await u.call("spellkave_place", { as: "actor", bundle: "w", kind: "npc", at: "w/g/a" });
		expect(fallback).toMatchObject({ ok: true, entity_keys: ["w/npc_2"] });
	});

	it("an anonymous placement does not count past an ordinal too large to add one to", async () => {
		const s = setup({ target: liveActors([{ ...liveHero("w/npc_9007199254740992"), bundle_id: "w", kind: "npc" }]) });
		await s.call("spellkave_author_place", { bundle: "w", nodes: [{ id: "w/g/a" }], edges: [] });
		await s.call("spellkave_place", { as: "actor", bundle: "w", kind: "npc", at: "w/g/a", entity_key: "w/npc_9007199254740993" });
		const placed = await s.call("spellkave_place", { as: "actor", bundle: "w", kind: "npc", at: "w/g/a", count: 2 });
		expect(placed.entity_keys).toEqual(["w/npc_1", "w/npc_2"]);
	});

	it("stow refuses an actor found neither in the scratch workspace nor in the target", async () => {
		const s = setup({ target: liveActors([]) });
		await sword(s);
		await expect(
			s.call("spellkave_stow_item", { bundle: "w", actor_entity_key: "v/ghost", item_entity_key: "w/sword" }),
		).rejects.toThrow(/`actor_entity_key`/);
		expect(s.rows("entity_containment")).toEqual([]);
	});

	it("stow refuses an item found only in a live world", async () => {
		const s = setup({ target: liveTarget() });
		await s.call("spellkave_author_place", { bundle: "w", nodes: [{ id: "w/g/a" }], edges: [] });
		await s.call("spellkave_place", { as: "entity", bundle: "w", kind: "item", at: "w/g/a", entity_key: "w/chest" });
		await expect(
			s.call("spellkave_stow_item", { bundle: "w", item_entity_key: "v/gem", container_entity_key: "w/chest" }),
		).rejects.toThrow(/`item_entity_key`/);
	});

	it("stow refers to any entity a local target shows under any key: root, include fragment or dependency", async () => {
		const dir = mkdtempSync(join(tmpdir(), "sk-stow-local-"));
		const rows = (bundle: string, keys: [string, string][]) => ({
			entities: keys.map(([key, kind]) => ({ entity_key: key, bundle_id: bundle, name: key, kind, place_node_id: "" })),
			actor_spatial_locations: keys
				.filter(([, kind]) => kind === "npc")
				.map(([key]) => ({ entity_key: key, bundle_id: bundle, place_node_id: "", selection_path: `manifest:${key}` })),
		});
		const manifest = (bundle: string, dependsOn: string[], keys: [string, string][]) =>
			renderSchemaManifest({
				schema_version: "1.0.0",
				bundles: [{ bundle_id: bundle, display_name: bundle, author: "test", version: "1", depends_on: dependsOn }],
				...rows(bundle, keys),
			} as never);
		try {
			for (const name of ["w", "v"]) mkdirSync(join(dir, name));
			writeFileSync(
				join(dir, "w", "manifest.toml"),
				`${manifest("w", ["v"], [["hero", "npc"], ["w/gem", "item"]])}\n[[include]]\npath = "chests.inc.toml"\n`,
			);
			writeFileSync(
				join(dir, "w", "chests.inc.toml"),
				renderSchemaManifest({ schema_version: "1.0.0", ...rows("w", [["chest", "item"]]) } as never).replace(
					/^schema_version[^\n]*\n/gm,
					"",
				),
			);
			writeFileSync(join(dir, "v", "manifest.toml"), manifest("v", [], [["guard", "npc"]]));
			const local = setup({ target: createLocalAuthorTarget(join(dir, "w")) });
			for (const [param, key] of [
				["actor_entity_key", "hero"],
				["container_entity_key", "chest"],
				["actor_entity_key", "guard"],
			] as const) {
				expect(
					await local.call("spellkave_stow_item", { bundle: "w", [param]: key, item_entity_key: "w/gem" }),
				).toMatchObject({ ok: true, container_entity_key: key });
			}
			expect(local.rows("entities")).toEqual([]);
			expect(local.rows("entity_containment")).toEqual([
				{ entity_key: "w/gem", container_entity_key: "guard", slot_id: "", direction: "" },
			]);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	it("equip reads containment and occupied slots from a local target's root, not from a live world", async () => {
		const root = localRoot({
			entities: [rootEntity("v/hero", "npc"), rootEntity("v/knife"), rootEntity("v/axe")],
			actor_spatial_locations: [{ entity_key: "v/hero", bundle_id: "v", place_node_id: "", selection_path: "manifest:v/hero" }],
			entity_containment: [{ entity_key: "v/knife", container_entity_key: "v/hero", slot_id: "", direction: "" }],
			actor_equipment_slots: [{ actor_entity_key: "v/hero", slot_id: "v/hand", item_key: "v/axe" }],
		});
		try {
			const local = setup({ target: root.target });
			await expect(
				local.call("spellkave_equip_item", { bundle: "v", actor_entity_key: "v/hero", item_entity_key: "v/knife", slot_id: "v/hand" }),
			).rejects.toThrow(/already occupied by item_key 'v\/axe'/);
		} finally {
			root.done();
		}
		const live = setup({ target: liveTarget([{ entity_key: "v/hero", bundle_id: "v", entity_def_id: "v/person", name: "Hero", kind: "npc" }]) });
		await live.call("spellkave_author_place", { bundle: "w", nodes: [{ id: "w/g/a" }], edges: [] });
		await live.call("spellkave_place", { as: "entity", bundle: "w", kind: "item", at: "w/g/a", entity_key: "w/knife" });
		await expect(
			live.call("spellkave_equip_item", { bundle: "w", actor_entity_key: "v/hero", item_entity_key: "w/knife", slot_id: "v/hand" }),
		).rejects.toThrow(/is not contained by actor_entity_key/);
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
	async function staged(s: Setup) {
		await s.call("spellkave_author_place", { bundle: "w", nodes: [{ id: "w/g/a" }], edges: [] });
		await s.call("spellkave_place", { as: "actor", bundle: "w", kind: "npc", at: "w/g/a", entity_key: "w/hero" });
		await s.call("spellkave_place", { as: "entity", bundle: "w", kind: "item", at: "w/g/a", entity_key: "w/sword" });
		await s.call("spellkave_write_rows", {
			bundle: "w",
			kind: "capability_definitions",
			rows: [{ capability_id: "w/walk", bundle_id: "w", actor_kind: "any", display_name: "Walk", description: "" }],
		});
		await s.call("spellkave_write_rows", { bundle: "w", kind: "equipment_slot_definitions", rows: [{ slot_id: "w/hand", bundle_id: "w", label: "Hand" }] });
		expect(await s.call("spellkave_bind_actor", { bundle: "w", entity_key: "w/hero", capabilities: [{ capability_id: "w/walk" }] })).toMatchObject({ ok: true });
		expect(await s.call("spellkave_tag_entity", { bundle: "w", entity_key: "w/hero", tags: ["w.brave"] })).toMatchObject({ ok: true });
		expect(await s.call("spellkave_stow_item", { bundle: "w", actor_entity_key: "w/hero", item_entity_key: "w/sword" })).toMatchObject({ ok: true });
		expect(await s.call("spellkave_equip_item", { bundle: "w", actor_entity_key: "w/hero", item_entity_key: "w/sword", slot_id: "w/hand" })).toMatchObject({ ok: true });
	}

	it.each([
		["no target", undefined],
		["a live target", liveTarget()],
	] as const)("with %s removes scratch rows the place, bind, tag, stow and equip tools wrote", async (_, t) => {
		const s = setup({ target: t });
		await staged(s);
		const actor = await s.call("spellkave_remove_entity", { entity_key: "w/hero" });
		expect(actor).toMatchObject({ ok: false, target: "scratch", sent: false });
		expect(actor.detail).toContain("surviving entity_containment row");
		const sword = await s.call("spellkave_remove_entity", { entity_key: "w/sword" });
		expect(sword).toMatchObject({
			ok: true,
			target: "scratch",
			sent: false,
			removed: { root: {}, workspace: { entities: 1, entity_containment: 1, actor_equipment_slots: 1 } },
		});
		const hero = await s.call("spellkave_remove_entity", { entity_key: "w/hero" });
		expect(hero).toMatchObject({
			ok: true,
			removed: {
				root: {},
				workspace: { entities: 1, actors: 1, actor_spatial_locations: 1, actor_identities: 1, actor_capabilities: 1, entity_tag: 1 },
			},
		});
		for (const kind of ["entities", "actors", "actor_spatial_locations", "actor_identities", "actor_capabilities", "entity_tag", "entity_containment", "actor_equipment_slots"])
			expect(s.rows(kind)).toEqual([]);
		expect(s.rows("capability_definitions")).toHaveLength(1);
		expect(s.rows("place_nodes")).toHaveLength(1);
	});

	it.each([
		["no target", () => ({ target: undefined, done: () => {} }), "in the scratch workspace"],
		["a local target", () => localRoot({ entities: [rootEntity("v/torch")] }), "in the local target or the scratch workspace"],
	] as const)("an unknown key with %s deletes nothing and answers ok false", async (_, make, where) => {
		const root = make();
		try {
			const s = setup({ target: root.target });
			const answer = await s.call("spellkave_remove_entity", { entity_key: "v/torhc" });
			expect(answer).toMatchObject({ ok: false, removed: { root: {}, workspace: {} } });
			expect(answer.detail).toContain(`no rows name entity_key 'v/torhc' ${where}; nothing was removed`);
		} finally {
			root.done();
		}
	});

	/** A valid scratch: actor w/npc bound by a role binding whose `subject` is its key. */
	async function boundNpc(s: Setup) {
		await s.call("spellkave_author_place", { bundle: "w", nodes: [{ id: "w/g/a" }], edges: [] });
		await s.call("spellkave_place", { as: "actor", bundle: "w", kind: "npc", at: "w/g/a", entity_key: "w/npc" });
		await s.call("spellkave_place", { as: "actor", bundle: "w", kind: "npc", at: "w/g/a", entity_key: "w/npc2" });
		await s.call("spellkave_write_rows", {
			bundle: "w",
			kind: "role_definitions",
			rows: [{ role_id: "w/warden", bundle_id: "w", display_name: "Warden", description: "", capability_ids: [] }],
		});
		const bound = await s.call("spellkave_write_rows", {
			bundle: "w",
			kind: "role_bindings",
			rows: [{ binding_id: "w/b", bundle_id: "w", description: "", role_id: "w/warden", subject: "w/npc", extent_kind_ref: "bundle", extent_ref: "w" }],
		});
		expect(bound.ok, JSON.stringify(bound)).toBe(true);
	}

	it("refuses an entity another row names in a field the key scan reads, and persists nothing", async () => {
		const s = setup({ target: target() });
		await boundNpc(s);
		const before = s.rows("entities");
		const refused = await s.call("spellkave_remove_entity", { entity_key: "w/npc" });
		expect(refused).toMatchObject({ ok: false });
		expect(refused.detail).toContain("surviving role_bindings row 'w/b' refers to it through 'subject'");
		expect(s.rows("entities")).toEqual(before);
		expect(s.rows("role_bindings")).toHaveLength(1);
		// A key that is a prefix of another is not a reference to it.
		const sibling = await s.call("spellkave_remove_entity", { entity_key: "w/npc2" });
		expect(sibling).toMatchObject({ ok: true, removed: { workspace: { entities: 1, actors: 1, actor_spatial_locations: 1 } } });
		expect(s.rows("entities").map((row) => row.entity_key)).toEqual(["w/npc"]);
		expect(s.rows("role_bindings")).toHaveLength(1);
		const valid = await s.call("spellkave_tag_entity", { bundle: "w", entity_key: "w/npc", tags: ["w.calm"] });
		expect(valid, JSON.stringify(valid)).toMatchObject({ ok: false });
		expect(s.codes(valid)).toContain("warning:MF-VAL-379");
	});

	it("each entry of the reference table refuses; free text and a same-named capability do not", () => {
		const entities = [{ entity_key: "w/hero" }, { entity_key: "w/hero2" }];
		const plan = (rows: Record<string, unknown>) => planEntityRemoval({ entities, ...rows }, "w/hero");
		expect(plan({ role_bindings: [{ binding_id: "w/b", subject: "w/hero" }] }).detail).toContain(
			"surviving role_bindings row 'w/b' refers to it through 'subject'",
		);
		// The duties attachment as the NPC/DM compiler emits it: a bundle-targeted row whose
		// document is canonical JSON in `payload_json`.
		const duties = (initiative: Record<string, unknown>) => ({
			metadata_attachments: [
				{
					bundle_id: "w",
					target_kind: "bundle",
					target_ref: "w",
					namespace: "npc/dm/duties/v1",
					payload_json: JSON.stringify({ watches: { initiative: { mode: "legacy", hostile_actor_keys: [], ...initiative } } }),
					source: "manifest",
				},
			],
		});
		expect(plan(duties({ hostile_actor_keys: ["w/hero"] })).detail).toContain("hostile_actor_keys / on_sight.actor_keys");
		expect(plan(duties({ hostile_actor_keys: ["w/hero2"], on_sight: { actor_keys: ["w/hero"] } })).detail).toContain(
			"hostile_actor_keys / on_sight.actor_keys",
		);
		expect(
			plan({ consequence_frame_writes: [{ template_id: "w/t", ordinal: 0, frame_write: { InsertItem: { destination: { MachinePort: { machine_port_ref: "machine_port_key:w/hero" } } } } }] }).detail,
		).toContain("machine_port_key:<entity_key>");
		expect(plan({ entity_containment: [{ entity_key: "w/coin", container_entity_key: "w/hero" }] }).detail).toContain("container_entity_key");
		for (const rows of [
			{ metadata_attachments: [{ target_kind: "place", target_ref: "w/g", namespace: "w.note", value: "See w/hero here" }] },
			{ role_definitions: [{ role_id: "w/r", capability_ids: ["w/hero"] }] },
			{ capability_definitions: [{ capability_id: "w/hero" }] },
			duties({ hostile_actor_keys: ["w/hero2"] }),
			{ metadata_attachments: [{ namespace: "w.notes", payload_json: JSON.stringify({ watches: { initiative: { hostile_actor_keys: ["w/hero"] } } }) }] },
			{ consequence_frame_writes: [{ template_id: "w/t", ordinal: 0, frame_write: { InsertItem: { destination: { MachinePort: { machine_port_ref: "machine_port_key:w/hero2" } } } } }] },
		])
			expect(plan(rows)).toMatchObject({ removed: { entities: 1 } });
		// A 64-hex subject is a login identity, even when an entity has the same key.
		const hexKey = login("ab");
		expect(planEntityRemoval({ entities: [{ entity_key: hexKey }], role_bindings: [{ binding_id: "w/b", subject: hexKey }] }, hexKey)).toMatchObject({
			removed: { entities: 1 },
		});
		expect(planEntityRemoval({ entities }, "")).toMatchObject({ removed: {}, detail: expect.stringContaining("empty") });
	});

	it("validates the planned scratch before persisting and refuses a removal that adds a fatal", async () => {
		const s = setup({ target: target() });
		await boundNpc(s);
		let toml = "";
		await s.call("spellkave_tag_entity", { bundle: "w", entity_key: "w/npc", tags: ["w.calm"] });
		const workspace = { readToml: () => s.toml(), writeToml: (next: string) => { toml = next; return "x"; } };
		// A planner that misses the binding leaves a dangling subject: validation catches it.
		const blind = (manifest: Record<string, unknown>, key: string) => {
			const plan = planEntityRemoval({ ...manifest, role_bindings: [] }, key);
			return { ...plan, manifest: { ...plan.manifest, role_bindings: manifest.role_bindings } };
		};
		const detail = removalValidationDetail("w/npc", workspace, undefined, blind);
		expect(detail).toContain("would fail validation without it; nothing was removed");
		expect(detail).toContain("MF-VAL-370");
		expect(toml).toBe("");
		expect(removalValidationDetail("w/npc2", workspace, undefined)).toBeUndefined();
	});

	it("restores the scratch when its writer saves part of the text and fails", () => {
		let scratch = renderSchemaManifest({
			schema_version: "1.0.0",
			entities: [rootEntity("v/torch")],
			entity_tag: [{ entity_key: "v/torch", tag: "v.lit", bundle_id: "v" }],
		} as never);
		const original = scratch;
		let writes = 0;
		const truncating = (failRestore: boolean) => ({
			readToml: () => scratch,
			writeToml: (next: string) => {
				writes++;
				if (writes === 1 || failRestore) {
					scratch = next.slice(0, 20);
					throw new Error("disk full");
				}
				scratch = next;
				return "x";
			},
		});
		expect(removeEntityFromScratch("v/torch", truncating(false))).toEqual({
			ok: false,
			detail: "scratch write failed: Error: disk full; the previous scratch was restored",
		});
		expect(scratch).toBe(original);
		writes = 0;
		expect(removeEntityFromScratch("v/torch", truncating(true)).detail).toContain(
			"restoring the previous scratch also failed: Error: disk full",
		);
	});

	it("refuses dependent rows without an entities row, and a scratch workspace with include rows", async () => {
		const root = localRoot({});
		try {
			const s = setup({ target: root.target });
			s.seed({ entity_tag: [{ entity_key: "v/ghost", tag: "v.x", bundle_id: "v" }] });
			const ghost = await s.call("spellkave_remove_entity", { entity_key: "v/ghost" });
			expect(ghost).toMatchObject({ ok: false });
			expect(ghost.detail).toContain("is not authored in the root or scratch");
			s.seed({ include: [{ path: "more.toml" }] });
			const flat = await s.call("spellkave_remove_entity", { entity_key: "v/ghost" });
			expect(flat).toMatchObject({ ok: false });
			expect(flat.detail).toContain("requires a flat scratch");
		} finally {
			root.done();
		}
	});
});
