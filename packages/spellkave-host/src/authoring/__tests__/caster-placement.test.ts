// embedded-manifest: {"category": "schema_object_oracle", "rationale": "Typed workspace placement rows directly prove caster-node validation and precedence over injected target rows."}
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import type { AuthorTarget, AuthorWorkspace } from "@spellkave/author-tools";
import { createAuthorFacingBoundTools } from "@spellkave/author-tools";
import { nodeToolCapability } from "@spellkave/author-tools/node";
import { inspectManifest, renderSchemaManifest } from "@spellkave/world-manifest";
import { describe, expect, it } from "vitest";

const bundle = "caster_placement";
const caster = `${bundle}/caster`;
const node = `${bundle}/hall`;
const params = {
	bundle,
	id: "observe",
	grant_to: [caster],
	action_class: "probe",
	effect: {
		primitive: "OutcomeGraph",
		branches: [
			{
				node: "observed",
				guard: "1 == 1",
				subject: "TargetActor",
				resource: `${bundle}/value`,
				delta: "1",
			},
		],
	},
};

function fixture(liveNode: unknown, workspaceNode?: string) {
	let source: string | null =
		workspaceNode === undefined
			? null
			: renderSchemaManifest({
					schema_version: "1.0.0",
					actor_spatial_locations: [
						{ bundle_id: bundle, entity_key: caster, place_node_id: workspaceNode },
					],
				});
	const before = source;
	const workspace: AuthorWorkspace = {
		readToml: () => source,
		writeToml: (value) => {
			source = value;
			return "memory";
		},
	};
	const target: AuthorTarget = {
		kind: "live",
		resolveRef: () => true,
		lookup: (kind) =>
			kind === "actor_spatial_locations" ? [{ entity_key: caster, place_node_id: liveNode }] : kind === "resource_definitions" ? [{ bundle_id: bundle, resource_definition_id: `${bundle}/value`, display_name: "Value", value_kind: "int", min_value: 0, max_value: 20, recovery_rule: "none" }] : [],
		applyBatch: async () => {
			throw new Error("placement checks must not apply a manifest");
		},
	};
	const tool = createAuthorFacingBoundTools(
		{ workspace, target }, authorInvocation(),
		{ node: nodeToolCapability },
	).find((tool) => tool.name === "spellkave_define_behavior");
	if (!tool) throw new Error("define_behavior tool missing");
	return { tool, before, current: () => source };
}

describe("define_behavior caster placement boundary", () => {
	// keep(K2): malformed adapter node values require an injected target; do not emit them as attachments.
	it.each([
		"",
		" \t ",
		undefined,
		null,
		0,
	])("refuses an unusable live node %j without writing scratch", async (value) => {
		const f = fixture(value);
		await expect(f.tool.execute("unavailable-caster", params)).rejects.toThrow(
			/grant_to.*place_node_id/,
		);
		expect(f.current()).toBe(f.before);
	});

	// keep(K2): inject a visibility-filtered target to pin workspace precedence at the adapter boundary.
	it("uses an explicit workspace node when the live node is unavailable", async () => {
		const f = fixture("", node);
		const result = await f.tool.execute("explicit-caster", params);
		expect(result, JSON.stringify(result)).toMatchObject({ details: { ok: true } });
		const manifest = inspectManifest(f.current() as string).manifest;
		expect(manifest.spatial_niche_attachments).toEqual(
			expect.arrayContaining([expect.objectContaining({ place_node_id: node })]),
		);
	});

	// keep(K2): an injected target proves that invalid workspace placement still takes precedence.
	it("refuses a blank workspace node without falling through to the target", async () => {
		const f = fixture(node, "");
		await expect(f.tool.execute("invalid-workspace-caster", params)).rejects.toThrow(
			/grant_to.*place_node_id.*workspace/,
		);
		expect(f.current()).toBe(f.before);
	});

	// keep(K2): a concrete injected adapter row controls against blanket rejection of target-only placement.
	it("uses a concrete live node", async () => {
		const f = fixture(node);
		const result = await f.tool.execute("placed-caster", params);
		expect(result, JSON.stringify(result)).toMatchObject({ details: { ok: true } });
		const manifest = inspectManifest(f.current() as string).manifest;
		expect(manifest.spatial_niche_attachments).toEqual(
			expect.arrayContaining([expect.objectContaining({ place_node_id: node })]),
		);
	});
});

function authorInvocation() { return { host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal }; }
