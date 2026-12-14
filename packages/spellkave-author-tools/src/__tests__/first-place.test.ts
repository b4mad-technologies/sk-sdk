// embedded-manifest: {"category": "dynamic_authoring_proof", "rationale": "Runs every first-place recipe call and validates the resulting local manifest."}
import { readFileSync, readdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import { inspectManifest, memoryWorkspace, ROW_KIND_NATURAL_KEY, ROW_KIND_STORAGE_KEY, validateManifestToml } from "@spellkave/world-manifest";
import { selectDocsPages } from "../docs-answer";
import { listAuthoringDocs, queryAuthoringDocs } from "../docs-corpus";
import { expect, it } from "vitest";
import type { AuthorTarget } from "../author-target";
import { answerDocs, resolveDocsResult } from "../authoring";
import { withoutRedundantScaffoldBundles } from "../authoring-verbs";
import { createAuthorFacingBoundTools } from "./helpers/authoring";
import { createLocalAuthorTarget } from "../node/authoring/local-target";

/** Shell examples repeat author calls and then continue into live player commands. */
function recipeCalls() {
	const page = readFileSync(new URL("../../docs/first-place.md", import.meta.url), "utf8");
	// Stop before player setup, scene, move and manipulate: those require a server.
	const authoring = page.split(/^## Play it\s*$/m)[0]!;
	const calls = [...authoring.matchAll(/^\s*(\{"tool":.*\})\s*$/gm)].map(match =>
		JSON.parse(match[1]!) as { tool: string; params: Record<string, unknown> });
	expect(calls.length, "first-place authoring call list must not be empty").toBeGreaterThan(0);
	return calls;
}

/** Every `kind` of an Inscribe effect anywhere in the manifest. */
function inscribedTraceKinds(value: unknown): string[] {
	if (typeof value !== "object" || value === null) return [];
	return Object.entries(value).flatMap(([key, child]) =>
		key === "Inscribe" ? [(child as { kind: string }).kind] : inscribedTraceKinds(child));
}

// Local only: the page's live play steps (create the player, look, move, mark)
// need a running world, which CI does not have.
it("runs every first-place recipe call from an empty workspace and applies locally", async () => {
	const workspace = memoryWorkspace();
	const tools = createAuthorFacingBoundTools({ workspace }, {
		host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal,
	});
	const calls = recipeCalls();
	expect(calls.length).toBeGreaterThan(10);
	for (const [index, { tool: name, params }] of calls.entries()) {
		const step = `first-place step ${index + 1} (${name})`;
		const tool = tools.find(t => t.name === name);
		expect(tool, `${step}: unknown AUTHOR tool`).toBeDefined();
		try {
			const result = await tool!.execute(name, params);
			expect(result.details).toMatchObject({ ok: true });
		} catch (cause) {
			throw new Error(`${step}: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
		}
	}
	const toml = workspace.readToml()!;
	expect(validateManifestToml(toml).filter(d => d.severity === "fatal")).toEqual([]);
	const manifest = inspectManifest(toml).manifest as Record<string, unknown>;
	expect(manifest.bundles).toMatchObject([{ bundle_id: "garden", depends_on: [] }]);
	expect(manifest.movement_defaults).toMatchObject([{ bundle_id: "garden", affordance_template_id: "garden/step" }]);
	expect(manifest.actor_capabilities).toMatchObject([{ actor_entity_key: "garden/hero_1", capability_id: "garden/walk", source: "garden" }]);
	expect(manifest.actor_identities ?? []).toEqual([]);
	// Geometry alone is not playable: pin the complete default traversal chain.
	expect(manifest.affordance_templates).toEqual(expect.arrayContaining([expect.objectContaining({
		template_id: "garden/step", capability_id: "garden/walk", niche_id: "garden/path",
		outcome_template_id: "garden/move", predicate_source: "actor.has_capability('garden/walk')",
	})]));
	expect(manifest.outcome_templates).toEqual(expect.arrayContaining([expect.objectContaining({
		outcome_template_id: "garden/move", movement_descriptor: "move", outcome_bool: true,
	})]));
	expect(manifest.spatial_niche_attachments).toEqual(expect.arrayContaining([expect.objectContaining({
		place_edge_id: "0", niche_id: "garden/path", condition_bool: true, visibility: "Public",
	})]));
	expect(manifest.action_definitions).toMatchObject([{ action_id: "garden/mark" }]);
	// Admission and play both require every inscribed trace kind to be defined.
	const defined = ((manifest.trace_kind_definitions ?? []) as { kind_id: string }[]).map(row => row.kind_id);
	const inscribed = inscribedTraceKinds(manifest);
	expect(inscribed.length).toBeGreaterThan(0);
	expect(inscribed.filter(kind => !defined.includes(kind)), "inscribed but undefined trace kinds").toEqual([]);
	expect(manifest.trace_kind_definitions).toMatchObject([{ kind_id: "garden/mark", location_kinds: "place_node" }]);
	// Extending the same empty-world recipe can use its own shape in behavior tools.
	const call = async (name: string, params: object) => tools.find(tool => tool.name === name)!.execute(name, params);
	await call("spellkave_write_rows", { bundle: "garden", kind: "bundles", rows: [(manifest.bundles as Record<string, unknown>[]).map(row => ({ ...row, tag_prefixes: [{ prefix: "garden" }] }))[0]] });
	await call("spellkave_define_resource", { bundle: "garden", id: "hp", min_value: 0, max_value: 20 });
	const area = { bundle: "garden", id: "breeze", grant_to: ["garden/hero_1"], action_class: "garden.effect",
		effect: { primitive: "ModifyResource", resource: "garden/hp", delta: "-1", shape: { id: "garden/node", radius: 0 } } };
	expect((await call("spellkave_define_behavior", area)).details).toMatchObject({ ok: true });
	await expect(call("spellkave_define_behavior", { ...area, effect: { ...area.effect, shape: { id: "garden/node", radius: 1.5 } } })).rejects.toThrow("whole number");
	await expect(call("spellkave_define_behavior", { ...area, effect: { ...area.effect, shape: { id: "garden/missing", radius: 0 } } })).rejects.toThrow("define it with spellkave_write_rows first");
	const dir = mkdtempSync(join(tmpdir(), "sk-first-place-"));
	try {
		expect(await createLocalAuthorTarget(dir).applyBatch(toml)).toMatchObject({ ok: true });
	} finally { rmSync(dir, { recursive: true, force: true }); }
});

it("replays every first-place authoring call against earlier calls as live vocabulary, offline", async () => {
	let scratch: string | null = null;
	const installed: Record<string, Record<string, unknown>[]> = {};
	const target: AuthorTarget = {
		kind: "live",
		lookup: (kind, filter) => (installed[kind] ?? []).filter(row =>
			filter?.bundle === undefined || row.bundle_id === filter.bundle),
		resolveRef: (kind, id) => (installed[kind] ?? []).some(row =>
			row[ROW_KIND_NATURAL_KEY[kind]!] === id),
		applyBatch: async () => { throw new Error("recipe replay must not dispatch to a server"); },
	};
	const tools = createAuthorFacingBoundTools({ target, workspace: {
		readToml: () => scratch, writeToml: next => ((scratch = next), "scratch"),
	} }, { host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal });
	for (const [index, { tool: name, params }] of recipeCalls().entries()) {
		const step = `first-place step ${index + 1} (${name})`;
		const tool = tools.find(tool => tool.name === name);
		expect(tool, `${step}: unknown AUTHOR tool`).toBeDefined();
		try {
			const result = await tool!.execute(name, params);
			expect(result.details).toMatchObject({ ok: true });
		} catch (cause) {
			throw new Error(`${step}: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
		}
		expect(scratch, `${step}: no authored rows`).not.toBeNull();
		// Simulate publishing each successful fragment, then use fresh scratch.
		// Use the pinned authoring WASM's row identities when replacing earlier rows.
		const delta = inspectManifest(withoutRedundantScaffoldBundles(scratch!, target)).manifest;
		for (const [kind, rows] of Object.entries(delta)) {
			if (!Array.isArray(rows)) continue;
			const existing = installed[kind] ??= [];
			const key = ROW_KIND_NATURAL_KEY[kind];
			const fields = ROW_KIND_STORAGE_KEY[kind] ?? (key ? [key] : undefined);
			for (const row of rows as Record<string, unknown>[]) {
				const prior = fields ? existing.findIndex(old => fields.every(field => old[field] === row[field])) : -1;
				if (prior < 0) existing.push(row);
				else existing[prior] = row;
			}
		}
		scratch = null;
	}
	expect(installed.action_definitions).toMatchObject([{ action_id: "garden/mark" }]);
	expect(installed.actor_capabilities).toMatchObject([{ actor_entity_key: "garden/hero_1", capability_id: "garden/walk", source: "garden" }]);
	expect(installed.actor_identities ?? []).toEqual([]);
});

it("ranks the empty-world recipe first for first place", () => {
	expect(queryAuthoringDocs("first place")[0]?.item.id).toBe("first-place");
});

it("serves first-place in the author index with its recipe and sections", () => {
	const index = resolveDocsResult({});
	if (index.shape !== "index") throw new Error("expected author index");
	expect([...index.ids, ...selectDocsPages(listAuthoringDocs(), index.groups ?? []).map((doc) => doc.id)]).toContain("first-place");
	const result = answerDocs({ doc: "first-place", full: true });
	expect(result.details).toMatchObject({ shape: "doc", doc: { rel: "first-place" }, metadata: { document_id: "first-place" } });
	expect(result.text).toContain("# Your first place with AUTHOR tools");
	expect(result.text).toContain("sk --profile hero spellkave_manipulate");
	expect(resolveDocsResult({ doc: "first-place", section: "Play it" })).toMatchObject({
		shape: "doc", doc: { rel: "first-place", section: "Play it" },
	});
});

it("every packaged TOML example validates without a content bundle dependency", () => {
	const dir = new URL("../../../spellkave-world-manifest/docs/examples/", import.meta.url);
	for (const name of readdirSync(dir).filter(name => name.endsWith(".toml"))) {
		const toml = readFileSync(new URL(name, dir), "utf8");
		expect(validateManifestToml(toml).filter(d => d.severity === "fatal"), name).toEqual([]);
	}
});
