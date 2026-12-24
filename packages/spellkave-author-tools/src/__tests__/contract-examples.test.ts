// Every AUTHOR contract example is shown to the model as a call it can copy.
// Run each one through the real tool against an in-memory scratch workspace
// (no node, no files) and check that it is accepted and does what its
// description says.
import { TOOL_CONTRACTS, type ToolExample } from "@spellkave/tool-contracts";
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import { inspectManifest } from "@spellkave/world-manifest";
import { describe, expect, it } from "vitest";
import type { AuthorTarget } from "../author-target";
import type { AuthorToolContext } from "../authoring";
import { createSpatialFixtureBoundTools } from "./helpers/authoring";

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
	const tools = createSpatialFixtureBoundTools({ workspace }, invocation());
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
const PLACED_KEYS: readonly (readonly string[])[] = [
	["aoe_blast/caster_1", "aoe_blast/caster_2"],
	["aoe_blast/lever"],
];

async function runPlacementExample(example: ToolExample, index: number) {
	const keys = PLACED_KEYS[index]!;
	const { tools, toml } = await placementWorkspace();
	const result = await tools.find((tool) => tool.name === "spellkave_place")!.execute(`example-${index}`, example.args as never);
	const details = result.details as { ok?: boolean; entity_keys?: string[] };
	expect(details, JSON.stringify(details)).toMatchObject({ ok: true, entity_keys: keys });
	for (const key of keys) expect(example.description).toContain(key);
	// Display names the description quotes, such as 'Caster 1', are written as given.
	for (const [, displayName] of example.description.matchAll(/'([^']+)'/g)) expect(toml()).toContain(`"${displayName}"`);
	// Actor rows exist exactly when the example places actors.
	const actorRows = (toml().match(/^\[\[actors\]\]$/gm) ?? []).length;
	expect(actorRows).toBe(example.args.as === "actor" ? keys.length : 0);
}

/**
 * Runs a define_behavior example after the first placement example, which places the caster
 * `aoe_blast/caster_1` the behavior examples grant to.
 */
async function runBehaviorExample(example: ToolExample, index: number) {
	const { tools, toml } = await placementWorkspace();
	const run = (name: string, args: object, id: string) => tools.find((tool) => tool.name === name)!.execute(id, args as never);
	await run("spellkave_place", examples("spellkave_place")[0]!.args, "setup-caster");
	const result = await run("spellkave_define_behavior", example.args, `example-${index}`);
	expect(result.details, JSON.stringify(result.details)).toMatchObject({ ok: true });
	const actionId = /action (\S+\/cast_\w+)/.exec(example.description)?.[1];
	expect(actionId, "the description names the generated action").toBeDefined();
	expect(toml()).toContain(`action_id = "${actionId}"`);
	expect(toml()).toMatch(/actor_capabilities\]\]\n[^[]*entity_key = "aoe_blast\/caster_1"/);
	const effect = example.args.effect as { primitive: string };
	if (index === 0) {
		// The slot cost creates its pool; each actor in the node-ball area gets its own save.
		expect(toml()).toContain('resource_definition_id = "aoe_blast/slot"');
		expect(toml()).toContain("ForEachActorInRadius");
		expect(toml()).toContain('shape_params_json = \'{"ball_radius": 0}\'');
		expect(toml()).toContain('predicate_source = "d20 < 13"');
		expect(toml()).toContain("0 - 1d6");
	} else {
		// One outcome per branch, each with its own guard and resource change.
		expect(effect.primitive).toBe("OutcomeGraph");
		expect(toml()).toContain('guard_predicate_source = "d20 >= 13"');
		expect(toml()).toContain('guard_predicate_source = "1 == 1"');
		expect(toml()).toContain("0 - 4d4");
		expect(toml()).toContain("0 - 2d4");
		expect(toml()).toContain('outcome_template_id = "aoe_blast/cast_acid_arrow/graph/hit"');
		expect(toml()).toContain('outcome_template_id = "aoe_blast/cast_acid_arrow/graph/miss"');
	}
}

