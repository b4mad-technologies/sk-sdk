// embedded-manifest: {"category":"schema_object_oracle","rationale":"Minimal dependency definitions isolate each audited reference kind and its transitive dependencies."}
import { describe, expect, it } from "vitest";
import type { AuthorTarget } from "../author-target";
import { validateScratchAgainstTarget } from "../authoring-verbs";

type Rows = Record<string, Record<string, unknown>[]>;
const header = (bundle_id: string, depends_on: string[] = []) => ({ bundle_id, depends_on, display_name: bundle_id, author: "test", version: "1" });
const definitions: Rows = {
	bundles: [header("rules")],
	capability_definitions: [{ bundle_id: "rules", capability_id: "rules/read", display_name: "Read", actor_kind: "Any", description: "" }],
	area_shape_definitions: [{ bundle_id: "rules", shape_id: "rules/cube", geometry: "Cube", parameter_schema_json: "{}" }],
	pose_component_definitions: [{ bundle_id: "rules", component_id: "rules/elevation", unit: "level_index" }],
	combat_grid_blueprints: [{ bundle_id: "rules", blueprint_id: "rules/grid", cell_shape_id: "rules/cube", elevation_component_id: "rules/elevation", width: 2, height: 2, edge_affordance_template_id: "rules/step", accepts_stacked_occupancy: true }],
	affordance_templates: [{ bundle_id: "rules", template_id: "rules/step", display_name: "Step", niche_id: "rules/path", capability_id: "rules/read", outcome_template_id: "rules/outcome", predicate_source: "true == true", accepts_global_storm: false, locality_class: "Local", reads_occupancy: false, stratification_ok: true, description: "" }],
	niche_definitions: [{ bundle_id: "rules", niche_id: "rules/path", display_name: "Path", provider: "place", description: "" }],
	outcome_templates: [{ bundle_id: "rules", outcome_template_id: "rules/outcome", display_name: "Outcome", outcome_bool: true, consequence_template_id: "rules/consequence" }],
	consequence_templates: [{ bundle_id: "rules", template_id: "rules/consequence" }],
	action_definitions: [{ bundle_id: "rules", action_id: "rules/action", display_name: "Act", required_capability: "rules/read", on_success: "rules/consequence" }],
	session_definitions: [{ bundle_id: "rules", session_def_id: "rules/session", combat_grid_blueprint_id: "rules/grid" }],
	entity_port_definitions: [{ bundle_id: "rules", entity_def_id: "rules/item", slot_id: "rules/out", direction: "out" }],
	outcome_graphs: [{ bundle_id: "rules", outcome_graph_id: "rules/graph", display_name: "Graph", root_node_id: "start", max_depth: 2, max_nodes: 2, max_draws: 2 }],
	outcome_graph_nodes: [{ outcome_graph_id: "rules/graph", outcome_graph_node_id: "rules/graph/start", node_id: "start", terminal: true }],
	location_definitions: [{ bundle_id: "rules", location_def_id: "rules/location", display_name: "Location" }],
	turn_scheduler: [{ bundle_id: "rules", id: "rules/order", scheduler_kind: "round_robin", active: false }],
	modifier_target_definitions: [{ bundle_id: "rules", target_id: "rules/axis", display_name: "Axis", shape: "Numeric" }],
	modifier_templates: [{ bundle_id: "rules", modifier_template_id: "rules/modifier", display_name: "Modifier", applies_to: "rules/axis", predicate_source: "true == true", modifier_expression_source: "1" }],
	condition_definitions: [{ bundle_id: "rules", condition_definition_id: "rules/condition", display_name: "Condition", gate_predicate_source: "true == true" }],
	roll_tables: [{ bundle_id: "rules", roll_table_id: "rules/table", display_name: "Table", result_kind: "int" }],
	entity_definitions: [{ bundle_id: "rules", entity_def_id: "rules/item", display_name: "Item" }],
};

