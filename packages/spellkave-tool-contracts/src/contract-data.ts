import { TOOL_DECLARATIONS } from "./tool-declarations";

/**
 * Canonical role labels used by presentation rosters.
 */
export const TOOL_ROLES = ["PLAYER", "DM", "AUTHOR"] as const;
/**
 * Role label selecting an offline presentation roster, rather than proof of live authority.
 */
export type ToolRole = (typeof TOOL_ROLES)[number];

/**
 * Execution scheduling hints carried by tool descriptors.
 */
export const TOOL_EXECUTION_MODES = ["parallel", "sequential"] as const;
/**
 * Descriptor scheduling hint for parallel or sequential execution.
 */
export type ToolExecutionMode = (typeof TOOL_EXECUTION_MODES)[number];

/**
 * Optional positional argument order and documented command examples projected by CLI hosts.
 */
export interface ToolCliMetadata {
	positionals?: readonly string[];
	examples?: readonly { command: string; description: string }[];
}

/**
 * One example call: arguments that validate against the tool's own parameter schema and a
 * one-line description of what the call does. Hosts that present a tool to a model append
 * the examples to the description (see `modelToolDescription`); the stored `description`
 * stays prose.
 */
export interface ToolExample {
	args: Readonly<Record<string, unknown>>;
	description: string;
}

/**
 * Groups of AUTHOR tools that belong together, each with a one-line purpose. Every AUTHOR
 * tool declares exactly one group; PLAYER and DM tools declare none. The groups feed the
 * generated reference pages, {@link toolContractsForGroups} and the opt-in on-demand tool
 * loading in `tool-loading.ts`, where a session starts with `core` and loads the others.
 */
export const TOOL_GROUPS = [
	{ id: "core", purpose: "Read docs and the manifest, write rows, build and link places, place entities, bind actors and apply a delta." },
	{ id: "inventory", purpose: "Stow, equip, tag, remove and describe placed entities." },
	{ id: "catalog", purpose: "Define entity types, resources, capabilities, conditions, modifier targets, roll tables, trace kinds and niches." },
	{ id: "actions", purpose: "Define behaviors, action verbs, actions, affordances, consequences and sessions, and evaluate DSL expressions." },
	{ id: "map", purpose: "Draw the place graph, attach map layers, write metadata, bind edge affordances and set movement defaults." },
	{ id: "release", purpose: "Diff, export and apply manifests." },
	{ id: "access", purpose: "Grant, revoke, list, export and hand over runtime roles, and ask what a caller may do." },
	{ id: "scenes", purpose: "Render and stage scenes." },
	{ id: "feedback", purpose: "Report a documentation gap or something the manifest cannot express." },
] as const;
/**
 * Closed set of tool group ids, in {@link TOOL_GROUPS} order.
 */
export type ToolGroup = (typeof TOOL_GROUPS)[number]["id"];
/**
 * Tool group ids in presentation order.
 */
export const TOOL_GROUP_IDS: readonly ToolGroup[] = TOOL_GROUPS.map((group) => group.id);

/**
 * Plain JSON-compatible object representation of a tool parameter schema.
 */
export type SerializedToolSchema = Record<string, unknown>;

/**
 * Portable tool descriptor data: schema, admission, presentation, scheduling and optional
 * prompt/CLI metadata.
 */
export interface ToolContractData {
	name: string;
	admission: import("./admission").ToolAdmission;
	authority?: { kind: "role-binding"; readSubject: boolean };
	label: string;
	description: string;
	parameters: SerializedToolSchema;
	executionMode: ToolExecutionMode;
	promptSnippet?: string;
	promptGuidelines?: readonly string[];
	cli?: ToolCliMetadata;
	/** Example calls for complex tools, at most two. */
	examples?: readonly ToolExample[];
	/** The AUTHOR tool group this tool belongs to; metadata only, never shown to a model. */
	group?: ToolGroup;
	roles: readonly ToolRole[];
}

/**
 * Hand-maintained descriptor and roster data before actual parameter schemas are joined from
 * the canonical schema registry.
 */
export interface ToolContractDataFile {
	format: "spellkave-tool-contracts/v1";
	tools: readonly Omit<ToolContractData, "parameters">[];
	rosters: Readonly<Record<ToolRole, readonly string[]>>;
}

/** Production contract data, hand-maintained: names, labels, descriptions, roles, CLI/prompt metadata. */
export const RAW_TOOL_CONTRACT_DATA: ToolContractDataFile = {
	format: "spellkave-tool-contracts/v1",
	tools: TOOL_DECLARATIONS.map(({ parameters: _parameters, ...descriptor }) => descriptor),
	rosters: {
		PLAYER: [
			"spellkave_orient",
			"spellkave_self_summary",
			"spellkave_self_states",
			"spellkave_scene",
			"spellkave_scene_detail",
			"spellkave_map",
			"spellkave_move",
			"spellkave_inventory",
			"spellkave_item_detail",
			"spellkave_traces",
			"spellkave_trace_detail",
			"spellkave_session_status",
			"spellkave_reaction_options",
			"spellkave_intervention_windows",
			"spellkave_react_option",
			"spellkave_end_turn",
			"spellkave_manipulation_context",
			"spellkave_manipulate",
			"spellkave_communicate",
			"spellkave_sense_context",
			"spellkave_sense",
			"spellkave_offer_control",
			"spellkave_withdraw_control",
		],
		DM: [
			"spellkave_status",
			"spellkave_events",
			"spellkave_suggest_next_action",
			"spellkave_entity",
			"spellkave_entity_container",
			"spellkave_observer_knowledge",
			"spellkave_observer_place_knowledge",
			"spellkave_observer_trace_knowledge",
			"spellkave_entity_body",
			"spellkave_actor_principals",
			"spellkave_session_open",
			"spellkave_session_close",
			"spellkave_session_move",
			"spellkave_release_claim",
			"spellkave_wake_up",
			"spellkave_take_npc_control",
			"spellkave_return_npc_control",
		],
		AUTHOR: [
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
			"spellkave_define_resource",
			"spellkave_place",
			"spellkave_remove_entity",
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
			"spellkave_applyset_apply",
			"spellkave_can_i",
			"spellkave_explain",
			"spellkave_get",
			"spellkave_describe",
			"spellkave_public_readers",
			"spellkave_grant_role",
			"spellkave_revoke_role",
			"spellkave_list_grants",
			"spellkave_export_grants",
			"spellkave_prepare_hand_over",
			"spellkave_hand_over_role",
			"spellkave_render_scene",
			"spellkave_stage_scene",
		],
	},
};
