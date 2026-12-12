// embedded-manifest: {"category":"schema_object_oracle","rationale":"Local root and include rows exercise operation-scoped freshness and snapshot reuse."}
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bindTool } from "@spellkave/tool-contracts/runtime";
import { renderManifestInclude, renderSchemaManifest } from "@spellkave/world-manifest";
import { afterEach, expect, it, vi } from "vitest";
import { queryToolDef, validateScratchAgainstTarget } from "../../authoring-verbs";
import { createLocalAuthorTarget } from "../authoring/local-target";

vi.mock("node:fs", async importOriginal => {
	const actual = await importOriginal<typeof import("node:fs")>();
	return { ...actual, statSync: vi.fn(actual.statSync), readFileSync: vi.fn(actual.readFileSync) };
});
const header = { bundle_id: "rules", display_name: "Rules", author: "test", version: "1", depends_on: [] };
let dir: string;
afterEach(() => {
	if (dir) rmSync(dir, { recursive: true, force: true });
	vi.clearAllMocks();
	vi.restoreAllMocks();
});

function fixture() {
	const clock = vi.spyOn(performance, "now").mockReturnValue(0);
	dir = mkdtempSync(join(tmpdir(), "sk-target-snapshot-"));
	const root = join(dir, "manifest.toml");
	const include = join(dir, "rows.toml");
	writeFileSync(root, renderSchemaManifest({
		schema_version: "1.0.0", bundles: [header], include: [{ path: "rows.toml" }],
	}));
	const writeRows = (name: string) => writeFileSync(include, renderManifestInclude(renderSchemaManifest({
		schema_version: "1.0.0",
		entity_definitions: [{ entity_def_id: "rules/item", bundle_id: "rules", display_name: name }],
	})));
	writeRows("Original");
	const target = createLocalAuthorTarget(dir);
	// Load once before counting: subsequent operations check the two source files.
	target.lookup("bundles");
	vi.clearAllMocks();
	return { target, writeRows, root, setTime: (now: number) => clock.mockReturnValue(now) };
}

it("reuses query snapshots within a fixed freshness window without re-reading unchanged files", async () => {
	const { target, writeRows, setTime } = fixture();
	const tool = bindTool(queryToolDef, {
		context: { workspace: { readToml: () => null, writeToml: () => "unused" }, target },
		capabilities: {},
	});
	for (let i = 0; i < 5; i++) {
		setTime(i * 400);
		// Default refs=both materialises every known row kind, not only this table.
		const result = await tool.execute("test", { kind: "entity_definitions", id: "rules/item" });
		expect(result.details).toMatchObject({ found: true, row: { display_name: "Original" } });
	}
	expect(statSync).toHaveBeenCalledTimes(2);
	expect(readFileSync).not.toHaveBeenCalled();
	writeRows("Changed externally");
	setTime(1_999);
	expect((await tool.execute("test", { kind: "entity_definitions", id: "rules/item" })).details)
		.toMatchObject({ row: { display_name: "Original" } });
	// This is two seconds since the first scan, not since the most recent read.
	setTime(2_000);
	const result = await tool.execute("test", { kind: "entity_definitions", id: "rules/item" });
	expect(result.details).toMatchObject({ found: true, row: { display_name: "Changed externally" } });
});

it("reuses validation snapshots across all borrowed kinds until the freshness window expires", () => {
	const { target, setTime } = fixture();
	for (let i = 0; i < 5; i++) {
		setTime(i * 400);
		const diagnostics = validateScratchAgainstTarget({ schema_version: "1.0.0", bundles: [header] }, target);
		expect(diagnostics.filter(d => d.severity === "fatal")).toEqual([]);
	}
	expect(statSync).toHaveBeenCalledTimes(2);
	expect(readFileSync).not.toHaveBeenCalled();
	setTime(2_000);
	validateScratchAgainstTarget({ schema_version: "1.0.0", bundles: [header] }, target);
	expect(statSync).toHaveBeenCalledTimes(4);
	expect(readFileSync).not.toHaveBeenCalled();
});

it("keeps a captured view stable while an explicit refresh observes external edits immediately", () => {
	const { target, writeRows } = fixture();
	const before = target.readSnapshot!();
	writeRows("New view");
	expect(before.lookup("entity_definitions")[0]?.display_name).toBe("Original");
	expect(before.lookup("entity_definitions", { bundle: "other" })).toEqual([]);
	expect(before.resolveRef("entity_definitions", "rules/item")).toBe(true);
	expect(before.resolveRef("entities", "missing")).toBe(false);
	expect(target.readSnapshot!().lookup("entity_definitions")[0]?.display_name).toBe("Original");
	expect(target.readSnapshot!(true).lookup("entity_definitions")[0]?.display_name).toBe("New view");
	expect(target.resolveRef("entity_definitions", "rules/item")).toBe(true);
});

it("applies through a captured view using current files and invalidates subsequent reads", async () => {
	const { target, root } = fixture();
	const before = target.readSnapshot!();
	writeFileSync(root, renderSchemaManifest({
		schema_version: "1.0.0", bundles: [{ ...header, display_name: "External edit" }],
		include: [{ path: "rows.toml" }], metadata: { retained: true },
	}));
	const result = await before.applyBatch(renderSchemaManifest({ schema_version: "1.0.0", metadata: { applied: true } }));
	expect(result).toMatchObject({ ok: true });
	expect(before.lookup("bundles")[0]?.display_name).toBe("Rules");
	expect(target.readSnapshot!().lookup("bundles")[0]?.display_name).toBe("External edit");
	expect(readFileSync(root, "utf8")).toContain("retained = true");
	expect(readFileSync(root, "utf8")).toContain("applied = true");
});
