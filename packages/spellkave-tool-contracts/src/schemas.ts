import { DECIMAL_ID_PATTERN } from "@spellkave/world-model";
import { Type } from "typebox";
import { declareTool } from "./declare-tool";

export const SPELLKAVE_OFFER_CONTROL_TOOL = "spellkave_offer_control";
export const SPELLKAVE_WITHDRAW_CONTROL_TOOL = "spellkave_withdraw_control";
export const SPELLKAVE_TAKE_NPC_CONTROL_TOOL = "spellkave_take_npc_control";
export const SPELLKAVE_RETURN_NPC_CONTROL_TOOL = "spellkave_return_npc_control";
export const OFFER_CONTROL_PARAMS = Type.Object({
	identity: Type.String({
		minLength: 1,
		description:
			"Login identity to consent to steering this primary body; authority is still required.",
	}),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_offer_control",
	label: "Offer Control",
	description: "Offer consent for an authorized identity to steer your primary Person body. Consent grants no direct control or sight. Returned reducer refusals have status rejected, refusal_code, reason and retryable.",
	executionMode: "sequential",
	roles: ["PLAYER"],
	admission: { anyOf: [{ kind: "character" }], ports: [] },
	parameters: OFFER_CONTROL_PARAMS,
});

export const WITHDRAW_CONTROL_PARAMS = Type.Object({
	identity: Type.String({
		minLength: 1,
		description: "Login identity whose steering consent is withdrawn.",
	}),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_withdraw_control",
	label: "Withdraw Control",
	description: "Withdraw steering consent from your primary body immediately. Pending steering work is invalidated. Returned reducer refusals have status rejected, refusal_code, reason and retryable.",
	executionMode: "sequential",
	roles: ["PLAYER"],
	admission: { anyOf: [{ kind: "character" }], ports: [] },
	parameters: WITHDRAW_CONTROL_PARAMS,
});

const AS_BODY_PARAMS = {
	as_body_id: Type.Optional(
		Type.String({
			minLength: 1,
			description:
				"Observed non-presence body to act as using frontier.impersonate; the server checks scope and consent.",
		}),
	),
};
export const CONTROL_TOKEN_PARAMS = Type.Object({
	world_instance_id: Type.String({ minLength: 1 }),
	generation: Type.String({ pattern: DECIMAL_ID_PATTERN }),
	actor_id: Type.String({ pattern: DECIMAL_ID_PATTERN }),
	body_entity_id: Type.String({ pattern: DECIMAL_ID_PATTERN }),
});
const ORIGINAL_CONTROL_TOKEN = {
	control_token: Type.Optional(Type.Object(CONTROL_TOKEN_PARAMS.properties, { additionalProperties: false })),
};
export const TAKE_NPC_CONTROL_PARAMS = Type.Object({
	actor_id: Type.String({ pattern: DECIMAL_ID_PATTERN }),
	presence_actor_id: Type.String({ pattern: DECIMAL_ID_PATTERN }),
	world_instance_id: Type.String({ minLength: 1 }),
	expected_generation: Type.String({ pattern: DECIMAL_ID_PATTERN }),
	request_id: Type.String({ minLength: 1, maxLength: 128 }),
	reason: Type.String({ minLength: 1, maxLength: 1024 }),
});

declareTool({
	name: "spellkave_take_npc_control",
	label: "Take NPC Control",
	description: "Hold an observed non-Person NPC exclusively until explicit return. Supply the generation and world instance observed before the request; idle time never returns it. Returned reducer refusals have status rejected, refusal_code, reason and retryable.",
	executionMode: "sequential",
	roles: ["DM"],
	admission: {
		anyOf: [{ kind: "all", capabilities: ["frontier.impersonate"] }],
		ports: ["control"],
		argumentGates: [
			"Caller ownership, destination extent, current hold generation and server consent.",
		],
	},
	parameters: TAKE_NPC_CONTROL_PARAMS,
});

export const RETURN_NPC_CONTROL_PARAMS = Type.Object({
	actor_id: Type.String({ pattern: DECIMAL_ID_PATTERN }),
	world_instance_id: Type.String({ minLength: 1 }),
	expected_generation: Type.String({ pattern: DECIMAL_ID_PATTERN }),
	request_id: Type.String({ minLength: 1, maxLength: 128 }),
	reason: Type.String({ minLength: 1, maxLength: 1024 }),
});

declareTool({
	name: "spellkave_return_npc_control",
	label: "Return NPC Control",
	description: "Surrender your recorded NPC hold using the observed generation. The recorded holder may return even after losing steering authority. Returned reducer refusals have status rejected, refusal_code, reason and retryable.",
	executionMode: "sequential",
	roles: ["DM"],
	admission: {
		anyOf: [{ kind: "all", capabilities: ["frontier.impersonate"] }],
		ports: ["control"],
		argumentGates: [
			"Caller ownership, destination extent, current hold generation and server consent.",
		],
	},
	parameters: RETURN_NPC_CONTROL_PARAMS,
});

export const SPELLKAVE_STATUS_TOOL = "spellkave_status";
export const SPELLKAVE_EVENTS_TOOL = "spellkave_events";
export const SPELLKAVE_SELF_SUMMARY_TOOL = "spellkave_self_summary";
export const SPELLKAVE_SELF_STATES_TOOL = "spellkave_self_states";
export const SPELLKAVE_SCENE_TOOL = "spellkave_scene";
export const SPELLKAVE_SCENE_DETAIL_TOOL = "spellkave_scene_detail";
export const SPELLKAVE_INVENTORY_TOOL = "spellkave_inventory";
export const SPELLKAVE_ITEM_DETAIL_TOOL = "spellkave_item_detail";
export const SPELLKAVE_TRACES_TOOL = "spellkave_traces";
export const SPELLKAVE_TRACE_DETAIL_TOOL = "spellkave_trace_detail";
export const SPELLKAVE_SESSION_STATUS_TOOL = "spellkave_session_status";
export const SPELLKAVE_REACTION_OPTIONS_TOOL = "spellkave_reaction_options";
export const SPELLKAVE_REACT_OPTION_TOOL = "spellkave_react_option";
export const SPELLKAVE_INTERVENTION_WINDOWS_TOOL = "spellkave_intervention_windows";
export const SPELLKAVE_SUGGEST_NEXT_ACTION_TOOL = "spellkave_suggest_next_action";
export const SPELLKAVE_MOVE_TOOL = "spellkave_move";
// Renamed from spellkave_player_map (bead sk-due): player-facing tools are
// named for the THING, never the role — spellkave_scene, spellkave_inventory,
// spellkave_traces, spellkave_self_summary; this was the only one carrying a
// role prefix. "scene = what I see here, map = what I know of the world."
// The AUTHOR twin keeps its own name (spellkave_map_graph — "_graph" is
// right there, since an author looks at substrate structure, not knowledge).
export const SPELLKAVE_MAP_TOOL = "spellkave_map";
// bead sk-cdi: rebuild self/scene/session/factual action context/inventory + a paged
// window of traces in one call — the re-orientation an actor with no history
// (fresh conversation, reloaded world, restarted host) legitimately needs.
export const SPELLKAVE_ORIENT_TOOL = "spellkave_orient";

// Perceive tools (read-only) over existing @spellkave/world-client readers.
/** ADR-0137's additive action-independent discovery projection. */
export const SPELLKAVE_MANIPULATION_CONTEXT_TOOL = "spellkave_manipulation_context";
/** ADR-0141's factual, action-independent sensing discovery projection. */
export const SPELLKAVE_SENSE_CONTEXT_TOOL = "spellkave_sense_context";
export const SPELLKAVE_ENTITY_TOOL = "spellkave_entity";
export const SPELLKAVE_ENTITY_CONTAINER_TOOL = "spellkave_entity_container";
export const SPELLKAVE_OBSERVER_KNOWLEDGE_TOOL = "spellkave_observer_knowledge";
export const SPELLKAVE_OBSERVER_PLACE_KNOWLEDGE_TOOL = "spellkave_observer_place_knowledge";
export const SPELLKAVE_OBSERVER_TRACE_KNOWLEDGE_TOOL = "spellkave_observer_trace_knowledge";
export const SPELLKAVE_ENTITY_BODY_TOOL = "spellkave_entity_body";
export const SPELLKAVE_ACTOR_PRINCIPALS_TOOL = "spellkave_actor_principals";

// Act tools (invoke reducers) over existing @spellkave/world-client actor verbs.
export const SPELLKAVE_COMMUNICATE_TOOL = "spellkave_communicate";
export const SPELLKAVE_SENSE_TOOL = "spellkave_sense";
export const SPELLKAVE_SESSION_OPEN_TOOL = "spellkave_session_open";
export const SPELLKAVE_SESSION_CLOSE_TOOL = "spellkave_session_close";
export const SPELLKAVE_SESSION_MOVE_TOOL = "spellkave_session_move";
export const SPELLKAVE_END_TURN_TOOL = "spellkave_end_turn";
export const SPELLKAVE_MANIPULATE_TOOL = "spellkave_manipulate";
export const SPELLKAVE_RELEASE_CLAIM_TOOL = "spellkave_release_claim";
export const SPELLKAVE_WAKE_UP_TOOL = "spellkave_wake_up";

