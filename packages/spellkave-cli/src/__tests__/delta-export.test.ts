// embedded-manifest: {"category": "schema_object_oracle", "rationale": "A target whose bundle header carries a default extent pins what a scaffold header would erase, and what delta export removes."}
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inspectManifest, renderSchemaManifest } from "@spellkave/world-manifest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runCli } from "../cli.ts";
import { collect } from "./helpers.ts";

let dir = "";
let world = "";
let scratchDir = "";
let scratch = "";
let chapter = "";

/** The target world: its nodes have no extent of their own and rely on the bundle header's default. */
const WORLD = {
	schema_version: "1.0.0",
	bundles: [{
		bundle_id: "first_cell", display_name: "First Cell", author: "test", version: "1", depends_on: [],
		default_extent_shape_id: "first_cell/extent", default_extent_params_json: '{"extent_m": 5}',
	}],
	coordinate_kind_definitions: [{ coordinate_kind_id: "first_cell/local", bundle_id: "first_cell", encoding: "GraphLocal" }],
	substrate_definitions: [{ substrate_id: "first_cell/water", bundle_id: "first_cell", coordinate_kind_id: "first_cell/local" }],
	area_shape_definitions: [{ shape_id: "first_cell/extent", bundle_id: "first_cell", geometry: "Cube", parameter_schema_json: '{"extent_m":"f32"}' }],
	place_graphs: [{
		place_graph_id: "first_cell/pool_graph", bundle_id: "first_cell", substrate_id: "first_cell/water",
		display_name: "Pool", description: "A pool.", metres_per_unit: 5, anchor_node_id: "first_cell/pool_graph/pool",
	}],
	place_nodes: [{
		node_id: "first_cell/pool_graph/pool", bundle_id: "first_cell", place_graph_id: "first_cell/pool_graph",
		local_id: "pool", substrate_id: "first_cell/water", display_name: "Pool", description: "", pos_x: 0, pos_y: 0,
	}],
};

/** A later chapter file: a bundle of its own that depends on the world's bundle. */
const PARTICLES = {
	schema_version: "1.0.0",
	bundles: [{ bundle_id: "particles", display_name: "Particles", author: "test", version: "1", depends_on: ["first_cell"] }],
};

async function sk(...argv: string[]) {
	const io = collect();
	const code = await runCli(["--format", "json", "--workspace", scratchDir, ...argv], io.io);
	const records = io.out.join("\n").split("\n").filter((line) => line.trim() !== "").map((line) => JSON.parse(line) as Record<string, unknown>);
	return { code, records, err: io.err.join("\n") };
}

const bundleIds = (path: string) =>
	((inspectManifest(readFileSync(path, "utf8")).manifest as { bundles?: { bundle_id: string }[] }).bundles ?? []).map((row) => row.bundle_id);

