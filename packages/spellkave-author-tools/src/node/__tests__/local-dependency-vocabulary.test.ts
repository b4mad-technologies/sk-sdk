// embedded-manifest: {"category": "schema_object_oracle", "rationale": "A dependency holding one row per vocabulary kind and one referencing write each show which references resolve across bundles."}
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import { inspectManifest, renderSchemaManifest } from "@spellkave/world-manifest";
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
	...(bundle_id === "rules"
		? {
				tag_prefixes: [
					{ prefix: "rules", target_kind: "tag_value_definitions", natural_key_field: "tag" },
				],
			}
		: {}),
});

const channel = (bundle_id: string, id: string, resets_on: string) => ({
	bundle_id,
	id,
	resets_on,
	off_turn_eligible: false,
	pool_ms_per_round: 6000,
});

const rules: Rows = {
	area_shape_definitions: [{ bundle_id: "rules", shape_id: "rules/cube", geometry: "Cube", parameter_schema_json: "{}" }],
	pose_component_definitions: [{ bundle_id: "rules", component_id: "rules/elevation", unit: "level_index" }],
	combat_grid_blueprints: [{
		bundle_id: "rules", blueprint_id: "rules/grid", cell_shape_id: "rules/cube",
		elevation_component_id: "rules/elevation", width: 2, height: 2, cell_size_m: 1.5,
		edge_affordance_template_id: "rules/affordance/step", accepts_stacked_occupancy: true,
	}],
	tag_value_definitions: [
		{
			bundle_id: "rules",
			tag: "rules.roll_bias.advantage",
			prefix: "rules",
			description: "Advantage.",
		},
	],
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
	consequence_templates: [
		{
			bundle_id: "rules",
			template_id: "rules/consequence/rest",
		},
	],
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
async function write(kind: string, row: Record<string, unknown>, workspaceRows: Rows = {}) {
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
	let scratch = renderSchemaManifest({
		schema_version: "1.0.0",
		bundles: [header("adventure", ["rules"])],
		...workspaceRows,
	});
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
	const details = result.details as {
		ok: boolean;
		diagnostics?: { code: string; severity: string; message: string }[];
	};
	return { ...details, persisted: inspectManifest(scratch).manifest };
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
		["combat grid", "session_definitions", (id: string) => ({ session_def_id: "adventure/session", combat_grid_blueprint_id: id }), "rules/grid", "MF-VAL-280"],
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

// All relational tag rows name exact vocabulary members. Their parent rows
// live in the scratch workspace; only the tag declaration lives in `rules`.
const tagParents: Rows = {
	entity_definitions: [
		{
			bundle_id: "adventure",
			entity_def_id: "adventure/entity",
			display_name: "Entity",
		},
	],
	object_state_definitions: [
		{
			bundle_id: "adventure",
			state_id: "adventure/state",
			display_name: "State",
			target_kind: "Any",
		},
	],
	capability_definitions: [
		{
			bundle_id: "adventure",
			capability_id: "adventure/capability",
			actor_kind: "Any",
			display_name: "Capability",
			description: "d",
		},
	],
	niche_definitions: [
		{
			bundle_id: "adventure",
			niche_id: "adventure/niche",
			display_name: "Niche",
			description: "d",
			provider: "entity",
		},
	],
	outcome_templates: [
		{
			bundle_id: "adventure",
			outcome_template_id: "adventure/outcome",
			display_name: "Outcome",
			outcome_bool: true,
		},
	],
	action_definitions: [
		{
			bundle_id: "adventure",
			action_id: "adventure/action",
			display_name: "Action",
			required_capability: "adventure/capability",
			on_success: "adventure/outcome",
		},
	],
	resource_definitions: [
		{
			bundle_id: "adventure",
			resource_definition_id: "adventure/resource",
			display_name: "Resource",
			min_value: 0,
			max_value: 1,
			recovery_rule: "",
			value_kind: "Int",
		},
	],
	roll_tables: [
		{
			bundle_id: "adventure",
			roll_table_id: "adventure/table",
			display_name: "Table",
			result_kind: "outcome",
		},
	],
	roll_table_entries: [
		{
			roll_table_id: "adventure/table",
			roll_table_entry_id: "adventure/entry",
			weight: 1,
			authored_order: 0,
			result_ref: "adventure/outcome",
		},
	],
	modifier_target_definitions: [
		{
			bundle_id: "adventure",
			target_id: "adventure/axis",
			display_name: "Axis",
			shape: "Numeric",
		},
	],
	modifier_templates: [
		{
			bundle_id: "adventure",
			modifier_template_id: "adventure/modifier",
			display_name: "Modifier",
			applies_to: "adventure/axis",
			predicate_source: "1 == 1",
			modifier_expression_source: "let bonus = 1; bonus",
		},
	],
	condition_definitions: [
		{
			bundle_id: "adventure",
			condition_definition_id: "adventure/condition",
			display_name: "Condition",
			gate_predicate_source: "1 == 1",
		},
	],
	entities: [
		{
			bundle_id: "adventure",
			entity_key: "adventure/instance",
			kind: "item",
			name: "Instance",
			place_node_id: "",
			entity_def_id: "adventure/entity",
		},
	],
};

const tagReferences = [
	["entity_definition_tag", "entity_def_id", "adventure/entity"],
	["object_state_definition_tag", "state_id", "adventure/state"],
	["capability_definition_tag", "capability_id", "adventure/capability"],
	["niche_definition_tag", "niche_id", "adventure/niche"],
	["outcome_template_tag", "outcome_template_id", "adventure/outcome"],
	["action_definition_tag", "action_id", "adventure/action"],
	["resource_definition_tag", "resource_definition_id", "adventure/resource"],
	["roll_table_tag", "roll_table_id", "adventure/table"],
	["roll_table_entry_tag", "roll_table_entry_id", "adventure/entry"],
	["modifier_template_tag", "modifier_template_id", "adventure/modifier"],
	["condition_definition_tag", "condition_definition_id", "adventure/condition"],
	["entity_tag", "entity_key", "adventure/instance"],
] as const;

describe("tag rows referencing a dependency's exact vocabulary", () => {
	it.each(tagReferences)("resolves %s without persisting borrowed definitions", async (kind, field, id) => {
		const answer = await write(kind, { [field]: id, tag: "rules.roll_bias.advantage" }, tagParents);
		expect(answer.diagnostics).toEqual([]);
		expect(answer.ok).toBe(true);
		expect(answer.persisted.tag_value_definitions ?? []).toEqual([]);
		expect(answer.persisted.bundles).toMatchObject([header("adventure", ["rules"])]);
		expect(answer.persisted.bundles).toHaveLength(1);
	});

	it.each(tagReferences)("still rejects an undefined tag in %s", async (kind, field, id) => {
		const answer = await write(kind, { [field]: id, tag: "rules.roll_bias.missing" }, tagParents);
		expect(answer.ok).toBe(false);
		expect(answer.diagnostics).toEqual(
			expect.arrayContaining([
				expect.objectContaining({ code: "MF-VAL-300", severity: "fatal" }),
			]),
		);
	});
});

// The validator schema explicitly excludes grants from exact tag vocabulary.
it("keeps tag_capability_grant tags open", async () => {
	const answer = await write("tag_capability_grant", {
		capability_id: "rules/capability/read",
		tag: "rules.roll_bias.undeclared",
	});
	expect(answer.diagnostics).toEqual([]);
	expect(answer.ok).toBe(true);
});
