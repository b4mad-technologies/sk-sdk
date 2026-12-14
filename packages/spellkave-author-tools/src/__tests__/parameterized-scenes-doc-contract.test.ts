// embedded-manifest: {"category": "dynamic_authoring_proof", "rationale": "Executes the page's seed calls from empty scratch, applies them through a captured port and renders using their complete catalog payload; live authority is separately verified."}
import { readFileSync } from "node:fs";
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import { inspectManifest, memoryWorkspace, validateManifestToml } from "@spellkave/world-manifest";
import { describe, expect, it } from "vitest";
import type { ScenePlan } from "../scene-render";
import { createAuthorFacingBoundTools } from "./helpers/authoring";

describe("parameterized-scenes.md — starting recipe", () => {
	// DOC-PROMISE: parameterized-scenes#before-you-start
	it("authors an empty catalog and matching owner, applies the seed and renders both phases", async () => {
		const page = readFileSync(new URL("../../docs/parameterized-scenes.md", import.meta.url), "utf8");
		const blocks = [...page.matchAll(/```json\n([\s\S]*?)\n```/g)].map(match => JSON.parse(match[1]!));
		const calls = blocks.filter(block => "tool" in block) as Array<{
			tool: string; params: Record<string, unknown>;
		}>;
		expect(calls).toHaveLength(9);
		const workspace = memoryWorkspace();
		let applied: string | undefined;
		const tools = createAuthorFacingBoundTools({
			workspace,
			applyDelta: async toml => { applied = toml; return { ok: true }; },
		}, { host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal });
		const tool = (name: string) => {
			const found = tools.find(candidate => candidate.name === name);
			if (!found) throw new Error(`missing AUTHOR tool ${name}`);
			return found;
		};
		let catalog: string | undefined;
		for (const [index, call] of calls.entries()) {
			// The page copies scratch before adding the final trials header.
			if (index === calls.length - 1) catalog = workspace.readToml()!;
			const result = await tool(call.tool).execute(`seed-${index}`, call.params);
			expect(result.details, `seed call ${index + 1}`).toMatchObject({ ok: true });
		}
		expect(catalog).toBeDefined();
		expect(validateManifestToml(catalog!)).toEqual([]);
		const source = inspectManifest(catalog!).manifest as Record<string, unknown>;
		expect(source.bundles).toMatchObject([{ bundle_id: "catalog", depends_on: [] }]);
		expect(source.place_graphs).toMatchObject([{ place_graph_id: "catalog/room" }]);
		expect(source.place_nodes).toMatchObject([{ node_id: "catalog/room/entry", local_id: "entry" }]);
		expect(source.anchor_kind_definitions).toMatchObject([{ kind_id: "place_node", resolution_shape: "PlaceNode" }]);
		expect(source.entity_definitions).toMatchObject([{ entity_def_id: "catalog/target" }]);
		for (const kind of ["entities", "actors", "actor_identities", "action_definitions", "effect_definitions"]) expect(source[kind] ?? []).toEqual([]);

		const seed = workspace.readToml()!;
		expect(validateManifestToml(seed)).toEqual([]);
		expect((await tool("spellkave_apply_manifest_delta").execute("apply", {})).details).toMatchObject({ ok: true });
		expect(applied).toBe(seed);

		const pkg = blocks.find(block => block.format === "spellkave-scene/v1");
		expect(pkg).toBeDefined();
		const rendered = await tool("spellkave_render_scene").execute("render", {
			package: pkg,
			setup_name: "trial-b",
			values: { anchor_id: "catalog/room/entry", counts: { targets: 2 }, bearing_deg: 90 },
			dependencies: [catalog!],
		});
		expect(rendered.details).toMatchObject({ ok: true });
		const plan = (rendered.details as { plan: ScenePlan }).plan;
		expect(plan.generated.graph_id).toBe("trials/trial-b");
		expect(plan.generated.node_ids).toEqual(["trials/trial-b/entry"]);
		expect(plan.generated.entity_keys).toHaveLength(2);
		const owner = (inspectManifest(seed).manifest as { bundles: Record<string, unknown>[] })
			.bundles.find(bundle => bundle.bundle_id === "trials");
		for (const phase of plan.phases) {
			expect(validateManifestToml(phase.validation_toml)).toEqual([]);
			const header = (inspectManifest(phase.toml).manifest as { bundles: Record<string, unknown>[] }).bundles[0]!;
			expect(owner).toMatchObject(header);
		}
		// Exercise and cleanup are excluded: they require a running published world,
		// a separately claimed player seat and additional admitted actions (including
		// graph Despawn). The page's seed creates none of these. This contract
		// proves construction/validation, not server admission or live staging.
		expect(plan).not.toHaveProperty("source_review");

		// Keep the live-only boundary visible alongside the executable seed.
		const optional = page.split("## Exercise and cleanup\n")[1]!;
		expect(optional).toContain("Optional; requires additional live setup.");
		expect(optional).toContain("first-world.md#4-ask-the-dm-to-author-a-body");
		expect(optional).toContain("first-place.md#build-it-all-author-calls");
		expect(optional).toContain("This recipe creates no Despawn");
		expect(optional).toContain("catalog/room/entry");
		expect(optional).toContain("trials/trial-b");
		expect(optional).not.toContain("```");
	});
});
