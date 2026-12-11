// embedded-manifest: {"category": "schema_object_oracle", "rationale": "Minimal typed entities and attachments prove deletion and file pruning on the local target."}
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inspectManifest, renderSchemaManifest, validateManifestToml } from "@spellkave/world-manifest";
import { describe, expect, it } from "vitest";
import { createLocalAuthorTarget } from "../authoring/local-target.ts";
import { newFatalDiagnostics, planEntityRemoval } from "@spellkave/author-tools";
import { nodeFilesystem } from "../filesystem.ts";

describe("local entity removal plan", () => {
	// keep(K1): enumerate manifest identities and dependent placed-item references.
	it("removes the entity and dependent rows while preserving definitions and another entity", () => {
		const manifest = {
			entities: [
				{ entity_key: "demo/torch", name: "Torch" },
				{ entity_key: "demo/chest", name: "Chest" },
			],
			entity_containment: [{ entity_key: "demo/torch", container_entity_key: "demo/chest" }],
			entity_tag: [{ entity_key: "demo/torch", tag: "demo.bright" }],
			object_state: [{ entity_key: "demo/torch", state_id: "demo/lit" }],
			entity_resource_bound: [{ entity_key: "demo/torch", resource_definition_id: "demo/charges" }],
			actor_equipment_slots: [
				{ actor_entity_key: "demo/wearer", slot_id: "demo/hand", item_key: "demo/torch" },
			],
			metadata_attachments: [
				{ target_kind: "entity", target_ref: "demo/torch", namespace: "demo.note" },
			],
			entity_definitions: [{ entity_def_id: "demo/torch", description: "demo/torch" }],
			metadata: { note: "demo/torch" },
		};
		const result = planEntityRemoval(manifest, "demo/torch");
		expect(result.detail).toBeUndefined();
		expect(result.manifest.entities).toEqual([{ entity_key: "demo/chest", name: "Chest" }]);
		for (const kind of [
			"entity_containment",
			"entity_tag",
			"object_state",
			"entity_resource_bound",
			"actor_equipment_slots",
			"metadata_attachments",
		])
			expect(result.manifest[kind]).toEqual([]);
		expect(result.manifest.entity_definitions).toEqual(manifest.entity_definitions);
		expect(result.manifest.metadata).toEqual(manifest.metadata);
		expect(manifest.entities).toHaveLength(2);
	});

	// keep(K1): structural references must refuse rather than delete surviving content.
	it.each([
		{ entities: [{ entity_key: "demo/child", owned_by_entity_key: "demo/chest" }] },
		{ entity_containment: [{ entity_key: "demo/child", container_entity_key: "demo/chest" }] },
		{
			spatial_niche_attachments: [
				{ niche_id: "demo/trigger", on_entry_target_entity_key: "demo/chest" },
			],
		},
	])("refuses a surviving reference without mutating the input", (rows) => {
		const result = planEntityRemoval(rows, "demo/chest");
		expect(result.detail).toContain("surviving");
		expect(result.manifest).toBe(rows);
		expect(result.removed).toEqual({});
	});

	// keep(K3): repeated removals are idempotent.
	it("does not change an already removed entity", () => {
		const first = planEntityRemoval({ entities: [{ entity_key: "demo/torch" }] }, "demo/torch");
		const again = planEntityRemoval(first.manifest, "demo/torch");
		expect(again.removed).toEqual({});
		expect(again.manifest).toEqual(first.manifest);
	});
});

const rootFixture = () => ({
	schema_version: "1.0.0",
	bundles: [
		{ bundle_id: "demo", display_name: "Demo", author: "test", version: "1", depends_on: [] },
	],
	entities: [
		{ entity_key: "demo/torch", bundle_id: "demo", name: "Torch", kind: "item", place_node_id: "" },
	],
});

