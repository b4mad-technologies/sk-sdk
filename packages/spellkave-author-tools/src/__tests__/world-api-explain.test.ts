import { answerDocs } from "../authoring.ts";
import { DOCS_LIST_ENVELOPE_CHARS, docsEnvelopeChars } from "../docs-answer.ts";
import { worldApiListAnswer } from "../world-api-list.ts";
// An author asks what a world table, view or reducer means, and what a row
// kind needs. The answers come from the pinned @spellkave/bindings package in
// node_modules (world.docs.json, world.schema.json) and the manifest schema:
// no world, no recording, no model. If this breaks, the explain answer no
// longer matches the contract the SDK is built against.
import { bindTool } from "@spellkave/tool-contracts/runtime";
import { describe, expect, it } from "vitest";
import { loadWorldDocs, loadWorldSchema } from "../bindings-data.ts";
import { explainToolDef } from "../explain-tools.ts";
import { queryToolDef } from "../index.ts";
import { NEAREST_NAME_MAX_LENGTH, nearestNames } from "../nearest-names.ts";
import { WORLD_API_ANSWER_LIMIT, cutAtBreak } from "../world-api-explain.ts";

const context = { workspace: { readToml: () => null, writeToml: () => "unused" } };
const explain = bindTool(explainToolDef, { context, capabilities: {} as never });
const query = bindTool(queryToolDef, { context, capabilities: {} as never });
// The package is read through the one data reader, as the tool reads it.
const docs = (await loadWorldDocs()) as any;
const schema = (await loadWorldSchema()) as any;
const call = async (tool: typeof explain | typeof query, params: Record<string, unknown>) =>
	((await tool.execute("t", params as never)) as { details: Record<string, any> }).details;

