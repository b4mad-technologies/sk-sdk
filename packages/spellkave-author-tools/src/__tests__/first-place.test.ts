// embedded-manifest: {"category": "dynamic_authoring_proof", "rationale": "Runs every first-place recipe call and validates the resulting local manifest."}
import { readFileSync, readdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import { inspectManifest, memoryWorkspace, validateManifestToml } from "@spellkave/world-manifest";
import { queryAuthoringDocs } from "../docs-corpus";
import { expect, it } from "vitest";
import type { AuthorTarget } from "../author-target";
import { answerDocs, resolveDocsResult } from "../authoring";
import { createAuthorFacingBoundTools } from "./helpers/authoring";
import { createLocalAuthorTarget } from "../node/authoring/local-target";

/** Every `kind` of an Inscribe effect anywhere in the manifest. */
function inscribedTraceKinds(value: unknown): string[] {
	if (typeof value !== "object" || value === null) return [];
	return Object.entries(value).flatMap(([key, child]) =>
		key === "Inscribe" ? [(child as { kind: string }).kind] : inscribedTraceKinds(child));
}

// Local only: the page's live play steps (create the player, look, move, mark)
// need a running world, which CI does not have.
it("runs every first-place recipe call from an empty workspace and applies locally", async () => {
	const page = readFileSync(new URL("../../docs/first-place.md", import.meta.url), "utf8");
	const workspace = memoryWorkspace();
	const tools = createAuthorFacingBoundTools({ workspace }, {
		host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal,
	});
	const calls = [...page.matchAll(/```json\n([\s\S]*?)\n```/g)].map(match => JSON.parse(match[1]!));
	expect(calls.length).toBeGreaterThan(10);
	for (const { tool: name, params } of calls) {
		const tool = tools.find(t => t.name === name);
		expect(tool, name).toBeDefined();
		const result = await tool!.execute(name, params);
		expect(result.details, name).toMatchObject({ ok: true });
	}
	const toml = workspace.readToml()!;
	expect(validateManifestToml(toml).filter(d => d.severity === "fatal")).toEqual([]);
	const manifest = inspectManifest(toml).manifest as Record<string, unknown>;
	expect(manifest.bundles).toMatchObject([{ bundle_id: "garden", depends_on: [] }]);
	expect(manifest.movement_defaults).toMatchObject([{ bundle_id: "garden", affordance_template_id: "garden/step" }]);
	expect(manifest.actor_capabilities).toMatchObject([{ capability_id: "garden/walk" }]);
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

it("replays first-place define_trace_kind then a later action verb against live vocabulary", async () => {
	const page = readFileSync(new URL("../../docs/first-place.md", import.meta.url), "utf8");
	const calls = [...page.matchAll(/```json\n([\s\S]*?)\n```/g)].map(match => JSON.parse(match[1]!));
	let scratch: string | null = null;
	let installed: Record<string, unknown> = {};
	const target: AuthorTarget = {
		kind: "live", lookup: kind => (installed[kind] ?? []) as Record<string, unknown>[],
		resolveRef: (kind, id) => ((installed[kind] ?? []) as Record<string, unknown>[]).some(row => Object.values(row).includes(id)), applyBatch: async () => ({ ok: true }),
	};
	const tools = createAuthorFacingBoundTools({ target, workspace: {
		readToml: () => scratch, writeToml: next => ((scratch = next), "scratch"),
	} }, { host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal });
	for (const { tool: name, params } of calls) {
		const result = await tools.find(tool => tool.name === name)!.execute(name, params);
		expect(result.details, name).toMatchObject({ ok: true });
		if (name === "spellkave_define_trace_kind") {
			installed = inspectManifest(scratch!).manifest;
			expect(installed.trace_kind_definitions).toMatchObject([{ kind_id: "garden/mark" }]);
			// Simulate applying that batch and starting a fresh scratch workspace.
			scratch = null;
		}
		if (name === "spellkave_define_action_verb") {
			const manifest = inspectManifest(scratch!).manifest;
			expect(manifest.action_definitions).toMatchObject([{ action_id: "garden/mark" }]);
			expect(manifest.trace_kind_definitions ?? []).toEqual([]);
			return;
		}
	}
	throw new Error("first-place recipe lost its mark action");
});

it("ranks the empty-world recipe first for first place", () => {
	expect(queryAuthoringDocs("first place")[0]?.item.id).toBe("first-place");
});

it("serves first-place as the author start page with its recipe and sections", () => {
	const index = resolveDocsResult({});
	if (index.shape !== "index") throw new Error("expected author index");
	expect(index.ids[0]).toBe("first-place");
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
