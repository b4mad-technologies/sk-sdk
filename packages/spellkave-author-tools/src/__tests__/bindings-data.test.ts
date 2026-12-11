// Author tools read the pinned @spellkave/bindings package for its data files
// only: API descriptions and schema contract in any host, shipped docs in
// Node. This reads the package installed in node_modules; no world, no
// network. If it breaks, the pin lost a data export the tools depend on.
import { describe, expect, it } from "vitest";
import { loadWorldDocs, loadWorldSchema } from "../bindings-data.ts";

describe("bindings data reader", () => {
	it("loads the API descriptions and the schema contract once", async () => {
		const docs = await loadWorldDocs();
		expect(await loadWorldDocs()).toBe(docs);
		expect(Object.keys(docs)).toEqual(expect.arrayContaining(["tables", "views", "reducers", "procedures"]));
		expect(docs.reducers.r_manipulate?.sections).toHaveProperty("Authority");
		const schema = await loadWorldSchema();
		expect(await loadWorldSchema()).toBe(schema);
		expect(schema.reducers.r_manipulate?.params?.length).toBeGreaterThan(0);
		// Every documented table is in the schema contract of the same version.
		for (const name of Object.keys(docs.tables)) expect(schema.tables).toHaveProperty(name);
	});
});
