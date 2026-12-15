import type { ExploreRequest } from "@spellkave/tool-contracts";
import { describe, expect, it } from "vitest";
import { explorationSourceId, explore } from "../exploration";
import { projectExplorationManifest } from "../exploration-manifest";

const marker = "demo.playable";
const body = { entity_key: "demo/hero", name: "Hero", bundle_id: "demo", entity_def_id: "demo/person" };
const actor = { entity_key: "demo/hero", name: "Steering Hero", bundle_id: "demo" };
const tag = { entity_key: "demo/hero", tag: marker, bundle_id: "demo", source: "manifest" };

async function setup(input: Record<string, unknown> = { entities: [body], actors: [actor], entity_tag: [tag] }) {
	const snapshot = await projectExplorationManifest(input, {
		source: "local", source_id: "literal-tag-fixture", world: null, world_instance: null, connection_epoch: "files-v1",
	});
	const sourceId = await explorationSourceId(snapshot.source);
	const port = { snapshot: async () => snapshot };
	return {
		snapshot,
		call: (request: ExploreRequest) => explore(port, { source: "local", source_id: sourceId, ...request }),
	};
}

describe("literal instance tags on admitted actor/body facets", () => {
	it("keeps summary, object search and either explicit kind consistent", async () => {
		const { call } = await setup();
		const summary = await call({ operation: "summary", tags: [marker] });
		expect(summary.summary?.find(row => row.collection === "instances")).toMatchObject({
			total: 1, tag_counts: [{ tag: marker, count: 1 }],
		});
		for (const kind of ["entities", "actors"]) {
			const unfiltered = await call({ operation: "search", kind });
			const tagged = await call({ operation: "search", kind, tags: [marker] });
			expect(tagged.completeness).toBe("complete");
			expect(tagged.items).toEqual(unfiltered.items);
			expect(tagged.items.map(row => row.ref)).toEqual([{ kind, id: "demo/hero", bundle: "demo" }]);
		}
		const objects = await call({ operation: "search", collection: "instances", tags: [marker] });
		expect(objects.items.map(row => row.ref.kind)).toEqual(["entities"]);
		expect(objects.page.total).toMatchObject({ count: 1, unit: "objects" });
		const rows = await call({ operation: "search", collection: "instances", view: "rows", tags: [marker] });
		expect(rows.items.map(row => row.ref.kind).sort()).toEqual(["actors", "entities"]);
		expect((await call({ operation: "summary", view: "rows", tags: [marker] })).summary?.find(row => row.collection === "instances")).toMatchObject({
			total: 3, tag_counts: [{ tag: marker, count: 1 }],
		});
	});
	it("exposes literal tag references from both technical facets", async () => {
		const { call, snapshot } = await setup();
		for (const kind of ["entities", "actors"]) {
			const refs = await call({ operation: "references", ref: { kind, id: body.entity_key, bundle: "demo" } });
			expect(refs.items.map(row => row.ref.kind)).toEqual(["entity_tag"]);
		}
		const tagRow = snapshot.rows.find(row => row.kind === "entity_tag")!;
		const inbound = await call({ operation: "references", direction: "inbound", ref: { kind: "entity_tag", id: tagRow.id, bundle: "demo" } });
		// References retain row identities; actors and entities are distinct facets.
		expect(inbound.items.map(row => row.ref)).toEqual([
			{ kind: "actors", id: body.entity_key, bundle: "demo" },
			{ kind: "entities", id: body.entity_key, bundle: "demo" },
		]);
	});
	it.each(["entities", "actors"])("keeps a standalone %s facet searchable", async kind => {
		const { call } = await setup({ [kind]: [kind === "entities" ? body : actor], entity_tag: [tag] });
		expect((await call({ operation: "search", kind, tags: [marker] })).items).toHaveLength(1);
	});
	it("does not inherit definition tags or share tags with a different body", async () => {
		const { call } = await setup({
			entities: [body, { ...body, entity_key: "demo/other" }], actors: [actor], entity_tag: [tag],
			entity_definitions: [{ entity_def_id: "demo/person", bundle_id: "demo" }],
			entity_definition_tag: [{ entity_def_id: "demo/person", bundle_id: "demo", tag: "demo.definition-only", source: "manifest" }],
		});
		expect((await call({ operation: "search", kind: "entities", tags: [marker] })).items.map(row => row.ref.id)).toEqual([body.entity_key]);
		expect((await call({ operation: "search", collection: "instances", tags: ["demo.definition-only"] })).items).toEqual([]);
		expect((await call({ operation: "search", collection: "definitions", tags: ["demo.definition-only"] })).items.map(row => row.ref.id)).toEqual(["demo/person"]);
	});
	it.each(["cross-bundle", "duplicate-body", "missing-parent"])("does not attach a tag through %s identities", async scenario => {
		const { call } = await setup({
			entities: scenario === "missing-parent" ? [] : scenario === "duplicate-body" ? [body, { ...body, bundle_id: "other" }] : [body],
			actors: scenario === "missing-parent" ? [] : [{ ...actor, bundle_id: scenario === "cross-bundle" ? "other" : "demo" }],
			entity_tag: [tag],
		});
		for (const kind of ["entities", "actors"]) expect((await call({ operation: "search", kind, tags: [marker] })).items).toEqual([]);
		expect((await call({ operation: "summary", tags: [marker] })).summary?.find(row => row.collection === "instances")?.tag_counts).toEqual([{ tag: marker, count: 0 }]);
	});
	it("preserves the places default for a tag-only search", async () => {
		const { call } = await setup();
		expect((await call({ operation: "search", tags: [marker] })).items).toEqual([]);
		expect((await call({ operation: "search", text: "Hero", tags: [marker] })).items).toHaveLength(1);
	});
});