/** A workspace holding the capability and the place niche the action-chain examples name. */
async function actionChainWorkspace() {
	const { tools, toml } = await placementWorkspace();
	const run = (name: string, args: object, id: string) => tools.find((tool) => tool.name === name)!.execute(id, args as never);
	const traceKinds = await run("spellkave_write_rows", {
		bundle: "aoe_blast", kind: "trace_kind_definitions",
		rows: ["trap_triggered", "trap_disarmed"].map((kind_id) => ({ kind_id, bundle_id: "aoe_blast", location_kinds: "place_node" })),
	}, "setup-trace-kinds");
	expect(traceKinds.details).toMatchObject({ ok: true });
	await run("spellkave_define_capability", { bundle: "aoe_blast", id: "trigger/plate", actor_kind: "entity", description: "Can trip the plate." }, "setup-capability");
	await run("spellkave_define_niche", { bundle: "aoe_blast", id: "trap/plate", description: "A hidden plate.", attachments: [{ node: "aoe_blast/arena/fringe" }] }, "setup-niche");
	const rows = (kind: string) => ((inspectManifest(toml()).manifest as Record<string, unknown>)[kind] ?? []) as Record<string, unknown>[];
	return { run, rows };
}

async function runConsequenceExample(example: ToolExample, index: number) {
	const { run, rows } = await actionChainWorkspace();
	const result = await run("spellkave_define_consequence", example.args, `example-${index}`);
	expect(result.details, JSON.stringify(result.details)).toMatchObject({ ok: true, template_id: "aoe_blast/trap/plate/success" });
	expect(example.description).toContain("aoe_blast/trap/plate/success");
	const writes = rows("consequence_frame_writes").filter((row) => row.template_id === "aoe_blast/trap/plate/success");
	expect(writes).toMatchObject([{ ordinal: 0, frame_write: { Inscribe: { kind: "trap_triggered" } } }]);
}

async function runActionVerbExample(example: ToolExample, index: number) {
	const { run, rows } = await actionChainWorkspace();
	const result = await run("spellkave_define_action_verb", example.args, `example-${index}`);
	const action = `aoe_blast/${example.args.id as string}`;
	expect(result.details, JSON.stringify(result.details)).toMatchObject({
		ok: true,
		action_id: action,
		outcome_template_id: `${action}/outcome`,
		template_id: `${action}/affordance`,
		consequence_template_id: `${action}/success`,
	});
	expect(example.description).toContain(action);
	expect(example.description).toContain(`${action}/success`);
	expect(rows("affordance_templates").find((row) => row.template_id === `${action}/affordance`)).toMatchObject({ niche_id: example.args.niche_id });
	const writes = rows("consequence_frame_writes").filter((row) => row.template_id === `${action}/success`);
	if (index === 0) {
		expect(writes).toHaveLength(0);
	} else {
		// The capability niche is written with provider 'actor'; the consequence gets one Inscribe.
		expect(rows("niche_definitions").find((row) => row.niche_id === "capability:aoe_blast/trigger/plate")).toMatchObject({ provider: "actor" });
		expect(writes).toMatchObject([{ ordinal: 0, frame_write: { Inscribe: { kind: "trap_disarmed" } } }]);
	}
}

/** Runs the define_condition example after writing the modifier target it names. */
async function runConditionExample(example: ToolExample, index: number) {
	const { tools, toml } = await placementWorkspace();
	const run = (name: string, args: object, id: string) => tools.find((tool) => tool.name === name)!.execute(id, args as never);
	await run("spellkave_define_modifier_target", { bundle: "aoe_blast", target_id: "aoe_blast/attack_roll", shape: "Numeric" }, "setup-target");
	const result = await run("spellkave_define_condition", example.args, `example-${index}`);
	expect(result.details, JSON.stringify(result.details)).toMatchObject({ ok: true, condition_definition_id: "aoe_blast/blinded" });
	for (const id of ["aoe_blast/blinded", "aoe_blast/blinded/attack_penalty", "aoe_blast/attack_roll", "Disadvantage"]) {
		expect(example.description).toContain(id);
	}
	const rows = (kind: string) => ((inspectManifest(toml()).manifest as Record<string, unknown>)[kind] ?? []) as Record<string, unknown>[];
	expect(rows("condition_definitions").find((row) => row.condition_definition_id === "aoe_blast/blinded")).toMatchObject({
		modifier_template_id: "aoe_blast/blinded/attack_penalty",
	});
	expect(rows("modifier_templates")).toMatchObject([
		{ modifier_template_id: "aoe_blast/blinded/attack_penalty", applies_to: "aoe_blast/attack_roll", delta_kind: "Disadvantage" },
	]);
}