describe("local target removal persistence", () => {
	// keep(K2): callback failure and root I/O failure must preserve both persistence ports.
	it.each([
		"success",
		"scratch failure",
		"root failure",
	])("handles %s without a stale scratch resurrection", async (mode) => {
		const dir = mkdtempSync(join(tmpdir(), "sk-remove-entity-"));
		const root = join(dir, "manifest.toml");
		const initial = renderSchemaManifest(rootFixture());
		writeFileSync(root, initial);
		const coin = { ...rootFixture().entities[0], entity_key: "demo/coin", name: "Coin" };
		const initialScratch = renderSchemaManifest({
			...rootFixture(),
			entities: [...rootFixture().entities, coin],
		});
		let scratch = initialScratch;
		let failScratch = mode === "scratch failure";
		let failRoot = mode === "root failure";
		let rootWrites = 0;
		const workspace = {
			readToml: () => scratch,
			writeToml: (next: string) => {
				if (failScratch) {
					failScratch = false;
					throw new Error("injected scratch failure");
				}
				scratch = next;
				return "scratch";
			},
		};
		const target = createLocalAuthorTarget(dir, {
			filesystem: {
				...nodeFilesystem,
				writeText(path, text) {
					rootWrites++;
					if (failRoot) {
						failRoot = false;
						throw new Error("injected root failure");
					}
					nodeFilesystem.writeText(path, text);
				},
			},
		});
		try {
			const remove = target.removeEntity;
			if (!remove) throw new Error("local removal missing");
			// Warm the lookup cache: deletion must invalidate it.
			expect(target.resolveRef("entities", "demo/torch")).toBe(true);
			const result = await remove("demo/torch", workspace);
			if (mode === "success") {
				expect(result.ok).toBe(true);
				expect(target.resolveRef("entities", "demo/torch")).toBe(false);
				expect(inspectManifest(scratch).manifest.entities).toEqual([
					expect.objectContaining({ entity_key: "demo/coin" }),
				]);
				expect(target.resolveRef("entities", "demo/coin")).toBe(false);
				expect(await target.applyBatch(scratch)).toEqual({ ok: true });
				expect(target.resolveRef("entities", "demo/torch")).toBe(false);
			} else {
				expect(result.ok).toBe(false);
				expect(scratch).toBe(initialScratch);
				expect(readFileSync(root, "utf8")).toBe(initial);
				if (mode === "scratch failure") expect(rootWrites).toBe(0);
			}
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	// keep(K2): fragment provenance is a host filesystem boundary.
	it("refuses an include-owned entity and leaves root, fragment and scratch untouched", async () => {
		const dir = mkdtempSync(join(tmpdir(), "sk-remove-include-"));
		const root = join(dir, "manifest.toml");
		const fragment = join(dir, "items.toml");
		const data = rootFixture();
		const text = renderSchemaManifest({ ...data, entities: [], include: [{ path: "items.toml" }] });
		const items = renderSchemaManifest({ schema_version: "1.0.0", entities: data.entities })
			.split("\n")
			.slice(3)
			.join("\n");
		writeFileSync(root, text);
		writeFileSync(fragment, items);
		let writes = 0;
		try {
			const remove = createLocalAuthorTarget(dir).removeEntity;
			if (!remove) throw new Error("local removal missing");
			expect(
				await remove("demo/torch", {
					readToml: () => null,
					writeToml: () => {
						writes++;
						return "scratch";
					},
				}),
			).toEqual({ ok: false, detail: expect.stringContaining("items.toml") });
			expect(writes).toBe(0);
			expect(readFileSync(root, "utf8")).toBe(text);
			expect(readFileSync(fragment, "utf8")).toBe(items);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
});

describe("local target removal validates root, includes and scratch together", () => {
	const bundle = { bundle_id: "w", display_name: "W", author: "test", version: "1", depends_on: [] };
	const role = { role_id: "w/warden", bundle_id: "w", display_name: "Warden", description: "", capability_ids: [] };
	const binding = { binding_id: "w/b", bundle_id: "w", description: "", role_id: "w/warden", subject: "w/hero", extent_kind_ref: "bundle", extent_ref: "w" };
	const hero = {
		entities: [{ entity_key: "w/hero", bundle_id: "w", name: "Hero", kind: "npc", place_node_id: "" }],
		actors: [{ entity_key: "w/hero", bundle_id: "w", name: "Hero" }],
	};

	// keep(K2): the reviewer's reproduction — an include binds the NPC that only the scratch supplies.
	it("refuses removing a scratch NPC that a root include binds, writing nothing", async () => {
		const dir = mkdtempSync(join(tmpdir(), "sk-remove-include-binding-"));
		const rootText = renderSchemaManifest({ schema_version: "1.0.0", bundles: [bundle], role_definitions: [role], include: [{ path: "bindings.toml" }] });
		const include = renderSchemaManifest({ schema_version: "1.0.0", role_bindings: [binding] }).split("\n").slice(3).join("\n");
		writeFileSync(join(dir, "manifest.toml"), rootText);
		writeFileSync(join(dir, "bindings.toml"), include);
		let scratch = renderSchemaManifest({ schema_version: "1.0.0", bundles: [bundle], ...hero });
		const initialScratch = scratch;
		const combined = (withHero: boolean) =>
			validateManifestToml(
				renderSchemaManifest({ schema_version: "1.0.0", bundles: [bundle], role_definitions: [role], role_bindings: [binding], ...(withHero ? hero : {}) }),
			).filter((d) => d.code === "MF-VAL-370");
		expect(combined(true)).toEqual([]);
		expect(combined(false)).not.toEqual([]);
		try {
			const remove = createLocalAuthorTarget(dir).removeEntity;
			if (!remove) throw new Error("local removal missing");
			const result = await remove("w/hero", { readToml: () => scratch, writeToml: (next) => { scratch = next; return "scratch"; } });
			expect(result.ok).toBe(false);
			expect(result.detail).toContain("bindings.toml");
			expect(scratch).toBe(initialScratch);
			expect(readFileSync(join(dir, "manifest.toml"), "utf8")).toBe(rootText);
			expect(readFileSync(join(dir, "bindings.toml"), "utf8")).toBe(include);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});

	// keep(K1): one new fatal must not hide behind an existing one with the same code.
	it("compares fatal diagnostics one by one", () => {
		const fatal = (message: string) => ({ code: "MF-VAL-370", severity: "fatal", message, path: "role_bindings" }) as never;
		expect(newFatalDiagnostics([fatal("binding 'w/a'")], [fatal("binding 'w/a'"), fatal("binding 'w/b'")])).toEqual([fatal("binding 'w/b'")]);
		expect(newFatalDiagnostics([fatal("binding 'w/a'")], [fatal("binding 'w/a'")])).toEqual([]);
	});
});
