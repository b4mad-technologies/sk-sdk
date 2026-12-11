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
import { nearestNames } from "../nearest-names.ts";

const context = { workspace: { readToml: () => null, writeToml: () => "unused" } };
const explain = bindTool(explainToolDef, { context, capabilities: {} as never });
const query = bindTool(queryToolDef, { context, capabilities: {} });
// The package is read through the one data reader, as the tool reads it.
const docs = (await loadWorldDocs()) as any;
const schema = (await loadWorldSchema()) as any;
const call = async (tool: typeof explain | typeof query, params: Record<string, unknown>) =>
	((await tool.execute("t", params as never)) as { details: Record<string, any> }).details;

describe("spellkave_explain table, view and reducer", () => {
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

	it("answers a reducer with its params, authority and errors", async () => {
		const answer = await call(explain, { kind: "reducer", id: "r_manipulate" });
		const entry = docs.reducers.r_manipulate as { sections: { Authority: string; Errors: string } };
		expect(answer).toMatchObject({
			ok: true,
			kind: "reducer",
			params: schema.reducers.r_manipulate.params,
			authority: entry.sections.Authority,
			errors: entry.sections.Errors,
		});
		expect(answer.columns).toBeUndefined();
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
	});
});

describe("spellkave_query schema", () => {
	it("answers several asked kinds in one call, and only those", async () => {
		const answer = await call(query, { schema: true, kind: "entities, place_nodes,actors" });
		expect(answer.shape).toBe("schema");
		expect(answer.schemas.map((entry: { kind: string }) => entry.kind)).toEqual(["entities", "place_nodes", "actors"]);
	});

	it("says what a kind needs: required fields and the kinds it references", async () => {
		const answer = await call(query, { schema: true, kind: "entities" });
		expect(answer.required).toEqual(expect.arrayContaining(["entity_key", "place_node_id"]));
		expect(answer.references).toMatchObject({
			place_node_id: "place_nodes",
			entity_def_id: "entity_definitions",
			owned_by_entity_key: "entities",
		});
		expect(answer.references).not.toHaveProperty("bundle_id");
		const affordance = await call(query, { schema: true, kind: "affordance_templates" });
		expect(affordance.references).toMatchObject({
			capability_id: "capability_definitions",
			niche_id: "niche_definitions",
			outcome_template_id: "outcome_templates",
		});
	});

	it("leaves out integer ids and names several kinds share", async () => {
		const conditions = await call(query, { schema: true, kind: "target_conditions" });
		expect(conditions.references).not.toHaveProperty("target_id");
		const nodes = await call(query, { schema: true, kind: "outcome_graph_nodes" });
		expect(nodes.references).not.toHaveProperty("node_id");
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
	it("ranks by edit distance and keeps far names only when they contain the asked one", () => {
		expect(nearestNames("entity", ["entity_tag", "entities", "zebra", "item_definitions"])).toEqual([
			"entities",
			"entity_tag",
		]);
	});
});
