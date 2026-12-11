/** Internal validation policy shared with the reference audit guard.
 * Catalogs are safe to borrow whole. Executable rows are selected by authored
 * references and closed transitively, so unrelated target content stays out.
 * The pinned validator has no exported reference-kind catalog; its binary and
 * diagnostic-code audit guards changes to this inventory.
 */
export const VALIDATION_AUGMENT_KINDS = [
	"resource_definitions",
	"entity_definitions",
	"object_state_definitions",
	"tag_value_definitions",
	"capability_definitions",
	"dsl_macro_definitions",
	"modifier_target_definitions",
	"equipment_slot_definitions",
	"substrate_definitions",
	"coordinate_kind_definitions",
	"area_shape_definitions",
	"pose_component_definitions",
	"boundary_definitions",
	"distance_metric_definitions",
	"role_definitions",
	"audience_kind_definitions",
	"extent_kind_definitions",
	"trace_kind_definitions",
] as const;

export const VALIDATION_REFERENCE_KINDS = [
	"combat_grid_blueprints",
	"turn_scheduler",
	"session_definitions",
	"affordance_templates",
	"action_definitions",
	"outcome_templates",
	"consequence_templates",
	"modifier_templates",
	"condition_definitions",
	"roll_tables",
	"location_definitions",
	"outcome_graphs",
	"outcome_graph_nodes",
	"roll_table_entries",
	"entity_port_definitions",
	"consequence_frame_writes",
] as const;
