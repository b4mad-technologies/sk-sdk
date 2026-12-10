// Every AUTHOR contract example is shown to the model as a call it can copy.
// Run each one through the real tool against an in-memory scratch workspace
// (no node, no files) and check that it is accepted and does what its
// description says.
import { TOOL_CONTRACTS, type ToolExample } from "@spellkave/tool-contracts";
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import { describe, expect, it } from "vitest";
import type { AuthorTarget } from "../author-target";
import type { AuthorToolContext } from "../authoring";
import { createAuthorFacingBoundTools } from "./helpers/authoring";

const invocation = () => ({ host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal });

function memoryWorkspace(): AuthorToolContext["workspace"] {
	let toml: string | null = null;
	return { readToml: () => toml, writeToml: (next) => { toml = next; return "<memory>"; } };
}

/** Read-only stand-in for an authored bundle that defines the dm role and a capability. */
function vocabularyTarget(): AuthorTarget {
	const rows: Record<string, Record<string, unknown>[]> = {
		role_definitions: [
			{ role_id: "dm", bundle_id: "core", display_name: "DM", description: "", capability_ids: ["frontier.pace_time"] },
		],
		capability_definitions: [
			{ capability_id: "frontier.pace_time", bundle_id: "core", actor_kind: "", display_name: "Pace time", description: "" },
		],
	};
	return {
		kind: "local",
		lookup: (kind) => rows[kind] ?? [],
		resolveRef: () => false,
		applyBatch: async () => { throw new Error("read only"); },
	};
}

/** A fresh workspace holding the place nodes and resource the placement examples use. */
async function placementWorkspace() {
	const workspace = memoryWorkspace();
	const tools = createAuthorFacingBoundTools({ workspace }, invocation());
	const run = (name: string, args: object) => tools.find((tool) => tool.name === name)!.execute(`setup-${name}`, args as never);
	await run("spellkave_author_place", {
		bundle: "aoe_blast",
		nodes: [{ id: "aoe_blast/arena/center", name: "Arena Center" }, { id: "aoe_blast/arena/fringe", name: "Arena Fringe" }],
		edges: [],
	});
	await run("spellkave_define_resource", { bundle: "aoe_blast", id: "hp", display_name: "Hit Points", min_value: 0, max_value: 30 });
	return { tools, toml: () => workspace.readToml() ?? "" };
}

const examples = (name: string): readonly ToolExample[] => TOOL_CONTRACTS.find((tool) => tool.name === name)?.examples ?? [];

// The keys each placement example's description promises, in placement order.
const PLACED_KEYS: Record<string, readonly (readonly string[])[]> = {
	spellkave_place_entity: [
		["aoe_blast/torch_1", "aoe_blast/torch_2"],
		["aoe_blast/lever", "aoe_blast/stone_1", "aoe_blast/stone_2"],
	],
	spellkave_place_actor: [
		["aoe_blast/mage"],
		["aoe_blast/target_1", "aoe_blast/target_2", "aoe_blast/target_3"],
	],
};

describe("AUTHOR contract examples run offline", () => {
	it("covers every AUTHOR tool that declares examples", () => {
		const declared = TOOL_CONTRACTS.filter((tool) => tool.roles.includes("AUTHOR") && tool.examples?.length).map(({ name }) => name);
		expect(declared.sort()).toEqual([...Object.keys(PLACED_KEYS), "spellkave_explain"].sort());
	});

	for (const [name, keys] of Object.entries(PLACED_KEYS)) {
		examples(name).forEach((example, index) => {
			it(`${name} examples[${index}] places the keys its description names`, async () => {
				const { tools, toml } = await placementWorkspace();
				const result = await tools.find((tool) => tool.name === name)!.execute(`example-${index}`, example.args as never);
				const details = result.details as { ok?: boolean; entity_keys?: string[] };
				expect(details, JSON.stringify(details)).toMatchObject({ ok: true, entity_keys: keys[index] });
				for (const key of keys[index]!) expect(example.description).toContain(key.split("/").pop());
				// Display names the description quotes, such as 'Torch 1', are written as given.
				for (const [, displayName] of example.description.matchAll(/'([^']+)'/g)) expect(toml()).toContain(`"${displayName}"`);
			});
		});
	}

	examples("spellkave_explain").forEach((example, index) => {
		it(`spellkave_explain examples[${index}] explains an authored entry`, async () => {
			const tools = createAuthorFacingBoundTools({ workspace: memoryWorkspace(), target: vocabularyTarget() }, invocation());
			const result = await tools.find((tool) => tool.name === "spellkave_explain")!.execute(`example-${index}`, example.args as never);
			expect(result.details).toMatchObject({ ok: true, kind: example.args.kind });
		});
	});
});
