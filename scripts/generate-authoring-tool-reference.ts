// Generates `packages/spellkave-world-manifest/docs/tool-reference.md` from the
// ACTUAL AUTHOR tool registry (#1968 "docs as testable promises",
// layer 3a) — `authorFacingToolDefinitions` in
// `@spellkave/author-tools`. The DSL grammar and manifest format are
// published in the server reference docs, reachable from the documentation
// index; packaged copies ship in `@spellkave/validate-wasm/docs/`.
// This tool reference comes from the tool's own TypeBox schema, walked
// structurally, so names, labels, descriptions and parameter shapes do not
// drift as they would with hand-copied prose.
//
// `authoring-verbs.ts` (the tool bodies) is owned by a parallel #1968 track —
// this script only ever IMPORTS from it (read-only), never edits it.
//
// The rendering primitives (schema walk, TOC entry, section) live in
// `./tool-reference-render.ts`, shared with
// `scripts/generate-player-tool-reference.ts` — the PLAYER/operator +
// explorer-meta sibling registries (#1968) — so both pages render from the
// SAME structural walk instead of two hand-copied implementations.
//
// Regenerate: npx tsx scripts/generate-authoring-tool-reference.ts
// CI guard: pnpm docs:check runs this with --check via scripts/docs-check.mjs.
//
// #1968 follow-up ("expose host-supported tool prompt metadata" + "docs as
// testable promises, executed examples"): every AUTHOR tool that declares
// `exampleParams` (`ToolDefinition.exampleParams`, `tool-registry.ts`) gets
// its example call EXECUTED here, against a single shared bespoke in-memory
// `AuthorWorkspace` (NOT a live node, NOT the fast-lane seed) — the SAME
// "fireball" worked-example sequence `__tests__/authoring-verbs.test.ts`
// already proves offline (author_place -> define_resource -> spawn ->
// bind_actor -> define_behavior), extended to every other offline-authorable
// verb. Execution runs in a hand-picked DEPENDENCY-SAFE order (`EXAMPLE_
// EXECUTION_ORDER`, below) — independent of the rendered section order,
// which stays `authorFacingToolDefinitions`' own registration order — so a
// later verb (e.g. spellkave_define_affordance) can reference an id an
// EARLIER-registered verb didn't happen to author yet (e.g. spellkave_
// define_capability, which registers AFTER it). `spellkave_apply_manifest_
// delta` is the one AUTHOR tool with no `exampleParams` (it REQUIRES a live
// connection/target) — it renders an honest "requires an active connection"
// marker instead of a fabricated result.
//
// A tool that declares contract `examples` runs every example's `args` here, in
// order; `exampleParams` remains only for tools without contract examples.
import { readFile, writeFile } from "node:fs/promises";
import { writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import {
	AUTHOR_FINDINGS_STATE_WHERE,
	AUTHOR_PLACE_TOOL,
	type AuthorFacingToolDefinition,
	authorFacingToolDefinitions,
	type AuthorToolContext,
	type AuthorWorkspace,
	BIND_ACTOR_TOOL,
	DECLARE_INEXPRESSIBLE_TOOL,
	DEFINE_ACTION_TOOL,
	DEFINE_ACTION_VERB_TOOL,
	DEFINE_AFFORDANCE_TOOL,
	DEFINE_BEHAVIOR_TOOL,
	DEFINE_CAPABILITY_TOOL,
	DEFINE_CONDITION_TOOL,
	DEFINE_CONSEQUENCE_TOOL,
	DEFINE_ENTITY_TYPE_TOOL,
	DEFINE_MODIFIER_TARGET_TOOL,
	DEFINE_NICHE_TOOL,
	DEFINE_RESOURCE_TOOL,
	DEFINE_ROLL_TABLE_TOOL,
	DIFF_MANIFEST_TOOL,
	DOCS_TOOL,
	EQUIP_ITEM_TOOL,
	NOTE_DOC_GAP_TOOL,
	PLACE_TOOL,
	QUERY_TOOL,
	STOW_ITEM_TOOL,
	WRITE_ROWS_TOOL,
} from "../packages/spellkave-author-tools/src/index.ts";
import type { NodeToolCapabilities } from "../packages/spellkave-tool-contracts/src/runtime/index.ts";
import { nodeToolCapability as canonicalNodeToolCapability } from "../packages/spellkave-author-tools/src/node/index.ts";
import { assertNoFatalFindings } from "./lib/authoring-example-findings.ts";
import { tidy, tocEntry, toolSection, type ToolExampleRender } from "./tool-reference-render";

const OUTPUT_PATH = "packages/spellkave-world-manifest/docs/tool-reference.md";

/** A bespoke in-memory scratch workspace — no fs, no live node, no fast-lane seed. */
function offlineWorkspace(): AuthorWorkspace {
	let current: string | null = null;
	return {
		readToml: () => current,
		writeToml: (toml: string) => {
			current = toml;
			return "<in-memory doc-generation workspace>";
		},
	};
}

/**
 * Execution order for `exampleParams` — dependency-safe, NOT the rendered
 * section order (`authorFacingToolDefinitions` stays registration-order for
 * that). Several verbs need something a LATER-registered verb authors:
 * spellkave_query's example inspects the resource pool spellkave_define_
 * resource authors, spellkave_define_affordance's example references the
 * capability spellkave_define_capability authors, and (#1968 backlog B-3)
 * spellkave_define_action's example references BOTH the capability
 * spellkave_define_capability authors AND the consequence spellkave_define_
 * consequence authors — all moved earlier here.
 */
const EXAMPLE_EXECUTION_ORDER: readonly string[] = [
	DOCS_TOOL,
	DECLARE_INEXPRESSIBLE_TOOL,
	NOTE_DOC_GAP_TOOL,
	AUTHOR_PLACE_TOOL,
	DEFINE_RESOURCE_TOOL,
	PLACE_TOOL,
	BIND_ACTOR_TOOL,
	STOW_ITEM_TOOL,
	EQUIP_ITEM_TOOL,
	DEFINE_BEHAVIOR_TOOL,
	DEFINE_ENTITY_TYPE_TOOL,
	DEFINE_ROLL_TABLE_TOOL,
	// Writes the modifier target spellkave_define_condition's example names.
	DEFINE_MODIFIER_TARGET_TOOL,
	DEFINE_CONDITION_TOOL,
	DEFINE_CAPABILITY_TOOL,
	DEFINE_CONSEQUENCE_TOOL,
	DEFINE_ACTION_TOOL,
	DEFINE_NICHE_TOOL,
	// #1968 battle-test finding #40: needs BOTH DEFINE_CAPABILITY_TOOL's and
	// DEFINE_NICHE_TOOL's own examples already authored (required_capability +
	// niche_id) — moved after the latter, the later of the two dependencies.
	DEFINE_ACTION_VERB_TOOL,
	DEFINE_AFFORDANCE_TOOL,
	WRITE_ROWS_TOOL,
	QUERY_TOOL,
	DIFF_MANIFEST_TOOL,
];

/** Minimal structural shape this module needs from a `ToolDefinition` to execute its example — avoids importing the internal `ToolDefinition`/`TSchema` types, which the package does not expose publicly. */
type ExampleRunnable = {
	name: string;
	examples?: readonly { args: unknown }[];
	exampleParams?: unknown;
	run: (
		context: AuthorToolContext,
		params: unknown,
		toolCallId: string,
		capabilities: NodeToolCapabilities,
	) => Promise<{ details: unknown }>;
};

/** The calls this page executes, in order: every contract example, else `exampleParams`. */
function exampleCalls(def: ExampleRunnable): readonly unknown[] | undefined {
	if (def.examples === undefined || def.examples.length === 0) {
		return def.exampleParams === undefined ? undefined : [def.exampleParams];
	}
	if (def.exampleParams !== undefined) {
		throw new Error(
			`${def.name} declares contract examples and exampleParams; drop exampleParams, this page runs the examples.`,
		);
	}
	return def.examples.map((example) => example.args);
}

async function computeExamples(): Promise<ReadonlyMap<string, readonly ToolExampleRender[]>> {
	const byName = new Map<string, AuthorFacingToolDefinition>(
		authorFacingToolDefinitions.map((def) => [def.name, def]),
	);
	// The SDK's hosts keep findings in their local findings log; show that
	// normal answer. The stub only answers the receipt and writes nothing.
	const context: AuthorToolContext = {
		workspace: offlineWorkspace(),
		onFinding: () => ({ recorded: true, where: AUTHOR_FINDINGS_STATE_WHERE }),
	};
	const examples = new Map<string, ToolExampleRender[]>();

	for (const name of EXAMPLE_EXECUTION_ORDER) {
		const def = byName.get(name) as ExampleRunnable | undefined;
		const calls = def === undefined ? undefined : exampleCalls(def);
		if (def === undefined || calls === undefined) continue;
		if (name === AUTHOR_PLACE_TOOL) {
			const writeRows = byName.get(WRITE_ROWS_TOOL) as ExampleRunnable;
			for (const [kind, row] of [
				["coordinate_kind_definitions", { coordinate_kind_id: "aoe_blast/local", encoding: "GraphLocal", description: "Local coordinates" }],
				["substrate_definitions", { substrate_id: "outdoor", coordinate_kind_id: "aoe_blast/local", description: "Outdoor ground" }],
				["area_shape_definitions", { shape_id: "aoe_blast/area/node_ball", geometry: "NodeBall", parameter_schema_json: '{"ball_radius":"u32"}', description: "Node extent" }],
				["pose_component_definitions", { component_id: "elevation", unit: "level_index", description: "Elevation" }],
			] as const) {
				const seed = await writeRows.run(context, { bundle: "aoe_blast", kind, rows: [row] }, "doc-spatial-setup", { node: canonicalNodeToolCapability });
				assertNoFatalFindings(kind, seed.details);
			}
			const seed = await writeRows.run(context, {
				bundle: "aoe_blast", kind: "bundles", rows: [{ bundle_id: "aoe_blast", display_name: "Arena", author: "docs", version: "1", depends_on: [], tag_prefixes: [{ prefix: "aoe_blast" }], default_extent_shape_id: "aoe_blast/area/node_ball", default_extent_params_json: '{"ball_radius":0}' }],
			}, "doc-bundle-setup", { node: canonicalNodeToolCapability });
			assertNoFatalFindings("spatial bundle setup", seed.details);
		}
		// Walking is authored vocabulary too; seed it before binding the actor.
		if (name === BIND_ACTOR_TOOL) {
			const writeRows = byName.get(WRITE_ROWS_TOOL) as ExampleRunnable;
			const seed = await writeRows.run(
				context,
				{
					bundle: "aoe_blast",
					kind: "capability_definitions",
					rows: [{
						capability_id: "aoe_blast/walk",
						bundle_id: "aoe_blast",
						actor_kind: "entity",
						display_name: "Walk",
						description: "Move on foot.",
					}],
				},
				"doc-example-seed-walk",
				{ node: canonicalNodeToolCapability },
			);
			assertNoFatalFindings("walking-capability setup", seed.details);
		}
		// Equipment slots are authored vocabulary in epoch 3. Keep the fixture
		// in the example's own bundle and validate setup just like visible calls.
		if (name === EQUIP_ITEM_TOOL) {
			const writeRows = byName.get(WRITE_ROWS_TOOL) as ExampleRunnable;
			const seed = await writeRows.run(
				context,
				{
					bundle: "aoe_blast",
					kind: "equipment_slot_definitions",
					rows: [
						{ slot_id: "aoe_blast/slot/main_hand", bundle_id: "aoe_blast", label: "Main Hand" },
					],
				},
				"doc-example-seed-equipment-slot",
				{ node: canonicalNodeToolCapability },
			);
			assertNoFatalFindings("equipment-slot setup", seed.details);
		}
		// MF-VAL-417: the consequence example inscribes authored trace vocabulary.
		if (name === DEFINE_CONSEQUENCE_TOOL) {
			const writeRows = byName.get(WRITE_ROWS_TOOL) as ExampleRunnable;
			const seed = await writeRows.run(context, {
				bundle: "aoe_blast",
				kind: "trace_kind_definitions",
				rows: ["trap_triggered", "trap_disarmed"].map((kind_id) => ({ kind_id, bundle_id: "aoe_blast", location_kinds: "place_node", description: "A pressure plate event." })),
			}, "doc-example-seed-trace-kind", { node: canonicalNodeToolCapability });
			assertNoFatalFindings("trace-kind setup", seed.details);
		}
		const rendered: ToolExampleRender[] = [];
		for (const [index, params] of calls.entries()) {
			const result = await def.run(
				context,
				params,
				calls.length === 1 ? `doc-example-${name}` : `doc-example-${name}-${index}`,
				{ node: canonicalNodeToolCapability },
			);
			assertNoFatalFindings(name, result.details);
			// This generated page is itself part of the corpus digest. Snapshotting the
			// current digest here would create a revision feedback loop. Preserve the
			// executed result shape while explicitly marking this illustrative field.
			const stableResult = JSON.parse(JSON.stringify(result.details, (key, value) =>
				key === "corpus_revision" ? "<packaged-corpus-revision>" : value,
			));
			rendered.push({ kind: "executed", params, result: stableResult });
		}
		examples.set(name, rendered);
	}

	// Every AUTHOR tool without an example call needs a live connection/target
	// (today: spellkave_apply_manifest_delta) — never fabricate a result.
	for (const def of authorFacingToolDefinitions) {
		if (!examples.has(def.name) && exampleCalls(def as ExampleRunnable) === undefined) {
			examples.set(def.name, [{ kind: "requires_connection" }]);
		}
	}
	return examples;
}

function renderDoc(examples: ReadonlyMap<string, readonly ToolExampleRender[]>): string {
	const sections = authorFacingToolDefinitions
		.map((def) => toolSection(
			def.name === DEFINE_CONDITION_TOOL ? {
				...def,
				description: def.description + "\n\nSupply an explicit `stacking_rule` id or inline `stacking` definition, " +
					"and an explicit `remove_time_policy` id or inline `remove_policy` definition. Omitting either pair is refused; " +
					"there are no defaults. Use ids for rows defined in your own bundle. Use `spellkave_write_rows` for " +
					"`stacking_discipline_definitions` and `condition_remove_policy_definitions`, or supply them here in " +
					"`stacking` and `remove_policy`. See [the complete condition example](patterns/cross-party-capability-gate.md#toml-example).",
			} : def,
			examples.get(def.name),
		))
		.join("\n\n");
	const toc = authorFacingToolDefinitions.map(tocEntry).join("\n");
	// Membership lives at `authorFacingToolDefinitions` / `AUTHOR_TOOL_NAMES`.
	// Do not put a roster length in this heading — even a derived `${length}`
	// still ships as a prose count that steers readers (sk-jay0.7.15.7;
	// earlier #1968 round 6 already learned a hardcoded "16-verb" title goes
	// stale).
	return tidy(`---
title: "Tool reference — AUTHOR surface"
summary: "Generated schema reference for the AUTHOR verb registry (\`authorFacingToolDefinitions\` / \`AUTHOR_TOOL_NAMES\`), walked structurally from their own TypeBox parameters."
kind: reference
tags: [verb, tool, schema, parameter, reference, agent]
audience: author
---

# Tool reference — AUTHOR surface

<!-- GENERATED by scripts/generate-authoring-tool-reference.ts. Do not edit by hand. -->

This page is generated directly from \`authorFacingToolDefinitions\`
(\`packages/spellkave-author-tools/src/authoring.ts\`) — the SAME TypeBox
parameter schemas a host binds to \`createAuthorFacingTools\` and hands to an
agent's tool-calling loop. Every name, required/optional flag, type, default,
and description below is the tool's own runtime schema, not hand-copied prose:
if a verb's parameters change, this page changes with it (the
\`pnpm docs:check\` CI gate fails the build otherwise). Every tool below that declares an offline-executable
example also carries a real, EXECUTED "Example" call + result — never
hand-typed — run against a bespoke in-memory scratch workspace by this
generator; a tool whose \`run\` requires a live connection instead carries an
honest "requires an active connection" marker.
Corpus revision fields use \`<packaged-corpus-revision>\` here to avoid hashing a
page containing its own digest; actual docs responses carry the current digest.

For a narrative walkthrough of the calling PATTERN (which verbs to call in
what order, smart defaults, stage-then-commit), see
[\`getting-started-with-verbs.md\`](../../spellkave-author-tools/docs/getting-started-with-verbs.md). For the
underlying TOML row shapes these verbs write, see
\`manifest-format\` (shipped as \`@spellkave/validate-wasm/docs/manifest-format.md\`). For the PLAYER/DM tool surface —
a different audience, not served through \`spellkave_docs\` — see
[the player and DM tool reference](https://sdk.docs.spellkave.com/docs/reference/player-tools).

## Tools, in registration order

${toc}

${sections}
`);
}

async function checkFile(path: string, expected: string): Promise<boolean> {
	let actual: string;
	try {
		actual = await readFile(path, "utf8");
	} catch {
		console.error(`${path} is missing; run: npx tsx scripts/generate-authoring-tool-reference.ts`);
		return false;
	}
	if (actual !== expected) {
		console.error(`${path} is stale; run: npx tsx scripts/generate-authoring-tool-reference.ts`);
		return false;
	}
	return true;
}

async function main(): Promise<void> {
	const check = process.argv.includes("--check");
	const examples = await computeExamples();
	const doc = renderDoc(examples);

	if (check) {
		const ok = await checkFile(OUTPUT_PATH, doc);
		process.exitCode = ok ? 0 : 1;
		// Internal receipt: only after execution assertions AND exact output comparison.
		// The parent binds this scope to its checkout revision and check date.
		if (ok && process.argv.includes("--evidence-fd=3")) {
			const calls = [...examples.values()].flat().filter(example => example.kind === "executed").length;
			writeFileSync(3, JSON.stringify({ source: OUTPUT_PATH, sha256: createHash("sha256").update(doc).digest("hex"), scope: "offline-author-calls", calls }));
		}
		return;
	}

	await writeFile(OUTPUT_PATH, doc, "utf8");
	console.log(`[authoring-tool-reference] wrote ${OUTPUT_PATH}`);
}

await main();
