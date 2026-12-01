export type FieldSources = Record<string, string | readonly string[]>;

// Keys identify published fields, independent of their source column names.
// Generation fails if a pinned field disappears or is renamed.
const trace = {
	trace_id: "visible_trace.trace_id",
	trace_kind: "visible_trace.kind",
	inscribed_at: "visible_trace.inscribed_at",
	location_kind: "visible_trace.location_kind",
	location_ref: "visible_trace.location_ref",
};

const condition = {
	condition_id: "visible_event_condition_delta.condition_definition_id",
	applied: "visible_event_condition_delta.applied",
	source_entity_id: "visible_event_condition_delta.source_entity_ref",
};

const resource = {
	resource_id: "visible_event_resource_delta.resource_id",
	new_value: "visible_event_resource_delta.new_value",
};

export const worldEventSources: Record<string, FieldSources> = {
	session_lifecycle: {
		session_id: "visible_session.session_id",
		"participants[]": "visible_session_participant.actor_id",
		opened_by: "visible_session.opened_by",
	},
	turn_transition: {
		session_id: "visible_session.session_id",
		from_actor: "visible_turn_state.current_actor",
		to_actor: "visible_turn_state.current_actor",
	},
	self_hit: {
		...resource,
		attack_kind: "visible_event_resource_delta.template_id",
		attacker_id: "visible_event_resource_delta.source_entity_ref",
	},
	dealt_hit: { attacker_id: "visible_event_resource_delta.source_entity_ref" },
	self_condition_changed: condition,
	dealt_condition: condition,
	xp_gained: {
		amount: "visible_event_resource_delta.delta",
		new_value: "visible_event_resource_delta.new_value",
	},
	self_resource_spent: { ...resource, source: "visible_event_resource_delta.template_id" },
	reaction_window: {
		pending_id: "visible_pending_resolution.pending_id",
		originating_action_id: "visible_pending_resolution.originating_action_id",
		originating_actor: "visible_pending_resolution.originating_actor",
	},
	advancement_available: {
		action_id: "visible_manipulation_available_action.action_id",
		display_name: "action_definition.display_name",
	},
	speech_heard: {
		...trace,
		inscribed_by: "visible_trace.inscribed_by",
		text: "visible_trace.payload_json",
		action_id: "visible_trace.payload_json",
		addressee: "visible_trace.payload_json",
		"response.action_id": "visible_trace.payload_json",
		"response.occurrence_id": "visible_trace.payload_json",
	},
	trace_addressed: {
		...trace,
		inscribed_by: "visible_trace.inscribed_by",
		payload: "visible_trace.payload_json",
		addressee: "visible_trace.payload_json",
		label: "visible_trace.payload_json",
	},
	trace_departure: {
		...trace,
		from_place_node_id: "visible_trace.location_ref",
		mover: "visible_trace.payload_json",
		via_place_edge_id: "visible_trace.payload_json",
	},
};

const manipulate = {
	target_ref: "r_manipulate.target_ref",
	action_id: "r_manipulate.action_id",
};

export const toolParameterSources: Record<string, FieldSources> = {
	spellkave_move: { edge_id: "r_move.edge_id" },
	spellkave_manipulate: {
		...manipulate,
		participant_context: "r_manipulate.args.participant_context",
	},
	spellkave_communicate: {
		...manipulate,
		dispatch_text: "r_manipulate.args.dispatch_text",
	},
	spellkave_release_claim: { target_ref: "r_release_claim.target_id" },
	spellkave_react_option: {
		response_intent: "r_react.response_intent",
		selected_draw_index: "r_react.selected_draw_index",
	},
};

// These projections are tool result rows. Their containing tool envelopes
// carry pagination and status fields independently of the shared facts.
export const toolResultRowSources = {
	"compact-self-state": {
		state_id: "owned_object_state.state_id",
		display_name: ["resource_definition.display_name", "owned_object_state.state_id"],
	},
	"self-identity-row": {
		tag: ["visible_entity_tag.tag", "entity_definition_tag.tag"],
		prefix: "tag_value_definition.prefix",
		description: "tag_value_definition.description",
	},
	"manipulation-target-row": {
		target_ref: "visible_manipulation_observed_target.target_ref",
		"tags[]": ["visible_entity_tag.tag", "entity_definition_tag.tag"],
		"niche_ids[]": "visible_manipulation_observed_target.niche_ids",
		target_fact_id: "visible_manipulation_observed_target.target_fact_id",
	},
} satisfies Record<string, FieldSources>;

export const actResultSources: Record<string, FieldSources> = {
	rejected: {
		failure_kind: "evaluation_provenance.failure_kind",
		refusal_code: "contract/refusal-codes.json",
	},
};
