import { AUTHOR_PLACE_PARAMS } from "@spellkave/tool-contracts/schemas";
import { inspectManifest } from "@spellkave/world-manifest";
import { Value } from "typebox/value";
import { describe, expect, it } from "vitest";
import type { AuthorWorkspace } from "../authoring";
import { authorPlaceToolDef } from "../authoring-verbs";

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

	it("rejects a non-empty node cell at the schema boundary", () => {
		const params = {
			bundle: "geo",
			nodes: [{ id: "geo/map/a", cell_res10: "622051492129996799" }],
			edges: [],
		};
		expect(Value.Check(AUTHOR_PLACE_PARAMS, params)).toBe(false);
		expect(Value.Check(AUTHOR_PLACE_PARAMS, {
			...params, nodes: [{ id: "geo/map/a", cell_res10: "" }],
		})).toBe(true);
	});

	it.each(["622051492129996799", "invalid", " "])(
		"refuses non-empty node cell %s before writing",
		async (cell) => {
			const ws = workspace();
			// Simulate an older host that still supplies the retired parameter.
			await expect(authorPlaceToolDef.run({ workspace: ws }, {
				bundle: "geo",
				nodes: [{ id: "geo/map/a", cell_res10: cell }],
				edges: [],
			}, "retired-cell")).rejects.toThrow(
				/nodes\[\]\.cell_res10 is retired.*origin_cell_res10.*pos_x\/pos_y/,
			);
			expect(ws.readToml()).toBeNull();
		},
	);

	it.each([undefined, ""] as const)(
		"accepts an omitted or empty node cell (%s) and keeps graph placement",
		async (cell) => {
			const ws = workspace();
			await authorPlaceToolDef.run({ workspace: ws }, {
				bundle: "geo",
				origin_cell_res10: "622051492129996799",
				nodes: [{
					id: "geo/map/a", x: 12, y: 34,
					...(cell === undefined ? {} : { cell_res10: cell }),
				}],
				edges: [],
			}, "graph-placement");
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
		},
	);
});