const consequence = (frame_write: object): Rows => ({
	consequence_templates: [{ bundle_id: "adventure", template_id: "adventure/consequence" }],
	consequence_frame_writes: [{ template_id: "adventure/consequence", ordinal: 0, frame_write }],
});
const probes = [
	["session_definitions", "rules/session", "MF-VAL-101", (id: string): Rows => consequence({ OpenSession: { session_def_id: id } })],
	["combat_grid_blueprints", "rules/grid", "MF-VAL-280", (id: string): Rows => ({ session_definitions: [{ bundle_id: "adventure", session_def_id: "adventure/session", combat_grid_blueprint_id: id }] })],
	["turn_scheduler", "rules/order", "MF-VAL-241", (id: string): Rows => ({ session_definitions: [{ bundle_id: "adventure", session_def_id: "adventure/session", turn_scheduler_id: id }] })],
	["affordance_templates", "rules/step", "MF-VAL-284", (id: string): Rows => ({ combat_grid_blueprints: [{ ...definitions.combat_grid_blueprints![0], bundle_id: "adventure", blueprint_id: "adventure/grid", edge_affordance_template_id: id }] })],
	["action_definitions", "rules/action", "MF-VAL-101", (id: string): Rows => ({ prompt_definitions: [{ bundle_id: "adventure", prompt_def_id: "adventure/prompt", audience_kind_ref: "place_node", source_selector: "true", response_action_ids: [id], contract_version: 1 }] })],
	["action_definitions through an outcome", "rules/action", "MF-VAL-221", (id: string): Rows => ({
		affordance_templates: [{ ...definitions.affordance_templates![0], bundle_id: "adventure", template_id: "adventure/step", outcome_template_id: "adventure/outcome" }],
		outcome_templates: [{ bundle_id: "adventure", outcome_template_id: "adventure/outcome", display_name: "Outcome", outcome_bool: true, manipulation_action_id: id }],
	})],
	["location_definitions", "rules/location", "MF-VAL-101", (id: string): Rows => ({ location_traces: [{ location_def_id: id, trace_kind_id: "mark" }] })],
	["entity_port_definitions", "rules/out", "MF-VAL-408", (id: string): Rows => ({ ...consequence({ InsertItem: { destination: { MachinePort: { machine_port_ref: "machine_port_key:adventure/machine", slot_id: id } } } }), entities: [{ bundle_id: "adventure", entity_key: "adventure/machine", kind: "item", name: "Machine", entity_def_id: "rules/item", place_node_id: "" }] })],
	["outcome_graphs", "rules/graph", "MF-VAL-258", (id: string): Rows => ({ outcome_graph_nodes: [{ outcome_graph_id: id, outcome_graph_node_id: "adventure/node", node_id: "finish", terminal: true }] })],
	["modifier_templates", "rules/modifier", "MF-VAL-310", (id: string): Rows => ({ entity_definition_equip_modifier: [{ bundle_id: "adventure", entity_def_id: "rules/item", modifier_template_id: id }] })],
	["consequence_templates", "rules/consequence", "MF-VAL-311", (id: string): Rows => ({ entity_definitions: [{ bundle_id: "adventure", entity_def_id: "adventure/item", display_name: "Item", on_equip_consequence_id: id }] })],
	["condition_definitions", "rules/condition", "MF-VAL-101", (id: string): Rows => ({ target_conditions: [{ condition_definition_id: id, target_kind: "entity", target_id: 1 }] })],
	["roll_tables", "rules/table", "MF-VAL-211", (id: string): Rows => ({ condition_definitions: [{ bundle_id: "adventure", condition_definition_id: "adventure/condition", display_name: "Condition", gate_predicate_source: `roll_table('${id}') > 0` }] })],
	["outcome_templates", "rules/outcome", "MF-VAL-210", (id: string): Rows => ({ roll_tables: [{ bundle_id: "adventure", roll_table_id: "adventure/table", display_name: "Table", result_kind: "outcome_graph" }], roll_table_entries: [{ roll_table_id: "adventure/table", roll_table_entry_id: "adventure/entry", weight: 1, authored_order: 0, result_ref: id }] })],
] as const;

