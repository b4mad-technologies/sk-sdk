// embedded-manifest: {"category": "schema_object_oracle", "rationale": "A dependency holding one row per vocabulary kind and one referencing write each show which references resolve across bundles."}
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import { renderSchemaManifest } from "@spellkave/world-manifest";
import { afterEach, describe, expect, it } from "vitest";
import { createAuthorFacingBoundTools } from "../../__tests__/helpers/authoring";
import { createLocalAuthorTarget } from "../authoring/local-target";

type Rows = Record<string, Record<string, unknown>[]>;

const header = (bundle_id: string, depends_on: string[]) => ({
	bundle_id,
	display_name: bundle_id,
	author: "test",
	version: "1",
	depends_on,
});

const channel = (bundle_id: string, id: string, resets_on: string) => ({
	bundle_id,
	id,
	resets_on,
	off_turn_eligible: false,
	pool_ms_per_round: 6000,
});

const rules: Rows = {
	// A kind that already resolves across bundles. Borrowing it brings `rules`'s
	// header into validation, which makes a missing reference fatal, not trusted.
	capability_definitions: [
		{
			bundle_id: "rules",
			capability_id: "rules/capability/read",
			actor_kind: "Any",
			display_name: "Read",
			description: "d",
		},
	],
	boundary_definitions: [
		{ bundle_id: "rules", id: "turn_start", description: "Turn starts." },
		{ bundle_id: "rules", id: "rules/boundary/rest", description: "A rest ends." },
		{ bundle_id: "rules", id: "rules/boundary/never", description: "Nothing fires this." },
	],
	distance_metric_definitions: [
		{ bundle_id: "rules", metric_id: "rules/metric/chebyshev", metric_shape: "Chebyshev" },
	],
	role_definitions: [
		{
			bundle_id: "rules",
			role_id: "rules/role/keeper",
			display_name: "Keeper",
			description: "Keeps the rules.",
			capability_ids: [],
		},
	],
	audience_kind_definitions: [
		{
			bundle_id: "rules",
			audience_kind_id: "rules/audience/whisper",
			resolution_shape: "DirectedTrace",
			description: "One listener.",
		},
	],
	extent_kind_definitions: [
		{
			bundle_id: "rules",
			kind_id: "rules/extent/shelf",
			resolution_shape: "Bundle",
			description: "One bundle.",
		},
	],
	economy_channel_definitions: [channel("rules", "rules/channel/rest", "rules/boundary/rest")],
	affordance_templates: [
		{
			bundle_id: "rules",
			template_id: "rules/affordance/step",
			display_name: "Step",
			niche_id: "rules/niche",
			capability_id: "rules/capability/read",
			predicate_bool: true,
			predicate_source: "",
			accepts_global_storm: false,
			locality_class: "",
			reads_occupancy: false,
			stratification_ok: true,
			outcome_template_id: "",
			description: "d",
		},
	],
	consequence_templates: [{ bundle_id: "rules", template_id: "rules/consequence/rest" }],
	consequence_frame_writes: [
		{
			template_id: "rules/consequence/rest",
			ordinal: 0,
			frame_write: { FireBoundary: { boundary_id: "rules/boundary/rest", scope: "Actor" } },
		},
	],
};

let dir = "";
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

/** Write rows into bundle `adventure`, which depends on `rules`, through a local target. */
async function write(kind: string, row: Record<string, unknown>) {
	dir = fs.mkdtempSync(join(tmpdir(), "sk-dependency-vocabulary-"));
	for (const [id, depends_on, rows] of [
		["rules", [], rules],
		["adventure", ["rules"], {}],
	] as const) {
		fs.mkdirSync(join(dir, id));
		fs.writeFileSync(
			join(dir, id, "manifest.toml"),
			renderSchemaManifest({
				schema_version: "1.0.0",
				bundles: [header(id, [...depends_on])],
				...rows,
			}),
		);
	}
	let scratch: string | null = null;
	const tools = createAuthorFacingBoundTools(
		{
			workspace: { readToml: () => scratch, writeToml: (next) => ((scratch = next), "scratch") },
			target: createLocalAuthorTarget(join(dir, "adventure")),
		},
		{ host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal },
	);
	const tool = tools.find((tool) => tool.name === "spellkave_write_rows");
	if (!tool) throw new Error("write_rows tool missing");
	const result = await tool.execute("write", { kind, rows: [row], bundle: "adventure" } as never);
	return result.details as {
		ok: boolean;
		diagnostics?: { code: string; severity: string; message: string }[];
	};
}

