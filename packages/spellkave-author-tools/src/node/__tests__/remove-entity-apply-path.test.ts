// embedded-manifest: {"category": "schema_object_oracle", "rationale": "Typed root, dependency, include and scratch rows show that a local removal is judged by the apply path."}
import { chmodSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { renderSchemaManifest } from "@spellkave/world-manifest";
import { afterEach, describe, expect, it } from "vitest";
import { createLocalAuthorTarget } from "../authoring/local-target.ts";

type Rows = Record<string, unknown>;
const header = (bundle_id: string, depends_on: string[], extra: Rows = {}) => ({
	bundle_id,
	display_name: bundle_id,
	author: "test",
	version: "1",
	depends_on,
	...extra,
});
// The header the write tools scaffold into a fresh scratch; the apply tool strips it when the
// target already defines the bundle.
const scaffoldOf = (bundle: string) =>
	header(bundle, ["core"], {
		description: `Bundle scaffolded by the verb-authoring tools on first write to '${bundle}'.`,
	});
const scaffold = scaffoldOf("w");
const npc = (key: string): Rows => ({
	entities: [{ entity_key: key, bundle_id: "w", name: "Npc", kind: "npc", place_node_id: "" }],
	actors: [{ entity_key: key, bundle_id: "w", name: "Npc" }],
});
const both = (a: Rows, b: Rows): Rows => {
	const out: Rows = { ...a };
	for (const [kind, rows] of Object.entries(b))
		out[kind] = [...((out[kind] as unknown[] | undefined) ?? []), ...(rows as unknown[])];
	return out;
};
const role = (bundle_id: string) => ({
	role_id: `${bundle_id}/warden`,
	bundle_id,
	display_name: "Warden",
	description: "",
	capability_ids: [],
});
const binding = (bundle_id: string, subject: string, id = "b") => ({
	binding_id: `${bundle_id}/${id}`,
	bundle_id,
	description: "",
	role_id: `${bundle_id}/warden`,
	subject,
	extent_kind_ref: "bundle",
	extent_ref: bundle_id,
});

let dir = "";
afterEach(() => {
	if (dir) rmSync(dir, { recursive: true, force: true });
	dir = "";
});

/** A fixtures folder with root 'w' and optional dependency manifests beside it. */
function world(root: Rows, dependencies: Record<string, Rows> = {}, dependencyManifests?: Record<string, string>) {
	dir = mkdtempSync(join(tmpdir(), "sk-remove-apply-path-"));
	mkdirSync(join(dir, "w"));
	const rootText = renderSchemaManifest({ schema_version: "1.0.0", ...root });
	writeFileSync(join(dir, "w", "manifest.toml"), rootText);
	for (const [id, rows] of Object.entries(dependencies)) {
		mkdirSync(join(dir, id));
		writeFileSync(join(dir, id, "manifest.toml"), renderSchemaManifest({ schema_version: "1.0.0", ...rows }));
	}
	return {
		target: createLocalAuthorTarget(join(dir, "w"), dependencyManifests ? { dependencyManifests } : {}),
		rootText,
		rootPath: join(dir, "w", "manifest.toml"),
	};
}

async function remove(
	target: ReturnType<typeof world>["target"],
	key: string,
	scratchRows: Rows,
	filePath?: string,
) {
	let scratch = renderSchemaManifest({ schema_version: "1.0.0", bundles: [scaffold], ...scratchRows } as never);
	const initial = scratch;
	const result = await target.removeEntity!(key, {
		...(filePath === undefined ? {} : { filePath: () => filePath }),
		readToml: () => scratch,
		writeToml: (next) => {
			scratch = next;
			return "scratch";
		},
	});
	return { result, scratch, initial };
}

describe("a local removal is judged by the apply path", () => {
	// keep(K2): the scratch's scaffold header must not hide the root's dependency.
	it("refuses when a dependency's binding names the scratch NPC", async () => {
		const { target, rootText, rootPath } = world(
			{ bundles: [header("w", ["dep"])] },
			{ dep: { bundles: [header("dep", [])], role_definitions: [role("dep")], role_bindings: [binding("dep", "w/hero")] } },
		);
		// The NPC is staged for bundle 'dep', so the dependency's binding resolves before the removal.
		const { result, scratch, initial } = await remove(target, "w/hero", {
			bundles: [scaffold, header("dep", ["core"], { description: "Bundle scaffolded by the verb-authoring tools on first write to 'dep'." })],
			entities: [{ entity_key: "w/hero", bundle_id: "dep", name: "Npc", kind: "npc", place_node_id: "" }],
			actors: [{ entity_key: "w/hero", bundle_id: "dep", name: "Npc" }],
		});
		expect(result.ok, result.detail).toBe(false);
		expect(result.detail).toContain("MF-VAL-370");
		expect(scratch).toBe(initial);
		expect(readFileSync(rootPath, "utf8")).toBe(rootText);
	});

	// keep(K2): an edit of the root after the closure was cached is read before the removal.
	it("reads the closure afresh when the root changed after a cached read", async () => {
		const { target, rootPath } = world(
			{ bundles: [header("w", [])] },
			{ dep: { bundles: [header("dep", [])], role_definitions: [role("dep")], role_bindings: [binding("dep", "w/hero")] } },
		);
		expect(target.resolveRef("bundles", "dep")).toBe(false);
		writeFileSync(rootPath, renderSchemaManifest({ schema_version: "1.0.0", bundles: [header("w", ["dep"])] }));
		const { result, scratch, initial } = await remove(target, "w/hero", {
			bundles: [scaffold, scaffoldOf("dep")],
			entities: [{ entity_key: "w/hero", bundle_id: "dep", name: "Npc", kind: "npc", place_node_id: "" }],
			actors: [{ entity_key: "w/hero", bundle_id: "dep", name: "Npc" }],
		});
		expect(result.ok, result.detail).toBe(false);
		expect(result.detail).toContain("MF-VAL-370");
		expect(scratch).toBe(initial);
	});

	// keep(K2): the apply tool strips scaffold headers with the target's closure; it is fresh too.
	it("resolves bundles against the current root after a cached read", () => {
		const { target, rootPath } = world({ bundles: [header("w", [])] }, { dep: { bundles: [header("dep", [])] } });
		expect(target.resolveRef("bundles", "dep")).toBe(false);
		writeFileSync(rootPath, renderSchemaManifest({ schema_version: "1.0.0", bundles: [header("w", ["dep"])] }));
		expect(target.resolveRef("bundles", "dep")).toBe(true);
	});

	// keep(K2): a write target that is also a closure input would be previewed with old bytes.
	// With core missing the fallback check still knows the dependency paths.
	it.each([[["dep"]], [["core", "dep"]]])("refuses when the scratch file is also a dependency manifest (depends_on %j)", async (dependsOn) => {
		const scratchPath = join(tmpdir(), `sk-remove-alias-${process.pid}-${Date.now()}.toml`);
		const scratchRows = {
			bundles: [header("dep", [])],
			entities: [{ entity_key: "w/hero", bundle_id: "dep", name: "Npc", kind: "npc", place_node_id: "" }],
			actors: [{ entity_key: "w/hero", bundle_id: "dep", name: "Npc" }],
		};
		writeFileSync(scratchPath, renderSchemaManifest({ schema_version: "1.0.0", ...scratchRows } as never));
		try {
			const { target } = world({ bundles: [header("w", dependsOn)] }, {}, { dep: scratchPath });
			const { result, scratch, initial } = await remove(target, "w/hero", scratchRows, scratchPath);
			expect(result.ok).toBe(false);
			expect(result.detail).toContain(`'${scratchPath}' would be written and is also read as an include or dependency`);
			expect(scratch).toBe(initial);
		} finally {
			rmSync(scratchPath, { force: true });
		}
	});

	// keep(K2): a reference refuses only when the planned closure loses the entity.
	it("removes a scratch copy of an NPC that a dependency still supplies to a root binding", async () => {
		const { target, rootText, rootPath } = world(
			{ bundles: [header("w", ["dep"])], role_definitions: [role("w")], role_bindings: [binding("w", "w/hero")] },
			{
				dep: {
					bundles: [header("dep", [])],
					entities: [{ entity_key: "w/hero", bundle_id: "dep", name: "Npc", kind: "npc", place_node_id: "" }],
					actors: [{ entity_key: "w/hero", bundle_id: "dep", name: "Npc" }],
				},
			},
		);
		const { result, scratch } = await remove(target, "w/hero", npc("w/hero"));
		expect(result, result.detail).toMatchObject({ ok: true, removed: { workspace: { entities: 1, actors: 1 } } });
		expect(scratch).not.toContain('"w/hero"');
		expect(readFileSync(rootPath, "utf8")).toBe(rootText);
	});

	// keep(K2): a closure the apply cannot load refuses; only a missing core is skipped.
	it("refuses when a non-core dependency is missing", async () => {
		const { target } = world({ bundles: [header("w", ["gone"])] });
		const { result, scratch, initial } = await remove(target, "w/hero", npc("w/hero"));
		expect(result.ok).toBe(false);
		expect(result.detail).toContain("dependency 'gone' manifest not found");
		expect(scratch).toBe(initial);
	});

	// keep(K2): a root binding that another scratch NPC resolves does not block, although the
	// root alone would not validate.
	it("removes a root NPC while a root binding names a different scratch NPC", async () => {
		const { target, rootPath } = world(
			both({ bundles: [header("w", [])], role_definitions: [role("w")], role_bindings: [binding("w", "w/guard")] }, npc("w/hero")),
		);
		const { result, scratch } = await remove(target, "w/hero", npc("w/guard"));
		expect(result, result.detail).toMatchObject({ ok: true, removed: { root: { entities: 1, actors: 1 } } });
		expect(scratch).toContain("w/guard");
		expect(readFileSync(rootPath, "utf8")).not.toContain('"w/hero"');
		expect(readFileSync(rootPath, "utf8")).toContain("w/guard");
	});

	// keep(K2): the root is replaced as a whole, through its link, keeping its mode.
	it("rewrites a symlinked 0600 root through the link and keeps its mode", async () => {
		const { target, rootPath } = world(both({ bundles: [header("w", [])] }, npc("w/hero")));
		const real = join(dir, "real.toml");
		renameSync(rootPath, real);
		chmodSync(real, 0o600);
		symlinkSync(real, rootPath);
		const { result } = await remove(target, "w/hero", {});
		expect(result, result.detail).toMatchObject({ ok: true, removed: { root: { entities: 1, actors: 1 } } });
		expect(lstatSync(rootPath).isSymbolicLink()).toBe(true);
		expect(statSync(real).mode & 0o777).toBe(0o600);
		expect(readFileSync(real, "utf8")).not.toContain('"w/hero"');
	});

	// keep(K2): a 64-hex subject is a login identity, not the entity with that key.
	it("removes an entity whose key equals a binding's login identity", async () => {
		const login = "ab".repeat(32);
		const { target } = world({ bundles: [header("w", [])], role_definitions: [role("w")], role_bindings: [binding("w", login)] });
		const { result } = await remove(target, login, {
			entities: [{ entity_key: login, bundle_id: "w", name: "Odd", kind: "item", place_node_id: "" }],
		});
		expect(result, result.detail).toMatchObject({ ok: true, removed: { workspace: { entities: 1 } } });
	});

	// keep(K2): DM duties name actors inside payload_json; an include keeping one refuses.
	it("refuses when an include's DM duties payload lists the NPC", async () => {
		const { target, rootPath } = world({ bundles: [header("w", [])], include: [{ path: "duties.toml" }] });
		const payload = JSON.stringify({ watches: { initiative: { mode: "legacy", hostile_actor_keys: ["w/hero"] } } });
		writeFileSync(
			join(dir, "w", "duties.toml"),
			renderSchemaManifest({
				schema_version: "1.0.0",
				metadata_attachments: [
					{ bundle_id: "w", target_kind: "bundle", target_ref: "w", namespace: "npc/dm/duties/v1", payload_json: payload, source: "manifest" },
				],
			})
				.split("\n")
				.slice(3)
				.join("\n"),
		);
		const rootText = readFileSync(rootPath, "utf8");
		const { result, scratch, initial } = await remove(target, "w/hero", npc("w/hero"));
		expect(result.ok).toBe(false);
		expect(result.detail).toContain("duties.toml");
		expect(scratch).toBe(initial);
		expect(readFileSync(rootPath, "utf8")).toBe(rootText);
	});
});