describe("spellkave_explain table, view and reducer", () => {
	it.each([
		["table", "world_identity_policy"],
		["view", "hosted_service_identity"],
		["view", "identity_role_rule"],
		["view", "identity_role_connection"],
		["reducer", "r_enable_hosted_identity"],
		["reducer", "r_admit_hosted_service_identity"],
		["reducer", "r_remove_hosted_service_identity"],
		["reducer", "r_set_identity_role_rule"],
		["reducer", "r_remove_identity_role_rule"],
		["reducer", "r_clear_identity_role_connections"],
		["reducer", "r_clear_identity_role_connections_for"],
	] as const)("discovers hosted identity %s %s with its authority or visibility", async (kind, id) => {
		const listing = await call(explain, { kind, prefix: id });
		expect(listing.entries.map((entry: { id: string }) => entry.id)).toContain(id);
		const answer = await call(explain, { kind, id, full: true });
		expect(answer).toMatchObject({ ok: true, kind, id });
		expect(answer.summary).toBeTruthy();
		if (kind === "view") {
			expect(answer.columns.length).toBeGreaterThan(0);
			expect(answer.visibility).toMatch(/operator/i);
			expect(answer.visibility).toMatch(/(other callers(?:, including\s+the assigned world owner,)? receive none|No other caller)/i);
		} else if (kind === "reducer") {
			expect(answer.authority).toMatch(/Only the operator/);
			expect(answer.errors).toContain("IDENTITY-ERROR-001");
		} else expect(answer.columns).toContain("hosted: Bool");
	});

	it("answers a table with its description and columns", async () => {
		const answer = await call(explain, { kind: "table", id: "entity" });
		expect(answer).toEqual({
			ok: true,
			kind: "table",
			id: "entity",
			summary: docs.tables.entity.summary,
			description: docs.tables.entity.description,
			columns: schema.tables.entity.columns,
		});
	});

	it("answers a view with its columns and visibility", async () => {
		const answer = await call(explain, { kind: "view", id: "place_node" });
		expect(answer).toMatchObject({
			ok: true,
			kind: "view",
			description: docs.views.place_node.description,
			columns: schema.views.place_node.columns,
			visibility: (docs.views.place_node as { sections: { Visibility: string } }).sections.Visibility,
		});
	});

	it("answers a reducer with its params, authority and errors, cut to the limit unless full", async () => {
		const entry = docs.reducers.r_manipulate as { description: string; sections: { Authority: string; Errors: string } };
		const full = await call(explain, { kind: "reducer", id: "r_manipulate", full: true });
		expect(full).toEqual({
			ok: true,
			kind: "reducer",
			id: "r_manipulate",
			summary: docs.reducers.r_manipulate.summary,
			params: schema.reducers.r_manipulate.params,
			authority: entry.sections.Authority,
			errors: entry.sections.Errors,
			description: entry.description,
		});
		const cut = await call(explain, { kind: "reducer", id: "r_manipulate" });
		expect(JSON.stringify(cut).length).toBeLessThanOrEqual(WORLD_API_ANSWER_LIMIT);
		expect(cut).toMatchObject({ summary: full.summary, params: full.params, full_chars: JSON.stringify(full).length });
		expect(cut.truncated.length).toBeGreaterThan(0);
		for (const field of ["authority", "errors", "description"]) {
			if (cut.truncated.includes(field)) {
				if (cut[field] !== undefined) expect(full[field].startsWith(cut[field])).toBe(true);
			} else expect(cut[field]).toBe(full[field]);
		}
	});

	it("keeps every table, view and reducer of the pinned package within the limit", async () => {
		for (const kind of ["table", "view", "reducer"] as const)
			for (const id of Object.keys(docs[`${kind}s`])) {
				const answer = await call(explain, { kind, id });
				expect(answer.ok, `${kind} ${id}`).toBe(true);
				expect(JSON.stringify(answer).length, `${kind} ${id}`).toBeLessThanOrEqual(WORLD_API_ANSWER_LIMIT);
				expect(answer.summary, `${kind} ${id}`).toBe(docs[`${kind}s`][id].summary);
			}
	});

	it("cuts long text at a paragraph break, else at a sentence break", () => {
		const text = "One. Two.\n\nThree is longer. Four.";
		expect(cutAtBreak(text, JSON.stringify(text).length)).toBe("One. Two.");
		expect(cutAtBreak(text, JSON.stringify("One. Two.").length - 1)).toBe("One.");
		expect(cutAtBreak(text, 3)).toBe("");
	});

	it("lists near matches for an unknown name and never the catalogue", async () => {
		const answer = await call(explain, { kind: "reducer", id: "manipulate" });
		expect(answer).toMatchObject({ ok: false, kind: "reducer", id: "manipulate" });
		expect(answer.nearest_ids).toContain("r_manipulate");
		expect(answer.nearest_ids.length).toBeLessThanOrEqual(5);
		const nothingLike = await call(explain, { kind: "table", id: "zzzzzzzzzzzz" });
		expect(nothingLike.nearest_ids).toEqual([]);
	});

	it("names the other kind when the name is a view, and marks a private table", async () => {
		expect(await call(explain, { kind: "table", id: "place_node" })).toMatchObject({
			ok: false,
			other_kinds: ["view"],
		});
		const privateTable = Object.entries<any>(schema.tables).find(([, t]) => t.access === "private")![0];
		expect(await call(explain, { kind: "table", id: privateTable })).toMatchObject({ ok: false, public: false });
		const internalReducer = Object.entries<any>(schema.reducers).find(([, r]) => r.visibility === "internal")![0];
		expect(await call(explain, { kind: "reducer", id: internalReducer })).toMatchObject({ ok: false, public: false });
		// A public name the docs lack is not called private.
		expect(await call(explain, { kind: "reducer", id: "r_no_such_reducer" })).not.toHaveProperty("public");
	});

	it("says a procedure asked as a reducer is a procedure", async () => {
		expect(await call(explain, { kind: "reducer", id: "probe_manipulate" })).toMatchObject({
			ok: false,
			other_kinds: ["procedure"],
		});
	});

	it("answers a huge unknown name at once, without suggestions", async () => {
		const started = performance.now();
		const answer = await call(explain, { kind: "table", id: "x".repeat(1_000_000) });
		expect(answer).toMatchObject({ ok: false, nearest_ids: [] });
		expect(performance.now() - started).toBeLessThan(1000);
	});
});