/** Runs an explore example against the placement workspace through the CLI's file reader. */
async function runQueryExample(example: ToolExample, index: number) {
	// Flat mode, which every host serves: no exploration reader is wired.
	const tools = createSpatialFixtureBoundTools({ workspace: memoryWorkspace() }, invocation());
	const run = (name: string, args: object, id: string) => tools.find((tool) => tool.name === name)!.execute(id, args as never);
	await run("spellkave_author_place", {
		bundle: "aoe_blast",
		nodes: [{ id: "aoe_blast/arena/center", name: "Arena Center" }, { id: "aoe_blast/arena/fringe", name: "Arena Fringe" }],
		edges: [],
	}, "setup-place");
	const result = await run("spellkave_query", example.args, `example-${index}`);
	const details = result.details as { shape?: string; items?: { id: string }[] };
	expect(details, JSON.stringify(details)).toMatchObject({ shape: "list" });
	const ids = (details.items ?? []).map((item) => item.id);
	for (const [id] of example.description.matchAll(/aoe_blast\/\S*\w/g)) expect(ids).toContain(id);
	expect(example.description).toContain(`'${example.args.pattern as string}'`);
}

async function runEvalExample(example: ToolExample, index: number) {
	const tools = createSpatialFixtureBoundTools({ workspace: memoryWorkspace() }, invocation());
	const result = await tools.find((tool) => tool.name === "spellkave_eval")!.execute(`example-${index}`, example.args as never);
	const details = result.details as { ok?: boolean; value?: unknown; draws?: { value: number }[] };
	expect(details, JSON.stringify(details)).toMatchObject({ ok: true, value: { type: "Bool", value: true } });
	expect(details.draws?.map((draw) => draw.value)).toEqual(example.args.dice);
	expect(example.description).toContain("value: true");
}

/** Runs a write_rows example in an empty workspace: the rows are saved with the bundle filled in. */
async function runWriteRowsExample(example: ToolExample, index: number) {
	const workspace = memoryWorkspace();
	const tools = createSpatialFixtureBoundTools({ workspace }, invocation());
	const result = await tools.find((tool) => tool.name === "spellkave_write_rows")!.execute(`example-${index}`, example.args as never);
	const bundle = example.args.bundle as string;
	expect(result.details, JSON.stringify(result.details)).toMatchObject({ ok: true, kind: example.args.kind, bundle });
	const manifest = inspectManifest(workspace.readToml() ?? "").manifest as Record<string, unknown>;
	const rows = manifest[example.args.kind as string] as Record<string, unknown>[];
	const ids = [...example.description.matchAll(/'([^']+\/[^']+)'/g)].map(([, id]) => id);
	expect(ids.length).toBeGreaterThan(0);
	// The id sits in the kind's own key column, e.g. `id` or `outcome_graph_id`.
	for (const id of ids) expect(rows.find((row) => Object.values(row).includes(id))).toMatchObject({ bundle_id: bundle });
	// Every kind named in `also` is saved by the same call.
	for (const group of (example.args.also ?? []) as { kind: string; rows: object[] }[]) {
		expect(manifest[group.kind]).toMatchObject(group.rows);
	}
	expect(example.description).toContain(`'${bundle}'`);
}

/**
 * One runner per tool that declares examples: it calls the real tool offline and checks what
 * the example's description says. A declared example without a runner fails below, so no
 * example reaches a model without being executed.
 */
const RUNNERS: Record<string, (example: ToolExample, index: number) => Promise<void>> = {
	spellkave_place: runPlacementExample,
	spellkave_define_behavior: runBehaviorExample,
	spellkave_define_consequence: runConsequenceExample,
	spellkave_define_condition: runConditionExample,
	spellkave_define_action_verb: runActionVerbExample,
	spellkave_query: runQueryExample,
	spellkave_eval: runEvalExample,
	spellkave_write_rows: runWriteRowsExample,
	spellkave_explain: async (example, index) => {
		const tools = createSpatialFixtureBoundTools({ workspace: memoryWorkspace(), target: vocabularyTarget() }, invocation());
		const result = await tools.find((tool) => tool.name === "spellkave_explain")!.execute(`example-${index}`, example.args as never);
		expect(result.details).toMatchObject({ ok: true, kind: example.args.kind });
	},
};

// Every declared example of every role, not only AUTHOR: PLAYER and DM examples are refused
// by the tool-contracts test, and would fail here too for want of a runner.
const declared = TOOL_CONTRACTS.filter((tool) => tool.examples?.length);

describe("contract examples run offline", () => {
	it("has no runner for a tool without examples", () => {
		expect(Object.keys(RUNNERS).filter((name) => !declared.some((tool) => tool.name === name))).toEqual([]);
	});

	for (const tool of declared) {
		tool.examples!.forEach((example, index) => {
			it(`${tool.name} examples[${index}] runs and does what its description says`, async () => {
				const run = RUNNERS[tool.name];
				if (run === undefined) {
					expect.fail(
						`${tool.name} declares examples, but no offline test executes them. Add a runner to RUNNERS ` +
							"in this file that calls the real tool and checks what each example's description says.",
					);
				}
				await run(example, index);
			});
		});
	}
});
