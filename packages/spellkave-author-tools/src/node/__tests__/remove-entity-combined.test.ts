// embedded-manifest: {"category": "schema_object_oracle", "rationale": "Typed root, include and scratch rows show that the combined validation alone refuses a dangling binding."}
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { renderSchemaManifest } from "@spellkave/world-manifest";
import { describe, expect, it, vi } from "vitest";
import { createLocalAuthorTarget } from "../authoring/local-target.ts";

// Blind the reference table so only the validation of the state after removal can refuse.
vi.mock("@spellkave/author-tools", async (original) => ({
	...(await original<object>()),
	entityMentionFields: () => [],
}));

describe("local target removal without the reference table", () => {
	// keep(K2): the combined root + include + scratch validation is the authority on dangling references.
	it("refuses with the MF-VAL-370 the removal would add, writing nothing", async () => {
		const bundle = { bundle_id: "w", display_name: "W", author: "test", version: "1", depends_on: [] };
		const dir = mkdtempSync(join(tmpdir(), "sk-remove-combined-"));
		const rootText = renderSchemaManifest({
			schema_version: "1.0.0",
			bundles: [bundle],
			role_definitions: [{ role_id: "w/warden", bundle_id: "w", display_name: "Warden", description: "", capability_ids: [] }],
			include: [{ path: "bindings.toml" }],
		});
		const include = renderSchemaManifest({
			schema_version: "1.0.0",
			role_bindings: [{ binding_id: "w/b", bundle_id: "w", description: "", role_id: "w/warden", subject: "w/hero", extent_kind_ref: "bundle", extent_ref: "w" }],
		})
			.split("\n")
			.slice(3)
			.join("\n");
		writeFileSync(join(dir, "manifest.toml"), rootText);
		writeFileSync(join(dir, "bindings.toml"), include);
		let scratch = renderSchemaManifest({
			schema_version: "1.0.0",
			bundles: [bundle],
			entities: [{ entity_key: "w/hero", bundle_id: "w", name: "Hero", kind: "npc", place_node_id: "" }],
			actors: [{ entity_key: "w/hero", bundle_id: "w", name: "Hero" }],
		});
		const initial = scratch;
		try {
			const remove = createLocalAuthorTarget(dir).removeEntity;
			if (!remove) throw new Error("local removal missing");
			const result = await remove("w/hero", { readToml: () => scratch, writeToml: (next) => { scratch = next; return "scratch"; } });
			expect(result.ok).toBe(false);
			expect(result.detail).toContain("would fail validation; no files were written");
			expect(result.detail).toContain("MF-VAL-370");
			expect(scratch).toBe(initial);
			expect(readFileSync(join(dir, "manifest.toml"), "utf8")).toBe(rootText);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
});