describe("spellkave_query schema", () => {
	it("answers several asked kinds in one call, and only those", async () => {
		const answer = await call(query, { schema: true, kind: "entities, place_nodes,actors" });
		expect(answer).toMatchObject({ shape: "schema", ok: true });
		expect(answer.schemas.map((entry: { kind: string }) => entry.kind)).toEqual(["entities", "place_nodes", "actors"]);
	});

	it("fails when any asked kind is unknown and still answers the known ones", async () => {
		const answer = await call(query, { schema: true, kind: "entities,entitis" });
		expect(answer.ok).toBe(false);
		expect(answer.schemas[0]).toMatchObject({ kind: "entities", found: true });
		expect(answer.schemas[1]).toMatchObject({ kind: "entitis", found: false });
		expect(answer.schemas[1].nearest_kinds).toContain("entities");
	});

	it("keeps the list shape when a comma names one kind twice", async () => {
		const answer = await call(query, { schema: true, kind: "entities,entities" });
		expect(answer).toMatchObject({ shape: "schema", ok: true });
		expect(answer.schemas.map((entry: { kind: string }) => entry.kind)).toEqual(["entities"]);
	});

	it("refuses too many comma-separated kinds", async () => {
		const kind = Array.from({ length: 33 }, () => "entities").join(",");
		await expect(query.execute("t", { schema: true, kind } as never)).rejects.toMatchObject({
			issues: [{ path: "/kind", message: "at most 32 comma-separated kinds" }],
		});
	});

	it("says what a kind needs: required fields and the kinds it references", async () => {
		const answer = await call(query, { schema: true, kind: "entities" });
		expect(answer.required).toEqual(expect.arrayContaining(["entity_key", "place_node_id"]));
		expect(answer.references).toEqual({
			entity_def_id: "entity_definitions",
			owned_by_entity_key: "entities",
			place_node_id: "place_nodes",
		});
	});

	// The complete reference set of the installed schema, reviewed by hand. A new
	// or changed entry must be checked again: a wrong reference is worse than none.
	it("derives exactly the reviewed references for the installed schema", async () => {
		const index = await call(query, { schema: true });
		const found: Record<string, Record<string, string>> = {};
		for (const { kind } of index.kinds as { kind: string }[]) {
			const answer = await call(query, { schema: true, kind });
			if (Object.keys(answer.references ?? {}).length > 0) found[kind] = answer.references;
		}
		expect(found).toEqual({
			"action_definitions": {
				"session_def_id": "session_definitions"
			},
			"actor_capabilities": {
				"actor_entity_key": "entities"
			},
			"actor_equipment_slots": {
				"actor_entity_key": "entities"
			},
			"actor_identities": {
				"entity_key": "entities"
			},
			"actor_spatial_locations": {
				"entity_key": "entities",
				"place_node_id": "place_nodes"
			},
			"affordance_templates": {
				"outcome_template_id": "outcome_templates"
			},
			"autonomy_jobs": {
				"anchor_place_node_id": "place_nodes",
				"subject_entity_key": "entities"
			},
			"combat_grid_blueprints": {
				"edge_affordance_template_id": "affordance_templates"
			},
			"condition_capability_extent_grants": {
				"condition_definition_id": "condition_definitions"
			},
			"condition_definition_tag": {
				"condition_definition_id": "condition_definitions"
			},
			"condition_definitions": {
				"modifier_template_id": "modifier_templates"
			},
			"entities": {
				"entity_def_id": "entity_definitions",
				"owned_by_entity_key": "entities",
				"place_node_id": "place_nodes"
			},
			"entity_containment": {
				"container_entity_key": "entities",
				"entity_key": "entities"
			},
			"entity_definition_equip_modifier": {
				"entity_def_id": "entity_definitions",
				"modifier_template_id": "modifier_templates"
			},
			"entity_definition_initial_capability": {
				"entity_def_id": "entity_definitions"
			},
			"entity_definition_initial_condition": {
				"condition_definition_id": "condition_definitions",
				"entity_def_id": "entity_definitions"
			},
			"entity_definition_initial_containment": {
				"contained_entity_def_id": "entity_definitions",
				"entity_def_id": "entity_definitions"
			},
			"entity_definition_initial_equipment": {
				"entity_def_id": "entity_definitions",
				"equipped_entity_def_id": "entity_definitions"
			},
			"entity_definition_initial_state": {
				"entity_def_id": "entity_definitions"
			},
			"entity_definition_item_dsl_source": {
				"entity_def_id": "entity_definitions"
			},
			"entity_definition_tag": {
				"entity_def_id": "entity_definitions"
			},
			"entity_port_definitions": {
				"entity_def_id": "entity_definitions"
			},
			"entity_resource_bound": {
				"entity_key": "entities",
				"resource_definition_id": "resource_definitions"
			},
			"entity_tag": {
				"entity_key": "entities"
			},
			"location_traces": {
				"location_def_id": "location_definitions"
			},
			"map_layers": {
				"place_graph_id": "place_graphs"
			},
			"modifier_template_tag": {
				"modifier_template_id": "modifier_templates"
			},
			"movement_defaults": {
				"affordance_template_id": "affordance_templates",
				"place_graph_id": "place_graphs"
			},
			"object_state": {
				"entity_key": "entities"
			},
			"outcome_graph_edges": {
				"outcome_graph_id": "outcome_graphs"
			},
			"outcome_graph_nodes": {
				"outcome_graph_id": "outcome_graphs",
				"outcome_template_id": "outcome_templates"
			},
			"outcome_template_tag": {
				"outcome_template_id": "outcome_templates"
			},
			"outcome_templates": {
				"consequence_template_id": "consequence_templates"
			},
			"place_edge_affordance": {
				"affordance_template_id": "affordance_templates"
			},
			"place_edges": {
				"place_graph_id": "place_graphs"
			},
			"place_nodes": {
				"place_graph_id": "place_graphs"
			},
			"resource_definition_tag": {
				"resource_definition_id": "resource_definitions"
			},
			"roll_table_entries": {
				"roll_table_id": "roll_tables"
			},
			"roll_table_entry_tag": {
				"roll_table_entry_id": "roll_table_entries"
			},
			"roll_table_tag": {
				"roll_table_id": "roll_tables"
			},
			"session_definitions": {
				"combat_grid_blueprint_id": "combat_grid_blueprints",
				"turn_scheduler_id": "turn_scheduler"
			},
			"spatial_environment_state": {
				"location_def_id": "location_definitions",
				"place_edge_key": "place_edges",
				"place_node_id": "place_nodes"
			},
			"spatial_niche_attachments": {
				"on_entry_target_entity_key": "entities",
				"place_node_id": "place_nodes"
			},
			"substrate_definitions": {
				"coordinate_kind_id": "coordinate_kind_definitions"
			},
			"target_conditions": {
				"condition_definition_id": "condition_definitions"
			}
		});
	});

	it("leaves out short local names, integer ids and names several kinds share", async () => {
		for (const [kind, field] of [
			["entity_port_definitions", "slot_id"],
			["affordance_template_participants", "role_id"],
			["target_conditions", "target_id"],
			["outcome_graph_nodes", "node_id"],
			["affordance_templates", "capability_id"],
		] as const)
			expect((await call(query, { schema: true, kind })).references, `${kind}.${field}`).not.toHaveProperty(field);
	});

	it("answers an unknown kind with near kinds, not the catalogue", async () => {
		const answer = await call(query, { schema: true, kind: "entity" });
		expect(answer).toMatchObject({ found: false, ok: false, kind: "entity" });
		expect(answer.nearest_kinds).toContain("entities");
		expect(answer.nearest_kinds.length).toBeLessThanOrEqual(5);
		expect(answer).not.toHaveProperty("kinds");
	});
});