describe.each(["local", "live"] as const)("reference closure through a %s target", kind => {
	it.each(probes)("resolves %s and rejects an unknown reference", (_, id, code, probe) => {
		const target: AuthorTarget = { kind, lookup: kind => definitions[kind] ?? [], resolveRef: () => true, applyBatch: async () => ({ ok: true }) };
		const validate = (id: string) => {
			const manifest = { schema_version: "1.0.0", bundles: [header("adventure", ["rules"])], ...probe(id) };
			const before = JSON.stringify(manifest);
			const diagnostics = validateScratchAgainstTarget(manifest, target);
			expect(JSON.stringify(manifest)).toBe(before);
			return diagnostics;
		};
		expect(validate(id).filter(d => d.code === code && d.message.includes(id))).toEqual([]);
		expect(validate("adventure/missing").filter(d => d.code === code && d.message.includes("adventure/missing"))).toHaveLength(1);
	});
	it("uses an admitted grid as reference facts when its live step's channel catalog is unavailable", () => {
		const target: AuthorTarget = { kind, lookup: kind => kind === "affordance_templates"
			? definitions.affordance_templates!.map(row => ({ ...row, spends_channel: "rules/already-admitted-channel" }))
			: definitions[kind] ?? [], resolveRef: () => true, applyBatch: async () => ({ ok: true }) };
		const manifest = { schema_version: "1.0.0", bundles: [header("adventure", ["rules"])], ...probes[1][3]("rules/grid") };
		expect(validateScratchAgainstTarget(manifest, target).filter(d => d.severity === "fatal")).toEqual([]);
		const missing = { ...manifest, ...probes[1][3]("adventure/missing") };
		expect(validateScratchAgainstTarget(missing, target).map(d => d.code)).toContain("MF-VAL-280");
	});
	it("does not resurrect a replaced consequence's old trailing writes during validation", () => {
		const target: AuthorTarget = { kind, lookup: kind => kind === "consequence_frame_writes" ? [{
			template_id: "adventure/consequence", ordinal: 1,
			frame_write: { ModifyResource: { resource: "rules/missing", target_ref: "Actor", delta_source: "1" } },
		}] : definitions[kind] ?? [], resolveRef: () => true, applyBatch: async () => ({ ok: true }) };
		const manifest = { schema_version: "1.0.0", bundles: [header("adventure", ["rules"])], ...consequence({ Inscribe: { kind: "spatial_environment_state", location_kind: "binding", location_ref: "ActorSpatialRef", payload_json: "{}" } }) };
		expect(validateScratchAgainstTarget(manifest, target).filter(d => d.severity === "fatal")).toEqual([]);
	});
	it("resolves an authored graph's root node from the target and still rejects a missing root", () => {
		const target: AuthorTarget = { kind, lookup: kind => definitions[kind] ?? [], resolveRef: () => true, applyBatch: async () => ({ ok: true }) };
		const manifest = { schema_version: "1.0.0", bundles: [header("adventure", ["rules"])], outcome_graphs: [{ ...definitions.outcome_graphs![0], bundle_id: "adventure" }], outcome_graph_nodes: [{ outcome_graph_id: "rules/graph", outcome_graph_node_id: "adventure/finish", node_id: "finish", terminal: true }] };
		expect(validateScratchAgainstTarget(manifest, target).filter(d => d.severity === "fatal")).toEqual([]);
		const missingRoot: AuthorTarget = { ...target, lookup: kind => kind === "outcome_graph_nodes" ? [] : target.lookup(kind) };
		expect(validateScratchAgainstTarget(manifest, missingRoot).map(d => d.code)).toContain("MF-VAL-259");
	});
	it("borrows a session's grid, step, outcome and consequence to a fixed point", () => {
		const target: AuthorTarget = { kind, lookup: kind => definitions[kind] ?? [], resolveRef: () => true, applyBatch: async () => ({ ok: true }) };
		const diagnostics = validateScratchAgainstTarget({ schema_version: "1.0.0", bundles: [header("adventure", ["rules"])], ...probes[0][3]("rules/session") }, target);
		expect(diagnostics.filter(d => d.severity === "fatal")).toEqual([]);
	});
});