export const STATUS_PARAMS = Type.Object({});

/** Read the caller-scoped factored manipulation context; no reducer is invoked. */
export const MANIPULATION_CONTEXT_PARAMS = Type.Object({
	...AS_BODY_PARAMS,

	detail: Type.Optional(
		Type.Union([Type.Literal("summary"), Type.Literal("full")], {
			description:
				'Optional, default "summary": prompts[], targets[], participants[], the most relevant action rows (answers to open prompts first, then authored cues and defaults, then input forms, then alphabetical) as composition syntax, and more_action_ids naming every other action. "full" returns every action row with provider flags, template ids, groups and tags; it grows with the actor\'s capabilities (100 KB for a spellcaster) and is meant for programmatic readers.',
		}),
	),
	action_ids: Type.Optional(
		Type.Array(Type.String({ minLength: 1 }), {
			maxItems: 25,
			description:
				"Optional, summary only: action ids (from more_action_ids, a prompt's response_action_ids, or a hint) whose syntax rows to return first in actions[]. Ids the listing does not hold come back in unknown_action_ids.",
		}),
	),

	wait_for_prompt_ms: Type.Optional(
		Type.Number({
			minimum: 0,
			maximum: 30000,
			description:
				"Optional. When prompts[] holds no open, unanswered prompt yet, wait up to this many milliseconds for one to open before returning (a prompt opens one to three ticks after the answer that leads to it). Returns as soon as one opens, or at the deadline with prompts[] as it is then; the host may cap the wait. Omit for an immediate read.",
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_manipulation_context",
	label: "Spellkave Manipulation Context",
	description: "Read your additive factored manipulation context: shared authored action syntax, independently observed typed targets, and complete participant expectations. These are neutral discovery facts, not a list of action-target offers and not a promise that an attempt will succeed. Use them to compose one typed manipulation attempt; the world authoritatively reselects and validates it against fresh state. The default answer is a bounded summary: prompts[], targets[], participants[], the most relevant action rows in actions[] (answers to open prompts first, then authored cues and defaults, then input forms, then alphabetical), and more_action_ids naming every other action you may attempt. Pass action_ids to read the syntax rows of named actions; detail=\"full\" returns the whole registry and is large. prompts[] lists the open dialogue prompts you may answer now (question, labels, response_action_ids; multi-pick questions state the remaining picks, this one included); answering one with spellkave_manipulate or spellkave_communicate means sending its response_action_ids entry as action_id and its occurrence_id; the tool builds semantic context. A prompt opens one to three ticks after the answer that leads to it; pass wait_for_prompt_ms to wait for it in one call instead of polling. It waits for a prompt only: it is not a way to wait for a journey or a turn.",
	executionMode: "parallel",
	roles: ["PLAYER"],
	admission: {
		anyOf: [{ kind: "character" }, { kind: "prefix", prefix: "frontier." }],
		ports: [],
		argumentGates: [
			"Caller-owned acting context only; presence is nonspatial and conveys no NPC consent.",
		],
	},
	parameters: MANIPULATION_CONTEXT_PARAMS,
});

export const SENSE_CONTEXT_PARAMS = Type.Object({}, { additionalProperties: false });

declareTool({
	name: "spellkave_sense_context",
	label: "Spellkave Sense Context",
	description: "Read factual sensing syntax from the actor's visible place and niches, its visible capabilities, and public authored metadata. The returned queries are unassessed candidates, not eligibility promises; make one direct sensing attempt and let the world freshly authorize it.",
	executionMode: "parallel",
	roles: ["PLAYER"],
	admission: {
		anyOf: [{ kind: "character" }, { kind: "prefix", prefix: "frontier." }],
		ports: [],
		argumentGates: [
			"Caller-owned acting context only; presence is nonspatial and conveys no NPC consent.",
		],
	},
	parameters: SENSE_CONTEXT_PARAMS,
});

export const SELF_SUMMARY_PARAMS = Type.Object({}, { additionalProperties: false });

declareTool({
	name: "spellkave_self_summary",
	label: "Spellkave Self Summary",
	description: "Compact directly-controlled character summary — the RECURRING glance you re-fetch often (vitals/quest/conditions/capabilities), not a one-time sheet. Identity is the connected actor; no actor id is accepted. `conditions`, `vitals`, `quest`, and `capabilities` are each a bounded-collection envelope: `listing` is \"complete\" when `items` holds the whole authorized collection, or \"examples\" when it is a bounded slice with a machine-readable `continuation` {tool, args} for the rest. `vitals` and `quest` are world-driven: which states appear (and in what order) depends on the character; a character with no quest-tracking states correctly shows an empty `quest` bucket. Call spellkave_self_states with kind=state for the full authorized state set. `capabilities` holds the actor's own trained/granted capabilities; call spellkave_self_states with kind=capability for the full authorized set. Recent evaluation history (own rolls and check outcomes) is not part of this summary — call spellkave_self_states with kind=evaluation for it; act-tool results already carry the roll from the action that produced it. Identity (species/class/background/…) is not part of this summary either — it is static character data, not something that changes turn to turn, so it lives at spellkave_self_states with kind=identity: fetch that ONCE at session start for the detailed \"who am I\", and rely on this summary for everything that actually changes.",
	executionMode: "parallel",
	roles: ["PLAYER"],
	admission: { anyOf: [{ kind: "character" }], ports: [] },
	parameters: SELF_SUMMARY_PARAMS,
});

export const SCENE_TARGETS_PARAMS = Type.Object({
	kind: Type.Optional(
		Type.Union(
			[Type.Literal("actor"), Type.Literal("entity"), Type.Literal("exit"), Type.Literal("trace")],
			{
				description: "Optional scene target kind filter.",
			},
		),
	),
	limit: Type.Optional(Type.Number({ minimum: 1, maximum: 100, description: "Rows per page." })),
	cursor: Type.Optional(Type.String({ description: "Opaque next_cursor from the prior page." })),
	wait_for_arrival_ms: Type.Optional(
		Type.Number({
			minimum: 0,
			maximum: 30000,
			description:
				"Optional. While you are on a journey (a move that takes several ticks), wait up to this many milliseconds for it to end, then answer with the scene as it is then. Returns at once when you are not travelling; the host may cap the wait, and journey_wait says how it ended. Use this instead of re-reading the scene or the session status until you arrive.",
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_scene",
	label: "Spellkave Scene",
	description: "Orient on the connected actor's authorized current scene (location implicit). Unfiltered and under the bound, returns EVERY authorized target (`listing: \"complete\"`) alongside authored node prose (`node_description`, `graph_description`, `pose_elevation`) and occupant/entity/exit/trace `counts`. `graph_description` is carried only the first time this session sees the current region, or again after a call returns to a DIFFERENT region than the previous scene read — repeated reads within the same region carry `graph_description: null` instead of repeating the identical blurb. Add a `kind` filter, exceed the bound, or pass a `cursor` and it falls back to a flat, revision-bound paged list (`listing: \"paginated\"`) carrying the SAME handles and the SAME node prose/counts. Each `exit` row carries its destination as `to` (shortened when it stays in the same region — full path only across a region switch), so spellkave_scene_detail is only needed for an exit's extra detail, not to learn where it leads. Each item carries its OWN stable `handle`+`rev`: the SAME actor/entity/exit/trace keeps the SAME handle across scene re-reads and ticks, for as long as it exists, even while unrelated targets in the same scene change; `rev` gates freshness of that ONE target only. Follow up on any handle with spellkave_scene_detail or spellkave_move (rev+handle mode) by copying that item's OWN `rev`+`handle` verbatim — never the envelope's top-level `rev` — and the same stale_handle rejection applies at either: the loop closes at act, not at this observe call, and other actors may move between the two. While you are on a journey the answer is still the place you left and carries journey {status, arrives_in_ticks, arrives_at_tick}; pass wait_for_arrival_ms to wait for the arrival in one call instead of polling.",
	executionMode: "parallel",
	cli: {
		examples: [
			{
				command: "sk --profile PLAYER_PROFILE scene",
				description: "replace PLAYER_PROFILE to start or reuse a session and orient in the scene",
			},
		],
	},
	roles: ["PLAYER"],
	admission: {
		anyOf: [{ kind: "character" }, { kind: "prefix", prefix: "frontier." }],
		ports: [],
		argumentGates: [
			"Caller-owned acting context only; presence is nonspatial and conveys no NPC consent.",
		],
	},
	parameters: SCENE_TARGETS_PARAMS,
});

export const SCENE_DETAIL_PARAMS = Type.Object({
	rev: Type.Optional(
		Type.String({
			minLength: 1,
			description:
				"With handle: the target's OWN rev, copied verbatim from its row in spellkave_scene — not the listing envelope's top-level rev (stable per-target handles, freshness gated per target). Omit when addressing by target_ref.",
		}),
	),
	handle: Type.Optional(
		Type.String({
			minLength: 2,
			description:
				"Stable scene target handle, e.g. s:exit:32 or s:actor:7 — copied from spellkave_scene. Pass with rev, or pass target_ref instead.",
		}),
	),
	target_ref: Type.Optional(
		Type.String({
			minLength: 3,
			description:
				"Alternative addressing, the same typed reference spellkave_manipulate and spellkave_communicate take (entity:156, item:157, actor:7): reads a current scene target or an item:N child disclosed through an exposed container, and returns its rev. One of {handle, rev} or target_ref.",
		}),
	),
}, {
	additionalProperties: false,
	description: "Read one scene target. The runtime requires exactly one addressing mode: target_ref alone, or handle plus rev. Empty, incomplete and mixed modes return invalid_detail_params. Unknown keys, including legacy target_id, are rejected.",
});

declareTool({
	name: "spellkave_scene_detail",
	label: "Spellkave Scene Detail",
	description: "Read one current authorized scene target by its OWN rev+handle (copy both verbatim from that target's own listing row — not the listing envelope's top-level `rev`). The handle is a stable identity: the SAME exit/actor/entity/trace keeps the SAME handle across arbitrarily many scene re-reads and ticks, for as long as it exists, even while unrelated targets in the same scene change. `rev` gates freshness of that ONE target only — a rev mismatch (`stale_handle`) means THIS target's own content changed since the handle was issued; a handle that no longer resolves at all (`unknown_handle`) means the target left this actor's authorized scene (moved away, removed, out of range). An `actor` target's `detail` additionally carries `description` (authored flavor prose, `\"\"` if none), `appearance` (the public appearance text the character wrote at creation, `\"\"` if none), `entity_def_id` (its authored definition id — the SAME field the `entity` scene target already carries, `\"\"` if unresolved), and `conditions` (the SAME visibility-filtered status effects `spellkave_self_states kind=condition` surfaces for the connected actor's own body, `[]` if none). Two addressing modes: {handle, rev} copied from the listing (freshness-gated), or target_ref — the same typed reference spellkave_manipulate takes (entity:156, item:157, actor:7) — which reads the current row and returns its rev. Entity and actor detail includes contents {container_ref, scope: \"direct\", revision, status, items}; status is available, empty, unavailable or truncated, with no hidden total. Items carry canonical item:N target_ref, parent_ref, name, quantity and entity_def_id. Inspect a disclosed child with target_ref, including nested containers; these children do not become room occupants. Contents changes affect the target revision, and closing an ancestor revokes its descendants. Visibility does not promise pickup success or grant personal inventory state.",
	executionMode: "parallel",
	roles: ["PLAYER"],
	admission: { anyOf: [{ kind: "character" }], ports: [] },
	parameters: SCENE_DETAIL_PARAMS,
});

export const MAP_PARAMS = Type.Object({
	graph: Type.Optional(
		Type.String({
			description:
				"Optional map id — when set, draw that map restricted to places " +
				"the connected actor has already seen. " +
				"Omit and the map picks for you: while you are in a fight that opened a " +
				"tactical grid, it draws THAT grid composed over the location you are fighting " +
				"in (backdrop art plus the room's own layout, combat cells on top); " +
				"otherwise it composes every known outdoor map. " +
				"Naming a map explicitly always wins — pass the location's own id to see the " +
				"region while a fight is open, or compose_parent=false for the bare grid.",
		}),
	),
	slice: Type.Optional(
		Type.Union(
			[
				Type.Literal("elevation_band"),
				Type.Literal("all_floors_offset"),
				Type.Literal("topology_only"),
				Type.Literal("metric"),
				Type.Literal("h3_world"),
			],
			{
				description:
					"How to project multi-floor / unpositioned maps: elevation_band (one floor), " +
					"all_floors_offset (floors side-by-side), topology_only (adjacency layout), metric (all z in one plane), " +
					"h3_world (outdoor maps laid out geographically). Omit for auto.",
			},
		),
	),
	compose_parent: Type.Optional(
		Type.Boolean({
			description:
				"Default true. When the selected map is a battle grid (including an automatically selected one), " +
				"the grid draws composed over its parent location's " +
				"own known layout (and, for output_type='jpg', the parent's backdrop art too) — " +
				"one picture, the battle grid in room context. Has no effect for a non-grid map. " +
				"Set false for the grid alone " +
				"when you specifically want just the battle grid with no surrounding room.",
		}),
	),
	z: Type.Optional(
		Type.Number({
			description:
				"Elevation for slice=elevation_band. Omit to use the anchor floor for a battle grid " +
				"composed over its parent location; otherwise defaults to 0. An explicit z always wins.",
		}),
	),
	z_tolerance: Type.Optional(
		Type.Number({
			description: "Half-width of elevation_band in elevation units (default 0.5).",
		}),
	),
	output_type: Type.Optional(
		Type.Union(
			[
				Type.Literal("utf8"),
				Type.Literal("ascii"),
				Type.Literal("braille"),
				Type.Literal("inventory"),
				Type.Literal("svg"),
				Type.Literal("jpg"),
			],
			{
				description:
					"Which single artifact to render — the engine computes ONLY this one. 'utf8' box-" +
					"drawing text, 'ascii' 7-bit text, 'braille' dense-dot text — each returned " +
					"in the like-named details field. 'inventory' skips the picture entirely, " +
					"details.inventory only. 'svg' (default) returns the raw SVG string in details.svg (and, when " +
					"the host renders tool-result images, an inline picture). " +
					"'jpg' writes a backdrop-composed JPEG to output_dir/output_name and returns its " +
					"path as details.jpg_path — no svg/ascii/utf8/braille text in the response at all.",
			},
		),
	),
	output_dir: Type.Optional(
		Type.String({
			minLength: 1,
			description:
				"output_type='jpg' only; ignored otherwise. Host-supplied directory to write the " +
				"map-art JPEG into — absolute, or RELATIVE to the host process's own cwd. " +
				"A relative value resolves against process.cwd() for the " +
				"write, and is echoed back UNCHANGED — never resolved — in details.jpg_path, so a " +
				"caller recording a portable artifact never leaks its own machine-local checkout " +
				"path. Optional: omit for a fresh temp directory — a caller that just " +
				"wants 'a JPEG, anywhere' does not have to invent a path. Backdrop art is " +
				"drawn in full (the map on top stays scoped to places already seen, but the " +
				"backdrop itself is NOT masked, so it may show rooms not yet discovered).",
		}),
	),
	output_name: Type.Optional(
		Type.String({
			minLength: 1,
			description:
				"output_type='jpg' only; ignored otherwise. Base filename (no extension) for the " +
				"JPEG written under output_dir, e.g. 'arrival'. Optional: omit for a " +
				"name derived from graph, or 'map' " +
				"when graph itself is also omitted.",
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_map",
	label: "Map",
	description: "Render the connected actor's OWN known map as the shared spatial view — fog-of-war scoped by the module's per-caller place views (known places plus the current place's exit frontier). Routes admitted by the module are drawn; spellkave_scene stays the authority on what exits exist from the CURRENT place. output_type picks the ONE artifact computed and returned: 'utf8' box-drawing text, 'ascii' 7-bit text, 'braille' dense-dot text, 'inventory' the place/route listing alone, 'svg' (default) the raw picture (plus an inline picture for hosts that render tool images), 'jpg' a backdrop-composed map-art JPEG written to disk (details.jpg_path). On the hosted PLAYER MCP gateway, results may also include one text line linking to the interactive browser map (maps.spellkave.com/?world=<slug>) for this world. While you are in a fight with a tactical grid drawn, the response also carries session_tokens: one row per roster participant placed on a drawn cell (node_id, actor_id, name, and is_me for your own row) — absent outside a fight, an empty list the moment the fight opens but before anyone has taken a cell.",
	executionMode: "parallel",
	promptSnippet: "Draw the places you have already seen (fog of war)",
	promptGuidelines: [
		"Shows places and routes the module admits for this caller (known + current exit frontier) — spellkave_scene stays the source of truth for what's here RIGHT NOW and which exits the CURRENT place has.",
		"Indoor/multi-floor: pass graph= and slice=elevation_band with z= (default auto z=0), or slice=all_floors_offset for side-by-side floors.",
		"Omit graph to compose every known outdoor map.",
		"The default (svg) gives an inline picture where the host renders tool images; output_type=jpg saves a map-art file; output_type=utf8/ascii/braille/inventory are the cheap text reads — pick one of those when a picture would be wasted.",
	],
	roles: ["PLAYER"],
	admission: { anyOf: [{ kind: "character" }], ports: [] },
	parameters: MAP_PARAMS,
});

export const INVENTORY_PARAMS = Type.Object({
	kind: Type.Optional(
		Type.String({
			description: "Optional exact authored entity kind filter. Forces the flat paged list.",
		}),
	),
	name_prefix: Type.Optional(
		Type.String({
			description: "Optional case-insensitive item-name prefix filter. Forces the flat paged list.",
		}),
	),
	limit: Type.Optional(
		Type.Number({
			minimum: 1,
			maximum: 100,
			description:
				"Maximum items per page, and the unfiltered grouped-tree threshold. Defaults to 50.",
		}),
	),
	cursor: Type.Optional(
		Type.String({
			description: "Opaque next_cursor from a prior paged response. Forces the flat paged list.",
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_inventory",
	label: "Spellkave Inventory",
	description: "Orient on the connected actor's authorized carried inventory. Unfiltered and under the bound, returns a grouped tree of top-level possessions with nested `contents` and `equipped_slot` markers. Add a kind/name_prefix filter, exceed the bound, or pass a cursor and it falls back to a flat, revision-bound paged list carrying the SAME handles the tree uses. Every response self-describes via `listing` ('complete' for the tree, 'paginated' for the flat fallback). Each item carries its OWN stable `handle`+`rev`: the SAME item keeps the SAME handle across re-reads, for as long as it exists, regardless of tree position or what else in the inventory changed. Follow up on any handle with spellkave_item_detail by copying that item's OWN `rev`+`handle` verbatim — never the envelope's top-level `rev`.",
	executionMode: "parallel",
	roles: ["PLAYER"],
	admission: { anyOf: [{ kind: "character" }], ports: [] },
	parameters: INVENTORY_PARAMS,
});

export const ITEM_DETAIL_PARAMS = Type.Object({
	rev: Type.Optional(
		Type.String({
			minLength: 1,
			description:
				"With handle: the item's OWN rev, copied verbatim from its row in spellkave_inventory — not the listing envelope's top-level rev (stable per-item handles, freshness gated per item). Omit when addressing by target_ref.",
		}),
	),
	handle: Type.Optional(
		Type.String({
			minLength: 2,
			description:
				"Stable inventory item handle, e.g. i:42 — copied from spellkave_inventory. Pass with rev, or pass target_ref instead.",
		}),
	),
	target_ref: Type.Optional(
		Type.String({
			minLength: 3,
			description:
				"Alternative addressing, the same typed reference spellkave_manipulate takes (item:157 or entity:157): the current inventory row for that item is read without a rev, and its rev is returned. One of {handle, rev} or target_ref.",
		}),
	),
}, {
	additionalProperties: false,
	description: "Read one inventory target. The runtime requires exactly one addressing mode: target_ref alone, or handle plus rev. Empty, incomplete and mixed modes return invalid_detail_params. Unknown keys, including legacy target_id, are rejected.",
});

declareTool({
	name: "spellkave_item_detail",
	label: "Spellkave Item Detail",
	description: "Inspect one item selected by its OWN rev+handle from spellkave_inventory (copy both verbatim from that item's own row — not the listing envelope's top-level `rev`). The handle is the item's stable identity: the SAME item keeps the SAME handle across re-reads, for as long as it exists, regardless of tree position or what else in the inventory changed. Returns authorized identity, quantity, containment/equipment role, and owned state in one call; arbitrary item ids are not accepted. Two addressing modes: {handle, rev} copied from the listing (freshness-gated), or target_ref — the same typed reference spellkave_manipulate takes (entity:156, item:157, actor:7) — which reads the current row and returns its rev.",
	executionMode: "parallel",
	roles: ["PLAYER"],
	admission: { anyOf: [{ kind: "character" }], ports: [] },
	parameters: ITEM_DETAIL_PARAMS,
});

export const SESSION_STATUS_PARAMS = Type.Object({
	limit: Type.Optional(
		Type.Integer({
			minimum: 1,
			maximum: 100,
			description: "Ongoing sessions per page; implies detail.",
		}),
	),
	cursor: Type.Optional(
		Type.String({
			description:
				"Continuation from ongoing.next_cursor; implies detail. Restart without cursor if the list changes.",
		}),
	),
	detail: Type.Optional(
		Type.Boolean({
			description:
				"Include authorized operation details and world-tick timing, including initiated and external-wait phases.",
		}),
	),
	session_id: Type.Optional(
		Type.String({
			pattern: DECIMAL_ID_PATTERN,
			description:
				"Read details for a previously observed session, including its terminal state. Requires participation; implies detail.",
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_session_status",
	label: "Spellkave Session Status",
	description: "Summarize the connected actor's in-world turn/scene (not the MCP connection): lifecycle, roster order, and whose turn it is. Accepts no session or actor id. `no_session` still allows exploration. The orientation tool also includes this in-world session state.",
	executionMode: "parallel",
	roles: ["PLAYER"],
	admission: { anyOf: [{ kind: "character" }], ports: [] },
	parameters: SESSION_STATUS_PARAMS,
});

export const REACTION_OPTIONS_PARAMS = Type.Object({
	limit: Type.Optional(Type.Number({ minimum: 1, maximum: 100, description: "Rows per page." })),
	cursor: Type.Optional(Type.String({ description: "Opaque next_cursor from the prior page." })),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_reaction_options",
	label: "Spellkave Reaction Options",
	description: "List the connected actor's open reaction seats with deadline and originating context. Uses revision-bound reaction handles; raw pending ids are never exposed.",
	executionMode: "parallel",
	roles: ["PLAYER"],
	admission: { anyOf: [{ kind: "character" }], ports: [] },
	parameters: REACTION_OPTIONS_PARAMS,
});

export const INTERVENTION_WINDOWS_PARAMS = Type.Object({
	limit: Type.Optional(Type.Number({ minimum: 1, maximum: 100, description: "Rows per page." })),
	cursor: Type.Optional(Type.String({ description: "Opaque next_cursor from the prior page." })),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_intervention_windows",
	label: "Spellkave Intervention Windows",
	description: "List the connected actor's OPEN post-roll intervention windows — a time-boxed pause after one of the actor's own stochastic actions, before the outcome commits. `faces` are the already-drawn, already-visible die face(s) for that action (two faces when the roll had Advantage/Disadvantage, otherwise one). The window closes on its own (equivalent to declining) if not answered before window_closes_at_micros. Respond with spellkave_react_option using this listing's handle: omit selected_draw_index to decline (the original result stands, nothing is spent), or pass the index of one listed face to accept (spends this window's fuel resource and replaces exactly that face — the new roll must then be used).",
	executionMode: "parallel",
	roles: ["PLAYER"],
	admission: { anyOf: [{ kind: "character" }], ports: [] },
	parameters: INTERVENTION_WINDOWS_PARAMS,
});

export const REACT_OPTION_PARAMS = Type.Object({
	rev: Type.String({
		minLength: 1,
		description:
			"Current reaction-window or intervention-window revision (matches the handle's domain).",
	}),
	handle: Type.String({
		minLength: 2,
		description:
			"A handle from spellkave_reaction_options (e.g. r2) or spellkave_intervention_windows (e.g. w0).",
	}),
	response_intent: Type.String({
		minLength: 1,
		description: "Authored or free-text response intent passed to the typed reaction reducer.",
	}),
	selected_draw_index: Type.Optional(
		Type.Number({
			minimum: 0,
			description:
				"Intervention windows only: the index (into that window's `faces`) of the already-drawn face to replace. Omit to decline — the original result stands and nothing is spent. Providing an index accepts: it spends the window's fuel resource and replaces exactly that one face; the new roll must then be used. Ignored (and should be omitted) for a plain spellkave_reaction_options seat.",
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_react_option",
	label: "Spellkave React Option",
	description: "Execute one current handle for the connected actor — either a multi-actor reaction seat from spellkave_reaction_options, or a post-roll intervention window from spellkave_intervention_windows. For an intervention-window handle, omit selected_draw_index to decline (keep the original result, spend nothing) or pass the index of one of that window's listed faces to accept (spends its fuel resource and replaces exactly that face; the new roll must then be used). The handle only selects; the world independently revalidates sender, eligibility, and the window. On dispatch, the result carries `receipt` (what the world did) and a sibling `observation` (prose of what the actor perceived, or null + observation_gap when no authorized source backs this outcome). On a SUCCESSFUL dispatch with a host world-event builder wired, the result also carries `consequences`: same-tick, same-transaction WorldEvents THIS reaction deterministically caused — a THIRD register, distinct from `receipt`/`observation` (the reducer's own outcome) and from a LATER `pushes` drain off the same builder (world news, e.g. another agent's subsequent move). Omitted entirely when no builder is wired; `[]` when wired but nothing was caused.",
	executionMode: "sequential",
	roles: ["PLAYER"],
	admission: { anyOf: [{ kind: "character" }], ports: [] },
	parameters: REACT_OPTION_PARAMS,
});

export const TRACE_ENTRIES_PARAMS = Type.Object({
	kind: Type.Optional(Type.String({ description: "Optional exact authored trace kind." })),
	kind_prefix: Type.Optional(Type.String({ description: "Optional authored trace-kind prefix." })),
	inscribed_by: Type.Optional(Type.String({ description: "Optional exact inscriber id." })),
	visibility: Type.Optional(Type.String({ description: "Optional exact visibility class." })),
	limit: Type.Optional(Type.Number({ minimum: 1, maximum: 100, description: "Rows per page." })),
	cursor: Type.Optional(Type.String({ description: "Opaque next_cursor from the prior page." })),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_traces",
	label: "Spellkave Traces",
	description: "Orient on perceived traces at the connected actor's current node (location implicit). Items are MOST-RECENT-FIRST (highest inscribed_at first) — page 0 is what just happened here, matching spellkave_orient.traces; pass next_cursor to walk further back. Unfiltered and under the bound, returns EVERY perceived trace (`listing: \"complete\"`) alongside a capped-and-truthful `by_kind` histogram (`kind_groups_total`/`kind_groups_shown`/`kind_groups_truncated`) computed over ALL perceived traces at this node, regardless of any filter you pass. Add a `kind`/`kind_prefix`/`inscribed_by`/`visibility` filter, exceed the bound, or pass a `cursor` and it falls back to a flat, revision-bound paged list (`listing: \"paginated\"`) carrying the SAME handles, node id, and the SAME global `by_kind` histogram — filtering `items` never narrows `by_kind`. Raw payload JSON is never returned; use spellkave_trace_detail for parsed payload. Each item carries its OWN stable `handle`+`rev`: the SAME trace keeps the SAME handle across re-reads for as long as it stays perceivable, and `rev` gates freshness of that ONE trace only — copy both verbatim into spellkave_trace_detail, not the envelope's top-level `rev`.",
	executionMode: "parallel",
	roles: ["PLAYER"],
	admission: {
		anyOf: [{ kind: "character" }, { kind: "prefix", prefix: "frontier." }],
		ports: [],
		argumentGates: [
			"Caller-owned acting context only; presence is nonspatial and conveys no NPC consent.",
		],
	},
	parameters: TRACE_ENTRIES_PARAMS,
});

// bead sk-cdi Scope B: traces page by CURSOR, most-recent-first, small
// default (see `ORIENT_TRACES_DEFAULT_LIMIT`/`ORIENT_TRACES_MAX_LIMIT` in
// tools.ts for the justification) — never a fixed time window, and never the
// whole history in one call.
export const ORIENT_PARAMS = Type.Object({
	cursor: Type.Optional(
		Type.String({
			description:
				"Opaque traces.next_cursor from a prior spellkave_orient call — fetches the NEXT (older) page of traces. Omit for the first call: the most recent page, which stands alone as a usable orientation.",
		}),
	),
	limit: Type.Optional(
		Type.Number({
			minimum: 1,
			maximum: 25,
			description:
				"Traces per page (default 10, max 25). Going further back costs more calls, deliberately — recall should cost turns, not one unbounded dump.",
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_orient",
	label: "Spellkave Orient",
	description: "Rebuild your situation from the world in one call: self/scene/in-world turn-scene/manipulation and sensing facts plus inventory and the MOST RECENT page of traces — the one thing an actor with no history legitimately needs (a fresh conversation, a reloaded world, a restarted host). Freely callable mid-run too, as a situation refresh. Traces are bounded and page most-recent-first, never the whole history at once; pass the returned traces.next_cursor back as cursor to go further back, one page per call. view.manipulation_context uses the same snake_case rows as spellkave_manipulation_context (use occurrence_id from either tool's prompts[] row to answer a prompt); its actions are bounded to the most relevant rows (answers to open prompts first, then authored cues and defaults, then input forms, then alphabetical) with actions_total, actions_more and actions_by_niche saying what was left out — call spellkave_manipulation_context for more_action_ids (every other action id) and pass action_ids there for the syntax rows of named actions.",
	executionMode: "parallel",
	roles: ["PLAYER"],
	admission: {
		anyOf: [{ kind: "character" }, { kind: "prefix", prefix: "frontier." }],
		ports: [],
		argumentGates: [
			"Caller-owned acting context only; presence is nonspatial and conveys no NPC consent.",
		],
	},
	parameters: ORIENT_PARAMS,
});

export const TRACE_DETAIL_PARAMS = Type.Object({
	rev: Type.String({
		minLength: 1,
		description:
			"The trace's OWN rev, copied verbatim from its row in spellkave_traces — not the listing envelope's top-level rev (stable per-trace handles, freshness gated per trace).",
	}),
	handle: Type.String({
		minLength: 2,
		description: "Stable trace handle, e.g. t:4 — copied from spellkave_traces.",
	}),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_trace_detail",
	label: "Spellkave Trace Detail",
	description: "Read one currently perceived trace by its OWN rev+handle (copy both verbatim from that trace's own row — not the listing envelope's top-level `rev`). The handle is the trace's stable identity: the SAME trace keeps the SAME handle across re-reads, for as long as it stays perceivable, regardless of what else was inscribed since. Returns parsed payload, never the raw payload JSON carrier.",
	executionMode: "parallel",
	roles: ["PLAYER"],
	admission: { anyOf: [{ kind: "character" }], ports: [] },
	parameters: TRACE_DETAIL_PARAMS,
});

export const SELF_STATES_PARAMS = Type.Object({
	kind: Type.Optional(
		Type.Union(
			[
				Type.Literal("state"),
				Type.Literal("condition"),
				Type.Literal("capability"),
				Type.Literal("evaluation"),
				Type.Literal("economy"),
				Type.Literal("economy_budget"),
				Type.Literal("identity"),
			],
			{
				description: "Self-sheet row kind. Defaults to state.",
			},
		),
	),
	state_prefix: Type.Optional(
		Type.String({ description: "Exact state_id prefix filter; valid only for kind=state." }),
	),
	state_tag: Type.Optional(
		Type.String({ description: "Exact authored resource tag filter; valid only for kind=state." }),
	),
	provenance_id: Type.Optional(
		Type.String({
			description:
				"Exact provenance_id filter; valid only for kind=evaluation. Returns matched 1 and the row, or matched 0.",
		}),
	),
	limit: Type.Optional(Type.Number({ minimum: 1, maximum: 100, description: "Rows per page." })),
	cursor: Type.Optional(Type.String({ description: "Opaque next_cursor from the prior page." })),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_self_states",
	label: "Spellkave Self Sheet",
	description: "Page through the connected actor's authorized state pools, conditions, capabilities, identity facets, recent evaluation history, or action-economy channel spends. Use kind=condition for condition continuation, kind=capability for the actor's own trained/granted capabilities, kind=identity for the actor's own species/class/background tags (static session-entry detail, with descriptions where the world declared them; fetch this once at session start rather than on every turn), kind=evaluation for the actor's own recent check outcomes (status and any resolved rolls — e.g. what a check rolled), most-recent-first, kind=economy for the actor's own action-economy channel standing (per channel: current-window spent_ms/window_start_ms, plus the last spend's cost_ms/remaining_ms — \"how much of my turn is left\"). State rows support authored state-id prefix and exact resource-tag filters. Evaluation rows support an exact provenance_id filter to look up a specific record (e.g. from an act receipt). Use next_cursor to continue.",
	executionMode: "parallel",
	roles: ["PLAYER"],
	admission: { anyOf: [{ kind: "character" }], ports: [] },
	parameters: SELF_STATES_PARAMS,
});

export const EVENTS_PARAMS = Type.Object({
	limit: Type.Optional(
		Type.Number({
			description: "Maximum number of recent events to read.",
			minimum: 1,
			maximum: 100,
		}),
	),
});

declareTool({
	name: "spellkave_events",
	label: "Spellkave Events",
	description: "Read recent Spellkave world events from the SDK snapshot. The `spellkave_events` tool no longer lists another session's session lifecycle, in-session frame, turn-boundary, or action-economy header rows for unrelated plain players; participants and callers with an extent grant that covers a participant still see those rows.",
	executionMode: "parallel",
	roles: ["DM"],
	admission: { anyOf: [{ kind: "publisher" }], ports: ["publisherRead"] },
	parameters: EVENTS_PARAMS,
});

export const SUGGEST_NEXT_ACTION_PARAMS = Type.Object({
	entity_ref: Type.String({
		description:
			"EntityRef of the perceiver body to suggest for — not `Actor.actor_id` (the steering principal). Accepts a bare numeric entity id (`42`), `entity:42`, `item:42` (an item is still an entity row; same numeric id), or a manifest key suffix (`core/player`).",
		minLength: 1,
	}),
});

declareTool({
	name: "spellkave_suggest_next_action",
	label: "Spellkave Suggest Next Action",
	description: "Read a deterministic Spellkave suggestion or affordance summary from SDK state. Does not submit reducers.",
	executionMode: "parallel",
	roles: ["DM"],
	admission: { anyOf: [{ kind: "publisher" }], ports: ["publisherRead"] },
	parameters: SUGGEST_NEXT_ACTION_PARAMS,
});

// T7 (act_scene -> spellkave_move rename): exactly one addressing mode.
// Preferred mode: {rev, handle}, a revision-bound exit handle copied from
// spellkave_scene. Compatibility mode: {edge_id}, a raw place_edge id for
// general/operator callers that do not go through spellkave_scene at all
// (absorbed from the deprecated raw spellkave_move wrapper). The run
// function, not this schema, enforces "exactly one" — TypeBox has no
// first-class XOR-of-optional-groups shape.
export const MOVE_PARAMS = Type.Object({
	...AS_BODY_PARAMS,
	...ORIGINAL_CONTROL_TOKEN,

	rev: Type.Optional(
		Type.String({
			minLength: 1,
			description:
				"Scene-handle mode: the exit's OWN rev, copied verbatim from its row in spellkave_scene — not the listing envelope's top-level rev. Required together with handle; omit both and pass edge_id instead for the adjacent-exit mode.",
		}),
	),
	handle: Type.Optional(
		Type.String({
			minLength: 2,
			description:
				"Scene-handle mode: stable scene exit handle, e.g. s:exit:32, from spellkave_scene. Required together with rev; omit both and pass edge_id instead for the adjacent-exit mode.",
		}),
	),
	edge_id: Type.Optional(
		Type.String({
			minLength: 1,
			pattern: DECIMAL_ID_PATTERN,
			description:
				"Adjacent-exit mode: identifier of an adjacent exit from where you are. Prefer rev+handle instead — this mode exists when you do not have a scene handle.",
		}),
	),
	wait_for_arrival_ms: Type.Optional(
		Type.Number({
			minimum: 0,
			maximum: 30000,
			description:
				'Optional, scene-handle mode. A move longer than your reach becomes a journey of several ticks (outcome "travelling"). With this field the call waits up to that many milliseconds for the journey to end and then returns the arrival observation; journey says whether you arrived, were stopped elsewhere, or are still travelling (the host may cap the wait). Without it the call returns as soon as the journey starts.',
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_move",
	label: "Spellkave Move",
	description: "Move the active actor — exactly one addressing mode per call. Preferred: {rev, handle}, a stable-identity scene exit handle copied VERBATIM (both fields) from that exit's own row in spellkave_scene — the SAME exit keeps the SAME handle across re-reads and ticks; `rev` gates freshness of that ONE exit only, never the whole scene. Compatibility: {edge_id}, an adjacent-exit identifier when you do not have a scene handle. Movement is ATTEMPT-based: every exit is tried, and the world gives the authoritative verdict. The scene listing's `traversal_gates` and this tool's own `traversal_gates` echo (rev+handle mode only) are map info about what LOOKED likely, never permission. In rev+handle mode, the result carries `receipt` (what the world did) and a sibling `observation` (prose of what the actor perceived — an authored node description, or the region's own description only when the move crossed into a different region, never repeated within the same one — or null + observation_gap when no authorized source backs this outcome); a rejection carries `receipt.move.reason` and `receipt.move.failure_detail`, never a throw. In edge_id mode, the result is a flatter `{status, actor_id, edge_id, from_node_id, to_node_id, observed_at_tick}` shape, with `reason`/`failure_detail` on rejection. Movement is never turn-gated: a move may be accepted even while `my_turn` is false. In rev+handle mode, on an ADMITTED dispatch (an immediate arrival OR a promoted long-running 'travelling' walk) with a host world-event builder wired, the result also carries `consequences`: same-tick, same-transaction WorldEvents THIS move deterministically caused (e.g. a travel-cost resource spend) — a THIRD register, distinct from `receipt`/`observation` (the reducer's own outcome) and from a LATER `pushes` drain off the same builder (world news, including this move's own delayed arrival). Omitted entirely when no builder is wired; `[]` when wired but nothing was caused. A move longer than your reach returns outcome \"travelling\" and takes several ticks: pass wait_for_arrival_ms to wait for the arrival in the same call, or spellkave_scene with wait_for_arrival_ms to keep waiting; do not poll.",
	executionMode: "sequential",
	roles: ["PLAYER"],
	admission: { anyOf: [{ kind: "character" }], ports: [] },
	parameters: MOVE_PARAMS,
});

export const ENTITY_PARAMS = Type.Object({
	entity_id: Type.String({
		description:
			"Entity identifier (numeric id, 'entity:N', or a manifest key). Returns its identity row — entity_def_id, name, kind, and stack quantity — or null if it does not resolve. General-purpose quantity surface outside the PLAYER inventory flow (spellkave_inventory and spellkave_item_detail also carry quantity); spellkave_entity_container returns containment only, never quantity.",
		minLength: 1,
	}),
});

declareTool({
	name: "spellkave_entity",
	label: "Spellkave Entity",
	description: "Read an entity's identity row by entity_id (numeric id, 'entity:N', or a manifest key) — entity_def_id, name, kind, and stack quantity — or null if it does not resolve. General-purpose quantity surface outside the PLAYER inventory flow (e.g. verifying a coin stack shrank by a purchase price, or a purchased ware landed with the right count); spellkave_inventory and spellkave_item_detail also carry quantity, while spellkave_entity_container exposes containment only, never quantity.",
	executionMode: "parallel",
	roles: ["DM"],
	admission: { anyOf: [{ kind: "publisher" }], ports: ["publisherRead"] },
	parameters: ENTITY_PARAMS,
});

export const ENTITY_CONTAINER_PARAMS = Type.Object({
	entity_id: Type.String({
		description:
			"Contained entity identifier. Returns the container that holds it, or null if it is not contained.",
		minLength: 1,
	}),
});

declareTool({
	name: "spellkave_entity_container",
	label: "Spellkave Entity Container",
	description: "Read the container that holds a given entity, or null if it is not contained.",
	executionMode: "parallel",
	roles: ["DM"],
	admission: { anyOf: [{ kind: "publisher" }], ports: ["publisherRead"] },
	parameters: ENTITY_CONTAINER_PARAMS,
});

export const OBSERVER_KNOWLEDGE_PARAMS = Type.Object({
	observer_id: Type.String({
		description:
			"Observer body entity identifier. Returns what that body has perceived (entities, action facts, traces).",
		minLength: 1,
	}),
});

declareTool({
	name: "spellkave_observer_knowledge",
	label: "Spellkave Observer Knowledge",
	description: "Read an observer body's knowledge of entities. Body-keyed fog-of-war view; use the place and trace knowledge tools for those domains.",
	executionMode: "parallel",
	roles: ["DM"],
	admission: { anyOf: [{ kind: "publisher" }], ports: ["publisherRead"] },
	parameters: OBSERVER_KNOWLEDGE_PARAMS,
});

export const OBSERVER_PLACE_KNOWLEDGE_PARAMS = Type.Object({
	observer_id: Type.String({
		description:
			"Observer body entity identifier. Returns the place nodes that body has perceived.",
		minLength: 1,
	}),
});

declareTool({
	name: "spellkave_observer_place_knowledge",
	label: "Spellkave Observer Place Knowledge",
	description: "Read the place nodes an observer body has perceived. Body-keyed fog-of-war view.",
	executionMode: "parallel",
	roles: ["DM"],
	admission: { anyOf: [{ kind: "publisher" }], ports: ["publisherRead"] },
	parameters: OBSERVER_PLACE_KNOWLEDGE_PARAMS,
});

export const OBSERVER_TRACE_KNOWLEDGE_PARAMS = Type.Object({
	observer_id: Type.String({
		description:
			"Observer body entity identifier. Returns the inscribed-trace knowledge that body has perceived (seam A + seam B — ADR-0040).",
		minLength: 1,
	}),
});

declareTool({
	name: "spellkave_observer_trace_knowledge",
	label: "Spellkave Observer Trace Knowledge",
	description: "Read the inscribed traces an observer body has perceived (seam A inscription-time + seam B arrival scan — ADR-0040). Body-keyed fog-of-war view.",
	executionMode: "parallel",
	roles: ["DM"],
	admission: { anyOf: [{ kind: "publisher" }], ports: ["publisherRead"] },
	parameters: OBSERVER_TRACE_KNOWLEDGE_PARAMS,
});

export const ENTITY_BODY_PARAMS = Type.Object({
	entity_id: Type.String({
		description: "Entity identifier. Returns its body row, or null if it has none.",
		minLength: 1,
	}),
});

declareTool({
	name: "spellkave_entity_body",
	label: "Spellkave Entity Body",
	description: "Read the body row for an entity, or null if it has none.",
	executionMode: "parallel",
	roles: ["DM"],
	admission: { anyOf: [{ kind: "publisher" }], ports: ["publisherRead"] },
	parameters: ENTITY_BODY_PARAMS,
});

export const ACTOR_PRINCIPALS_PARAMS = Type.Object({});

declareTool({
	name: "spellkave_status",
	label: "Spellkave Status",
	description: "Read current Spellkave world status from the SDK snapshot.",
	executionMode: "parallel",
	roles: ["DM"],
	admission: { anyOf: [{ kind: "publisher" }], ports: ["publisherRead"] },
	parameters: ACTOR_PRINCIPALS_PARAMS,
});

declareTool({
	name: "spellkave_actor_principals",
	label: "Spellkave Actor Principals",
	description: "Read all actor-to-body bindings: who is currently inhabiting each body. Returns actor_id, name, and current_body (entity id) for every registered actor. Use to observe intermediate state during possession handoffs (e.g. verify the steward moved into the hero body).",
	executionMode: "parallel",
	roles: ["DM"],
	admission: { anyOf: [{ kind: "publisher" }], ports: ["publisherRead"] },
	parameters: ACTOR_PRINCIPALS_PARAMS,
});

declareTool({
	name: "spellkave_wake_up",
	label: "Spellkave Wake Up",
	description: "Seed wake-up perception for the active actor's current node via the approved r_actor_wake_up path. Idempotent; call once after connecting. Fire-and-confirm (read observer_knowledge to verify).",
	executionMode: "sequential",
	roles: ["DM"],
	admission: { anyOf: [{ kind: "publisher" }], ports: ["publisherRead"] },
	parameters: ACTOR_PRINCIPALS_PARAMS,
});

export const COMMUNICATE_PARAMS = Type.Object({
	target_ref: Type.String({
		description:
			"Typed target reference to communicate with — use an observed participant or location reference (e.g. 'entity:42'). The world authoritatively validates the attempt; a bare numeric id is ambiguous and may be rejected or misresolved.",
		minLength: 1,
	}),
	action_id: Type.String({ description: "Speech-act identifier to perform.", minLength: 1 }),
	dispatch_text: Type.Optional(
		Type.String({
			description:
				"Optional words to say. On acceptance they are delivered to the world as dispatch_text, echoed in the receipt, and may open the bounded reply window.",
		}),
	),
	occurrence_id: Type.Optional(
		Type.String({
			description: "Open prompt occurrence_id from spellkave_manipulation_context.prompts (or orient). The action_id must be listed in its response_action_ids. The tool resolves the source_ref and builds semantic context; the world validates the answer at dispatch.",
			pattern: DECIMAL_ID_PATTERN,
		}),
	),
	args_json: Type.Optional(
		Type.String({
			description:
				"Optional JSON argument blob, passed 1:1 to the world. Defaults to '{}'. For an authored session opener, participant_entity_ids is a nonempty list of up to 64 distinct runtime body ids; the session definition and grid remain authored, and older modules refuse this argument before dispatch. For an action that creates an entity, definition_ref names an allowed definition; the world checks the choice against the action's authored limits. For a prompt-bound answer, supply occurrence_id from the prompt row; the tool builds semantic context. Do not send semantic_context or semanticContext in args_json.",
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_communicate",
	label: "Spellkave Communicate",
	description: "Attempt one authored speech act against one typed target. Use an observed participant or world target and an authored action_id; the world authoritatively validates fresh state. An accepted utterance is echoed, may observe one bounded reply, and leaves later speech delivery in pushes. A prompt-bound answer (occurrence_id), or an utterance on an action that carries an authored input form (a name or text field), also returns the next open prompt row as receipt.next_prompt, waited for inside the same reply window plus a short grace after the reply, so the next answer needs no manipulation_context read; next_prompt.status says whether a row opened, was already open, or timed out. An action's input.fields[].channel (from spellkave_manipulation_context) says how a field travels: \"utterance\" fields are read from what you say (plain text for one field, a JSON object keyed by field name for several); sending them in args_json is refused as utterance_required before dispatch.",
	executionMode: "sequential",
	roles: ["PLAYER"],
	admission: { anyOf: [{ kind: "character" }], ports: [] },
	parameters: COMMUNICATE_PARAMS,
});

export const SESSION_OPEN_PARAMS = Type.Object({
	session_def_id: Type.String({
		description: "Session definition identifier to open.",
		minLength: 1,
	}),
	participants_csv: Type.Optional(
		Type.String({
			description:
				"Optional comma-separated participant body ids the caller directly controls. Defaults to empty.",
		}),
	),
});

declareTool({
	name: "spellkave_session_open",
	label: "Spellkave Session Open",
	description: "Open an interaction session (e.g. dialogue, combat) for bodies the caller directly controls via r_session_open. Seeing a body through a grant does not permit opening for it. Publisher maintenance may set up other participants. Success is provenance-observed.",
	executionMode: "sequential",
	roles: ["DM"],
	admission: { anyOf: [{ kind: "publisher" }], ports: ["publisherRead"] },
	parameters: SESSION_OPEN_PARAMS,
});

export const SESSION_CLOSE_PARAMS = Type.Object({
	control_tokens: Type.Optional(
		Type.Array(CONTROL_TOKEN_PARAMS, {
			minItems: 1,
			maxItems: 64,
			description:
				"Original control observations for every Service participant you directly drive. Copy the observations from the decision snapshot; stale, missing or held observations refuse the whole close before any effects.",
		}),
	),
	session_id: Type.String({ description: "Decimal session ID to close.", pattern: DECIMAL_ID_PATTERN }),
	outcome: Type.String({
		description: "Terminal session outcome: completed, abandoned, or failed.",
		minLength: 1,
	}),
});

declareTool({
	name: "spellkave_session_close",
	label: "Spellkave Session Close",
	description: "Close an interaction session for the active actor via the approved r_session_close path. Success is state-observed.",
	executionMode: "sequential",
	roles: ["DM"],
	admission: { anyOf: [{ kind: "publisher" }], ports: ["publisherRead"] },
	parameters: SESSION_CLOSE_PARAMS,
});

export const SESSION_MOVE_PARAMS = Type.Object({
	session_id: Type.String({ description: "Decimal session ID to advance.", pattern: DECIMAL_ID_PATTERN }),
	move_template_id: Type.String({
		description: "Move template identifier to submit.",
		minLength: 1,
	}),
});

declareTool({
	name: "spellkave_session_move",
	label: "Spellkave Session Move",
	description: "Submit a move within an interaction session for the active actor via the approved r_session_move path. Success is state-observed.",
	executionMode: "sequential",
	roles: ["DM"],
	admission: { anyOf: [{ kind: "publisher" }], ports: ["publisherRead"] },
	parameters: SESSION_MOVE_PARAMS,
});

export const END_TURN_PARAMS = Type.Object({}, { additionalProperties: false });

declareTool({
	name: "spellkave_end_turn",
	label: "Spellkave End Turn",
	description: "End the connected actor's current turn in the in-world turn/scene (not the MCP connection), without supplying a session id. The world resolves active participation and rejects no-session/off-turn calls (`no_session` still allows exploration; or it is not your turn). NOTE: advancing the turn does NOT refresh the new current actor's available actions — only turn-gated (action-economy) rows are recomputed on a turn boundary; other available actions stay whatever they were. Movement is unaffected either way: spellkave_scene's exits are always current, so they are never stale from a missed refresh. On dispatch, the result carries `receipt` (what the world did) and a sibling `observation` (a fixed 'Your turn ends.' line on success, or 'Nothing happens.' on rejection). On a successful advance, the receipt also carries the NEW in-world `session` block (`in_session`/`current_actor`/`my_turn`) — whose turn it is next in that scene, not the MCP connection.",
	executionMode: "sequential",
	roles: ["PLAYER"],
	admission: { anyOf: [{ kind: "character" }], ports: [] },
	parameters: END_TURN_PARAMS,
});

export const MANIPULATE_PARAMS = Type.Object({
	...AS_BODY_PARAMS,
	...ORIGINAL_CONTROL_TOKEN,

	target_ref: Type.String({
		description:
			"Typed target reference to manipulate — prefer target_ref from spellkave_manipulation_context when it is ready (e.g. 'entity:42', 'item:7'). Direct typed attempts remain allowed; the world authoritatively validates them. A bare numeric id is ambiguous (defaults to entity) and will misresolve a contained item's location, e.g. rejecting a self-targeted item use as out_of_range (#1838). A carried item is an item: target; the inventory handle 'i:7' is read as 'item:7'.",
		minLength: 1,
	}),
	action_id: Type.String({
		description:
			"Open authored action identifier to attempt against the target — prefer action_id from spellkave_manipulation_context when it is ready; it is discovery data, not an eligibility guarantee.",
		minLength: 1,
	}),
	args_json: Type.Optional(
		Type.String({
			description:
				"Optional JSON argument blob, passed 1:1 to the world. Defaults to '{}'. For an authored session opener, participant_entity_ids is a nonempty list of up to 64 distinct runtime body ids; the session definition and grid remain authored, and older modules refuse this argument before dispatch. For an action that creates an entity, definition_ref names an allowed definition; the world checks the choice against the action's authored limits. May include participant_context (an mpc:<id> token from spellkave_manipulation_context.participants) when the action has more than one disclosed participant binding. For a prompt-bound action, supply occurrence_id from the prompt row; the tool builds semantic context. Do not send semantic_context or semanticContext in args_json.",
		}),
	),
	occurrence_id: Type.Optional(
		Type.String({
			description: "Open prompt occurrence_id from spellkave_manipulation_context.prompts (or orient). The action_id must be listed in its response_action_ids. The tool resolves the source_ref and builds semantic context; the world validates the answer at dispatch.",
			pattern: DECIMAL_ID_PATTERN,
		}),
	),
	participant_context: Type.Optional(
		Type.String({
			description:
				"Optional mpc:<id> token from spellkave_manipulation_context.participants for this action. Required when the ready context lists more than one participant row for the action (e.g. Load with two bolts). May also be placed inside args_json; the two must agree.",
			minLength: 1,
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_manipulate",
	label: "Spellkave Manipulate",
	description: "Attempt one authored action against one typed target. Prefer action_id and target_ref from spellkave_manipulation_context when it is ready; those facts support composition but never promise success. Direct typed attempts remain allowed and the world authoritatively validates fresh state. Args pass 1:1 and success is provenance-observed. For a prompt-bound dialog answer (a prompts[] row, dm/dialog/choice/N) or any free-text creation field use spellkave_communicate instead: it carries the utterance and returns the next open prompt row on its receipt; this tool does not. A field whose input.fields[].channel is \"utterance\" cannot be sent here: the attempt is refused as utterance_required and names the spellkave_communicate speech act to use.",
	executionMode: "sequential",
	roles: ["PLAYER"],
	admission: {
		anyOf: [{ kind: "character" }, { kind: "prefix", prefix: "frontier." }],
		ports: [],
		argumentGates: [
			"Select an eligible caller-owned binding when multiple presences can perform this act; server checks target extent and consent for as_body_id.",
		],
	},
	parameters: MANIPULATE_PARAMS,
});

/** Direct sensing is a typed attempt. `spellkave_sense_context` supplies
 * factual query syntax; the server freshly selects and authorizes it. */
export const SENSE_PARAMS = Type.Object({
	...AS_BODY_PARAMS,
	...ORIGINAL_CONTROL_TOKEN,

	query_kind: Type.String({
		description:
			"Authored sensing query identifier from spellkave_sense_context (for example 'look'). The server authoritatively selects and validates it.",
		minLength: 1,
	}),
	visibility: Type.String({
		description: "Authored visibility class from spellkave_sense_context (for example 'Local').",
		minLength: 1,
	}),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_sense",
	label: "Spellkave Sense",
	description: "Attempt one typed sensing query from spellkave_sense_context. The world freshly selects and authorizes the outcome; a returned query is discovery data, never a success guarantee.",
	executionMode: "sequential",
	roles: ["PLAYER"],
	admission: { anyOf: [{ kind: "character" }], ports: [] },
	parameters: SENSE_PARAMS,
});

export const RELEASE_CLAIM_PARAMS = Type.Object({
	target_ref: Type.String({
		description:
			"Target entity or item reference, or bare decimal entity ID, whose claim or lock this actor releases.",
		minLength: 1,
	}),
});

declareTool({
	name: "spellkave_release_claim",
	label: "Spellkave Release Claim",
	description: "Release a claim/lock the active actor holds on a target (multiplayer contention) via the approved r_release_claim path. Success is provenance-observed.",
	executionMode: "sequential",
	roles: ["DM"],
	admission: { anyOf: [{ kind: "publisher" }], ports: ["publisherRead"] },
	parameters: RELEASE_CLAIM_PARAMS,
});

export const WAKE_UP_PARAMS = Type.Object({});

export const READ_ONLY_TOOL_NAMES = [
	SPELLKAVE_STATUS_TOOL,
	SPELLKAVE_EVENTS_TOOL,
	SPELLKAVE_SUGGEST_NEXT_ACTION_TOOL,
	SPELLKAVE_MANIPULATION_CONTEXT_TOOL,
	SPELLKAVE_SENSE_CONTEXT_TOOL,
	SPELLKAVE_ENTITY_CONTAINER_TOOL,
	SPELLKAVE_OBSERVER_KNOWLEDGE_TOOL,
	SPELLKAVE_OBSERVER_PLACE_KNOWLEDGE_TOOL,
	SPELLKAVE_OBSERVER_TRACE_KNOWLEDGE_TOOL,
	SPELLKAVE_TRACES_TOOL,
	SPELLKAVE_TRACE_DETAIL_TOOL,
	SPELLKAVE_SESSION_STATUS_TOOL,
	SPELLKAVE_REACTION_OPTIONS_TOOL,
	SPELLKAVE_INTERVENTION_WINDOWS_TOOL,
	SPELLKAVE_ENTITY_BODY_TOOL,
	SPELLKAVE_ACTOR_PRINCIPALS_TOOL,
] as const;

export const TOOL_SCHEMAS = {
	[SPELLKAVE_STATUS_TOOL]: STATUS_PARAMS,
	[SPELLKAVE_EVENTS_TOOL]: EVENTS_PARAMS,
	[SPELLKAVE_SUGGEST_NEXT_ACTION_TOOL]: SUGGEST_NEXT_ACTION_PARAMS,
	[SPELLKAVE_MOVE_TOOL]: MOVE_PARAMS,
	[SPELLKAVE_MANIPULATION_CONTEXT_TOOL]: MANIPULATION_CONTEXT_PARAMS,
	[SPELLKAVE_SENSE_CONTEXT_TOOL]: SENSE_CONTEXT_PARAMS,
	[SPELLKAVE_ENTITY_TOOL]: ENTITY_PARAMS,
	[SPELLKAVE_ENTITY_CONTAINER_TOOL]: ENTITY_CONTAINER_PARAMS,
	[SPELLKAVE_OBSERVER_KNOWLEDGE_TOOL]: OBSERVER_KNOWLEDGE_PARAMS,
	[SPELLKAVE_OBSERVER_PLACE_KNOWLEDGE_TOOL]: OBSERVER_PLACE_KNOWLEDGE_PARAMS,
	[SPELLKAVE_OBSERVER_TRACE_KNOWLEDGE_TOOL]: OBSERVER_TRACE_KNOWLEDGE_PARAMS,
	[SPELLKAVE_TRACES_TOOL]: TRACE_ENTRIES_PARAMS,
	[SPELLKAVE_TRACE_DETAIL_TOOL]: TRACE_DETAIL_PARAMS,
	[SPELLKAVE_SESSION_STATUS_TOOL]: SESSION_STATUS_PARAMS,
	[SPELLKAVE_REACTION_OPTIONS_TOOL]: REACTION_OPTIONS_PARAMS,
	[SPELLKAVE_INTERVENTION_WINDOWS_TOOL]: INTERVENTION_WINDOWS_PARAMS,
	[SPELLKAVE_REACT_OPTION_TOOL]: REACT_OPTION_PARAMS,
	[SPELLKAVE_ENTITY_BODY_TOOL]: ENTITY_BODY_PARAMS,
	[SPELLKAVE_ACTOR_PRINCIPALS_TOOL]: ACTOR_PRINCIPALS_PARAMS,
	[SPELLKAVE_COMMUNICATE_TOOL]: COMMUNICATE_PARAMS,
	[SPELLKAVE_SENSE_TOOL]: SENSE_PARAMS,
	[SPELLKAVE_SESSION_OPEN_TOOL]: SESSION_OPEN_PARAMS,
	[SPELLKAVE_SESSION_CLOSE_TOOL]: SESSION_CLOSE_PARAMS,
	[SPELLKAVE_SESSION_MOVE_TOOL]: SESSION_MOVE_PARAMS,
	[SPELLKAVE_END_TURN_TOOL]: END_TURN_PARAMS,
	[SPELLKAVE_MANIPULATE_TOOL]: MANIPULATE_PARAMS,
	[SPELLKAVE_RELEASE_CLAIM_TOOL]: RELEASE_CLAIM_PARAMS,
	[SPELLKAVE_WAKE_UP_TOOL]: WAKE_UP_PARAMS,
} as const;

export * from "./authoring-schemas";
export * from "./authoring-tool-names";

export const SPELLKAVE_PACE_TIME_TOOL = "spellkave_pace_time";
export const PACE_TIME_PARAMS = Type.Object(
	{
		op: Type.Union([
			Type.Literal("pause"),
			Type.Literal("resume"),
			Type.Literal("step"),
			Type.Literal("interval"),
		]),
		ticks: Type.Optional(Type.Integer({ minimum: 1, maximum: 10000 })),
		seconds: Type.Optional(Type.Integer({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER })),
	},
	{ additionalProperties: false },
);

declareTool({
	name: "spellkave_pace_time",
	label: "Spellkave Pace Time",
	description: "Pause, resume, step or change the shared clock interval as the caller. Requires a live frontier.pace_time grant and the caller world-connection port; publisher connections are refused. Step accepts ticks (default 1); interval requires seconds within publisher-configured bounds. Returns correlated event id and clock state. Hosted capability routing is supplied by authority-tools-over-mcp. Returned reducer refusals have status rejected, refusal_code, reason and retryable.",
	executionMode: "sequential",
	roles: [],
	admission: {
		anyOf: [{ kind: "all", capabilities: ["frontier.pace_time"] }],
		ports: ["paceTime"],
	},
	parameters: PACE_TIME_PARAMS,
});

export * from "./grant-schemas";

export const ACTING_CONTEXT_PARAMS = Type.Object(
	{
		binding_id: Type.Optional(
			Type.String({
				description:
					"Select a currently caller-owned presence binding. Omit to list your contexts.",
			}),
		),
		character: Type.Optional(
			Type.Boolean({
				description: "Select your primary character. Mutually exclusive with binding_id.",
			}),
		),
	},
	{ additionalProperties: false },
);

declareTool({
	name: "spellkave_acting_context",
	label: "Spellkave Acting Context",
	description: "List or explicitly select your current character or caller-owned presence binding for this session. Selection is revalidated on every call; revoked and foreign bindings refuse. Select one of the listed binding ids when a privileged act is ambiguous. This does not grant roles or transfer NPC consent.",
	executionMode: "sequential",
	roles: [],
	admission: {
		anyOf: [{ kind: "prefix", prefix: "frontier." }, { kind: "presence" }],
		ports: ["actingContext"],
	},
	parameters: ACTING_CONTEXT_PARAMS,
});

export * from "./scene-schemas";