describe("nearestNames", () => {
	it("returns at once for a huge name and skips names too far apart in length", () => {
		const names = Array.from({ length: 2000 }, (_, i) => `name_${i}`.repeat(20));
		const started = performance.now();
		expect(nearestNames("y".repeat(NEAREST_NAME_MAX_LENGTH + 1), names)).toEqual([]);
		expect(nearestNames("z".repeat(NEAREST_NAME_MAX_LENGTH), names)).toEqual([]);
		expect(performance.now() - started).toBeLessThan(1000);
	});

	it("ranks by edit distance and keeps far names only when they contain the asked one", () => {
		expect(nearestNames("entity", ["entity_tag", "entities", "zebra", "item_definitions"])).toEqual([
			"entities",
			"entity_tag",
		]);
	});
});

describe("world API discovery and text", () => {
	it.each(["table", "view", "reducer"] as const)("lists every public %s through bounded prefix browsing", async (kind) => {
		const found: string[] = [];
		const visit = async (prefix?: string) => {
			const result = await explain.execute("t", { kind, ...(prefix ? { prefix } : {}) });
			const list = result.details as import("../world-api-list.ts").WorldApiList;
			expect(list).toMatchObject({ ok: true, shape: "list", kind });
			const text = (result.content[0] as { text: string }).text;
			expect(docsEnvelopeChars({ text, details: list })).toBeLessThanOrEqual(DOCS_LIST_ENVELOPE_CHARS);
			expect(list.list_form).not.toBe("count");
			if (list.list_form === "groups") {
				expect(list.groups!.reduce((sum, group) => sum + group.count, list.entries.length)).toBe(list.total);
				expect(text).toContain(`spellkave_explain kind:"${kind}" prefix:`);
				for (const group of list.groups!) {
					expect(group.count).toBeLessThan(list.total);
					expect(await visit(group.prefix)).toBe(group.count);
				}
			}
			for (const entry of list.entries) {
				expect(entry.summary).not.toMatch(/[\n\r|]/);
				expect(entry.summary.length).toBeGreaterThan(0);
				expect(text).toContain(`${entry.id} | ${entry.summary}`);
				found.push(entry.id);
			}
			return list.total;
		};
		await visit();
		expect(found.sort()).toEqual(Object.keys(docs[`${kind}s`]).sort());
	});

	it("renders readable text while preserving the existing single-entry details", async () => {
		const result = await explain.execute("t", { kind: "table", id: "entity" });
		expect((result.content[0] as { text: string }).text).toContain("table entity\nsummary:");
		expect(() => JSON.parse((result.content[0] as { text: string }).text)).toThrow();
		expect(result.details).not.toHaveProperty("shape");
	});

	it("requires ids outside the world API and rejects a prefix with an id", async () => {
		await expect(explain.execute("t", { kind: "role" })).rejects.toMatchObject({ name: "ToolArgumentValidationError" });
		await expect(explain.execute("t", { kind: "table", id: "entity", prefix: "e" })).rejects.toMatchObject({ issues: [{ path: "/prefix" }] });
	});

	it("answers an unmatched prefix as an empty successful list", async () => {
		expect(await call(explain, { kind: "table", prefix: "zzzz" })).toMatchObject({ ok: true, total: 0, entries: [], list_form: "names" });
	});

	it("keeps growing catalogues within the envelope, with summaries after narrowing", () => {
		const catalogue = Object.fromEntries([
			["r_action_", { summary: "A name that is also a prefix." }],
			...Array.from({ length: 5000 }, (_, i) => [`r_action_${String(i).padStart(4, "0")}`, { summary: 'A line\nwith | separators and "quotes". '.repeat(5) }]),
		]);
		const found: string[] = [];
		const visit = (prefix = "") => {
			const answer = worldApiListAnswer("reducer", prefix, catalogue);
			expect(docsEnvelopeChars(answer)).toBeLessThanOrEqual(DOCS_LIST_ENVELOPE_CHARS);
			found.push(...answer.details.entries.map((entry) => entry.id));
			if (answer.details.list_form === "groups") for (const group of answer.details.groups!) {
				expect(group.count).toBeLessThan(answer.details.total);
				visit(group.prefix);
			} else {
				expect(answer.details.list_form).toBe("names");
			}
		};
		visit();
		expect(found.sort()).toEqual(Object.keys(catalogue).sort());
	});
});

describe("docs to explain hints", () => {
	it.each(["entity", "place_node", "r_manipulate"])("points an exact name %s to all its catalogue kinds", (id) => {
		const answer = answerDocs({ query: id });
		for (const kind of ["table", "view", "reducer"] as const) if (Object.hasOwn(docs[`${kind}s`], id)) expect(answer.text).toContain(`spellkave_explain kind:"${kind}" id:"${id}"`);
		expect(answer.details.shape).toBe("hits");
	});
	it("points an unknown doc to list calls without changing its structured fields", () => {
		const answer = answerDocs({ doc: "no-such-doc" });
		expect(answer.text).toContain('spellkave_explain kind:"table", spellkave_explain kind:"view", spellkave_explain kind:"reducer"');
		expect(answer.details).toMatchObject({ shape: "doc", ok: false, error: "unknown_doc", doc: null });
		expect(docsEnvelopeChars(answer)).toBeLessThanOrEqual(DOCS_LIST_ENVELOPE_CHARS);
	});
	it("adds no API hint for a non-exact query or a known doc", () => {
		expect(answerDocs({ query: "what is entity" }).text).not.toContain("World API name:");
		expect(answerDocs({ doc: "first-place" }).text).not.toContain("World API name:");
	});
});