beforeEach(async () => {
	dir = mkdtempSync(join(tmpdir(), "sk-delta-export-"));
	mkdirSync(join(dir, "world"));
	world = join(dir, "world", "manifest.toml");
	scratchDir = join(dir, "scratch");
	scratch = join(scratchDir, "manifest.toml");
	chapter = join(dir, "particles.toml");
	writeFileSync(world, renderSchemaManifest(WORLD));
	writeFileSync(chapter, renderSchemaManifest(PARTICLES));
	// Step 2: one write against the target leaves a scaffold header for the target's bundle in scratch.
	const write = await sk("--target", join(dir, "world"), "define_capability", "--bundle", "first_cell", "--id", "swim",
		"--actor-kind", "player", "--description", "Swim along currents.");
	expect(write.code).toBe(0);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("sk delta export", () => {
	it("starts from a valid world, a valid chapter, and a scratch that holds a scaffold header", async () => {
		expect((await sk("validate", world)).code).toBe(0); // step 1
		expect(bundleIds(scratch)).toEqual(["first_cell"]); // step 2
		expect(readFileSync(scratch, "utf8")).toContain("Bundle scaffolded by the verb-authoring tools");
		expect((await sk("validate", chapter, "--bundle", "--dep", world)).code).toBe(0); // step 3
	});

	it("step 4: the raw scratch as a dependency erases the world's default extent", async () => {
		const result = await sk("validate", chapter, "--bundle", "--dep", world, "--dep", scratch);
		expect(result.code).toBe(2);
		expect(JSON.stringify(result.records)).toContain("MF-VAL-400");
	});

	it("step 4 turns valid with the exported file, which keeps the rows and drops the header", async () => {
		const out = join(dir, "chapter-2.toml");
		const exported = await sk("delta", "export", "--out", out, "--against", world);
		expect(exported.code).toBe(0);
		expect(exported.records).toEqual([
			{ kind: "delta_export_result", path: scratch, against: [world], out, removedScaffoldBundles: ["first_cell"] },
		]);
		expect(bundleIds(out)).toEqual([]);
		expect(readFileSync(out, "utf8")).toContain("first_cell/swim");
		// The scratch itself is not changed.
		expect(bundleIds(scratch)).toEqual(["first_cell"]);
		const result = await sk("validate", chapter, "--bundle", "--dep", world, "--dep", out);
		expect(result.records[0]).toMatchObject({ kind: "validate_result", valid: true });
		expect(result.code).toBe(0);
	});

	it("answers the text itself without --out, takes a named file and a root directory", async () => {
		const exported = await sk("delta", "export", scratch, "--against", join(dir, "world"));
		expect(exported.code).toBe(0);
		expect(exported.records[0]).toMatchObject({ kind: "delta_export_result", out: null, removedScaffoldBundles: ["first_cell"] });
		const toml = exported.records[0]!.toml as string;
		expect(toml).toContain("first_cell/swim");
		expect(toml).not.toContain("[[bundles]]");
	});

	it("keeps a scaffold header no root defines, and a header the author wrote on purpose", async () => {
		const alone = await sk("delta", "export", "--against", chapter);
		expect(alone.records[0]).toMatchObject({ removedScaffoldBundles: [] });
		expect(alone.records[0]!.toml).toContain("[[bundles]]");
		const manifest = inspectManifest(readFileSync(scratch, "utf8")).manifest as { bundles: Record<string, unknown>[] };
		manifest.bundles[0]!.description = "My own header.";
		writeFileSync(scratch, renderSchemaManifest(manifest));
		const own = await sk("delta", "export", "--against", world);
		expect(own.records[0]).toMatchObject({ removedScaffoldBundles: [] });
	});

	it("refuses to write over the source or a root, and needs --against", async () => {
		expect((await sk("delta", "export", "--out", world, "--against", world)).code).toBe(1);
		expect((await sk("delta", "export", "--out", scratch, "--against", world)).code).toBe(1);
		expect(bundleIds(world)).toEqual(["first_cell"]);
		expect((await sk("delta", "export")).code).toBe(1);
	});
});

describe("sk delta inspect", () => {
	it("step 5: warns about a scaffold header whose bundle a root defines", async () => {
		const result = await sk("delta", "inspect", scratch, "--against", world);
		expect(result.code).toBe(0);
		expect(result.records[0]).toMatchObject({
			kind: "delta_inspect_result",
			scaffoldHeaders: { bundles: ["first_cell"], warning: expect.stringContaining("sk delta export") },
		});
	});

	it("names no scaffold warning for the exported file", async () => {
		const out = join(dir, "chapter-2.toml");
		await sk("delta", "export", "--out", out, "--against", world);
		const result = await sk("delta", "inspect", out, "--against", world);
		expect(result.records[0]).toMatchObject({ scaffoldHeaders: { bundles: [], warning: null } });
	});
});

describe("apply_manifest_delta with a sent file", () => {
	const apply = async (...argv: string[]) =>
		(await sk("--target", join(dir, "world"), "apply_manifest_delta", ...argv)).records[0]!.details as Record<string, unknown>;

	it("warns when the sent text carries a scaffold header the target defines, and applies it as given", async () => {
		const result = await apply("--toml", readFileSync(scratch, "utf8"));
		expect(result).toMatchObject({
			source: "toml",
			warning: expect.stringMatching(/scaffold \[\[bundles\]\] header for 'first_cell'.*sk delta export/s),
		});
		// Unchanged behaviour: the header is not stripped, so the world's default extent would go and the apply is refused.
		expect(result).toMatchObject({ ok: false });
		expect(JSON.stringify(result)).toContain("MF-VAL-400");
		expect(readFileSync(world, "utf8")).toBe(renderSchemaManifest(WORLD));
	});

	it("applies the exported text without a warning", async () => {
		const exported = await sk("delta", "export", "--against", world);
		const result = await apply("--toml", exported.records[0]!.toml as string);
		expect(result).toMatchObject({ ok: true, source: "toml" });
		expect(result).not.toHaveProperty("warning");
		expect(readFileSync(world, "utf8")).toContain("first_cell/swim");
		expect(readFileSync(world, "utf8")).toContain("default_extent_shape_id");
	});

	it("applies the scratch itself without a warning, as before", async () => {
		const result = await apply();
		expect(result).toMatchObject({ ok: true, source: "scratch" });
		expect(result).not.toHaveProperty("warning");
		expect(readFileSync(world, "utf8")).toContain("default_extent_shape_id");
	});
});

describe("sk delta arguments", () => {
	it.each([
		["one flag, several roots", (a: string, b: string) => ["--against", a, b]],
		["a repeated flag", (a: string, b: string) => ["--against", a, "--against", b]],
	])("inspect takes %s, as before", async (_form, flags) => {
		const result = await sk("delta", "inspect", scratch, ...flags(world, chapter));
		expect(result.records[0]).toMatchObject({ kind: "delta_inspect_result", against: [world, chapter] });
	});

	it("export takes several roots after one flag, before or after --out", async () => {
		const out = join(dir, "kept.toml");
		const result = await sk("delta", "export", "--against", world, chapter, "--out", out);
		expect(result.records[0]).toMatchObject({ against: [world, chapter], out, removedScaffoldBundles: ["first_cell"] });
	});

	it("refuses a missing delta path, a missing root and an unknown flag with the usage exit", async () => {
		for (const argv of [["inspect", "--against", world], ["inspect", scratch], ["inspect", scratch, "--against"], ["export", "--frob", "--against", world]]) {
			const result = await sk("delta", ...argv);
			expect(result.code, argv.join(" ")).toBe(1);
		}
	});
});

describe("review follow-ups", () => {
	it("takes a root folder whose name starts with a bracket, as 0.9.3 did", async () => {
		const odd = join(dir, "[x]");
		mkdirSync(odd);
		writeFileSync(join(odd, "manifest.toml"), renderSchemaManifest(WORLD));
		const cwd = process.cwd();
		process.chdir(dir);
		try {
			const result = await sk("delta", "inspect", scratch, "--against", "[x]");
			expect(result.records[0]).toMatchObject({ kind: "delta_inspect_result", against: [join("[x]", "manifest.toml")] });
			expect(result.code).toBe(0);
		} finally {
			process.chdir(cwd);
		}
	});

	it("names the flag when no root is given", async () => {
		for (const verb of ["inspect", "export"]) {
			const result = await sk("delta", verb, scratch);
			expect(result.records[0]).toMatchObject({ kind: "error", scope: "usage", message: "--against: requires at least one dependency root." });
		}
	});

	it("removes a scaffold header that was edited but kept the scaffold description, and names it", async () => {
		const manifest = inspectManifest(readFileSync(scratch, "utf8")).manifest as { bundles: Record<string, unknown>[] };
		manifest.bundles[0]!.display_name = "Renamed By Hand";
		writeFileSync(scratch, renderSchemaManifest(manifest));
		const result = await sk("delta", "export", "--against", world);
		expect(result.records[0]).toMatchObject({ removedScaffoldBundles: ["first_cell"] });
	});

	it("refuses a delta with includes and leaves an included file alone", async () => {
		const fragment = join(scratchDir, "part.toml");
		writeFileSync(fragment, "# rows of a fragment\n");
		const before = readFileSync(scratch, "utf8");
		writeFileSync(scratch, `${before}\n[[include]]\npath = "part.toml"\n`);
		for (const out of [fragment, join(dir, "kept.toml")]) {
			const result = await sk("delta", "export", "--out", out, "--against", world);
			expect(result.code).toBe(1);
			expect(result.records[0]).toMatchObject({ kind: "error", message: expect.stringContaining("[[include]] rows") });
		}
		expect(readFileSync(fragment, "utf8")).toBe("# rows of a fragment\n");
		const inspected = await sk("delta", "inspect", scratch, "--against", world);
		expect((inspected.records[0]!.scaffoldHeaders as { warning: string }).warning).toContain("sk delta export refuses");
	});
});
