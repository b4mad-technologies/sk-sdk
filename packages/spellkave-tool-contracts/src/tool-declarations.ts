import { declaredTools } from "./declare-tool";
import type { ToolContract } from "./metadata";
// Loads every schema module and, with it, every declareTool call.
import "./schemas";

// Each tool is declared once with declareTool, beside its parameter schema.
// This module fixes the canonical order and checks it against the declarations.

/** Canonical tool order of `TOOL_CONTRACTS`. */
const TOOL_ORDER: readonly string[] = [
	"spellkave_orient",
	"spellkave_status",
	"spellkave_events",
	"spellkave_self_summary",
	"spellkave_self_states",
	"spellkave_scene",
	"spellkave_scene_detail",
	"spellkave_map",
	"spellkave_move",
	"spellkave_inventory",
	"spellkave_item_detail",
	"spellkave_trace_detail",
	"spellkave_session_status",
	"spellkave_reaction_options",
	"spellkave_intervention_windows",
	"spellkave_react_option",
	"spellkave_suggest_next_action",
	"spellkave_manipulation_context",
	"spellkave_entity",
	"spellkave_entity_container",
	"spellkave_observer_knowledge",
	"spellkave_observer_place_knowledge",
	"spellkave_observer_trace_knowledge",
	"spellkave_traces",
	"spellkave_entity_body",
	"spellkave_actor_principals",
	"spellkave_communicate",
	"spellkave_sense_context",
	"spellkave_sense",
	"spellkave_session_open",
	"spellkave_session_close",
	"spellkave_session_move",
	"spellkave_end_turn",
	"spellkave_manipulate",
	"spellkave_release_claim",
	"spellkave_wake_up",
	"spellkave_offer_control",
	"spellkave_withdraw_control",
	"spellkave_take_npc_control",
	"spellkave_return_npc_control",
	"spellkave_docs",
	"spellkave_query",
	"spellkave_eval",
	"spellkave_map_graph",
	"spellkave_declare_inexpressible",
	"spellkave_note_doc_gap",
	"spellkave_author_place",
	"spellkave_link_places",
	"spellkave_bind_edge_affordance",
	"spellkave_set_movement_default",
	"spellkave_attach_map_layer",
	"spellkave_annotate_place",
	"spellkave_define_resource",
	"spellkave_place_entity",
	"spellkave_remove_entity",
	"spellkave_place_actor",
	"spellkave_bind_actor",
	"spellkave_tag_entity",
	"spellkave_equip_item",
	"spellkave_stow_item",
	"spellkave_define_behavior",
	"spellkave_define_entity_type",
	"spellkave_define_roll_table",
	"spellkave_define_modifier_target",
	"spellkave_define_condition",
	"spellkave_define_niche",
	"spellkave_define_affordance",
	"spellkave_define_capability",
	"spellkave_define_consequence",
	"spellkave_define_action",
	"spellkave_define_session",
	"spellkave_define_action_verb",
	"spellkave_define_bundle",
	"spellkave_define_trace_kind",
	"spellkave_set_metadata",
	"spellkave_write_rows",
	"spellkave_apply_manifest_delta",
	"spellkave_export",
	"spellkave_diff",
	"spellkave_applyset_diff",
	"spellkave_applyset_apply",
	"spellkave_can_i",
	"spellkave_explain",
	"spellkave_get",
	"spellkave_describe",
	"spellkave_grant_role",
	"spellkave_revoke_role",
	"spellkave_list_grants",
	"spellkave_export_grants",
	"spellkave_prepare_hand_over",
	"spellkave_hand_over_role",
	"spellkave_render_scene",
	"spellkave_stage_scene",
	"spellkave_pace_time",
	"spellkave_acting_context",
];

const declared = declaredTools();
const unlisted = [...declared.keys()].filter((name) => !TOOL_ORDER.includes(name));
const undeclared = TOOL_ORDER.filter((name) => !declared.has(name));
if (unlisted.length > 0 || undeclared.length > 0 || TOOL_ORDER.length !== declared.size) {
	throw new Error(
		`Spellkave tool order and declarations disagree (unlisted: ${unlisted.join(", ") || "none"}; undeclared: ${undeclared.join(", ") || "none"}).`,
	);
}

/** Every declared tool contract, in canonical order. */
export const TOOL_DECLARATIONS: readonly ToolContract[] = TOOL_ORDER.map(
	(name) => declared.get(name) as ToolContract,
);

/** Looks up a declared tool contract by exact name. */
export function findToolDeclaration(name: string): ToolContract | undefined {
	return declared.get(name);
}
