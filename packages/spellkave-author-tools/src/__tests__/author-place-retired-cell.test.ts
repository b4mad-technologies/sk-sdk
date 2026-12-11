import { AUTHOR_PLACE_PARAMS } from "@spellkave/tool-contracts/schemas";
import { inspectManifest } from "@spellkave/world-manifest";
import { Value } from "typebox/value";
import { describe, expect, it } from "vitest";
import type { AuthorWorkspace } from "../authoring";
import { createSpatialFixtureBoundTools } from "./helpers/authoring";
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";

describe("author_place epoch-3 node positioning", () => {
	function workspace() {
		let toml: string | null = null;
		return {
			readToml: () => toml,
			writeToml: (next: string) => {
				toml = next;
				return "<scratch>";
			},
		} satisfies AuthorWorkspace;
	}

	it.each(["622051492129996799", ""])("refuses a node cell %j at the schema boundary", (cell) => {
		// nodes[].cell_res10 is no longer a parameter; the closed node schema refuses it.
		const params = { bundle: "geo", nodes: [{ id: "geo/map/a", cell_res10: cell }], edges: [] };
		expect(Value.Check(AUTHOR_PLACE_PARAMS, params)).toBe(false);
		expect(Value.Check(AUTHOR_PLACE_PARAMS, { ...params, nodes: [{ id: "geo/map/a" }] })).toBe(true);
	});

	it("keeps graph placement from origin_cell_res10 and node x/y", async () => {
		const ws = workspace();
		await createSpatialFixtureBoundTools({ workspace: ws }, { host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal }).find(t => t.name === "spellkave_author_place")!.execute("graph-placement", {
			bundle: "geo",
			origin_cell_res10: "622051492129996799",
			nodes: [{ id: "geo/map/a", x: 12, y: 34 }],
			edges: [],
		});
		const manifest = inspectManifest(ws.readToml() ?? "").manifest as Record<
			string, Array<Record<string, unknown>>
		>;
		expect(String(manifest.place_graphs?.[0]?.origin_cell_res10))
			.toBe("622051492129996799");
		expect(manifest.place_nodes?.[0])
			.toMatchObject({ pos_x: 12, pos_y: 34, pos_present: true });
		for (const field of ["cell_res10", "cell_res7", "cell_res4"]) {
			expect(String(manifest.place_nodes?.[0]?.[field] ?? 0)).toBe("0");
		}
	});
});