const fatal = async (kind: string, row: Record<string, unknown>) =>
	((await write(kind, row)).diagnostics ?? []).filter((d) => d.severity === "fatal");

const binding = (role_id: string, extent_kind_ref: string) => ({
	binding_id: "adventure/binding",
	role_id,
	subject: "$sender",
	extent_kind_ref,
	extent_ref: "adventure",
	description: "d",
});

const grid = (distance_metric_id: string) => ({
	blueprint_id: "adventure/grid",
	cell_shape_id: "adventure/shape",
	width: 2,
	height: 2,
	cell_size_m: 1.5,
	distance_metric_id,
	edge_affordance_template_id: "adventure/step",
	edge_affordance_bindings_json: "{}",
	edge_overrides_json: "[]",
	accepts_stacked_occupancy: true,
});

const prompt = (audience_kind_ref: string) => ({
	prompt_def_id: "adventure/prompt",
	audience_kind_ref,
	source_selector: "true",
	response_action_ids: [],
	contract_version: 1,
	open_predicate_source: "",
	accepts_global_storm: false,
});

const affordance = (spends_channel: string) => ({
	template_id: "adventure/affordance",
	display_name: "Act",
	niche_id: "adventure/niche",
	capability_id: "",
	spends_channel,
	predicate_bool: true,
	predicate_source: "",
	accepts_global_storm: false,
	locality_class: "",
	reads_occupancy: false,
	stratification_ok: true,
	outcome_template_id: "",
	description: "d",
});

describe("a write that references a dependency's vocabulary", () => {
	it.each(["turn_start", "rules/boundary/rest"])("resolves boundary %s", async (boundary) => {
		const answer = await write(
			"economy_channel_definitions",
			channel("adventure", "adventure/channel", boundary),
		);
		expect(answer.diagnostics).toEqual([]);
		expect(answer.ok).toBe(true);
	});

	it("still rejects an undefined boundary", async () => {
		expect(
			await fatal("economy_channel_definitions", channel("adventure", "adventure/channel", "adventure/boundary/typo")),
		).toMatchObject([{ code: "MF-VAL-230" }]);
	});

	it("still rejects a boundary that nothing in scope fires", async () => {
		expect(
			await fatal(
				"economy_channel_definitions",
				channel("adventure", "adventure/channel", "rules/boundary/never"),
			),
		).toMatchObject([{ code: "MF-VAL-351" }]);
	});

	// The probe rows are deliberately incomplete elsewhere, so these look only
	// for the one diagnostic that names the reference.
	it.each([
		["distance metric", "combat_grid_blueprints", grid, "rules/metric/chebyshev", "MF-VAL-332"],
		[
			"role",
			"role_bindings",
			(id: string) => binding(id, "place_graph"),
			"rules/role/keeper",
			"MF-VAL-369",
		],
		[
			"extent kind",
			"role_bindings",
			(id: string) => binding("adventure/role", id),
			"rules/extent/shelf",
			"MF-VAL-101",
		],
		["audience kind", "prompt_definitions", prompt, "rules/audience/whisper", "MF-VAL-101"],
		["economy channel", "affordance_templates", affordance, "rules/channel/rest", "MF-VAL-234"],
		[
			"grid step template",
			"combat_grid_blueprints",
			(id: string) => ({ ...grid("rules/metric/chebyshev"), edge_affordance_template_id: id }),
			"rules/affordance/step",
			"MF-VAL-284",
		],
	] as const)("resolves the dependency's %s and still rejects an undefined one", async (_, kind, row, id, code) => {
		const naming = async (reference: string) =>
			(await fatal(kind, row(reference))).filter(
				(d) => d.code === code && d.message.includes(`'${reference}'`),
			);
		expect(await naming(id)).toEqual([]);
		fs.rmSync(dir, { recursive: true, force: true });
		expect(await naming("adventure/typo")).toHaveLength(1);
	});
});
