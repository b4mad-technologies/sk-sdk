// Player prose uses stable refusal codes; move diagnostics can refine the cause.

const UNKNOWN_REFUSAL = "That did not work.";

const REFUSAL_PROSE: Record<string, string> = {
	"AUTH-CONTROL-001": "You are not allowed to act for that body.",
	"SEAT-PIN-001": "Your chosen hero is not available in this world.",
	"ACTOR-DRIVER-001": "You cannot guide that body right now.",
	"MOVE-LANDING-001": "You are not allowed to go there.",
	"SPATIAL-POSITION-001": "You have no place to wake up here.",
	"SESSION-ERROR-001": "That shared activity is no longer available.",
	"SESSION-PARTICIPANTS-001": "You cannot join that activity.",
	"SENSE-QUERY-001": "That is not a way you can look around.",
	"REACTION-ERROR-001": "That response is no longer available.",
	"REDUCER-ERROR-001": "The world could not complete that action.",
	reaction_depth_exceeded: "You cannot respond any further to that.",
	driver_control_held: "Someone else is guiding that body.",
	driver_control_missing_token: "Your hold on that body needs to be checked again.",
	driver_control_missing_state: "You cannot guide that body right now.",
	driver_control_stale_generation: "Your hold on that body has changed.",
	driver_control_wrong_world: "That body belongs to another world.",
	steering_requires_person_consent: "You need permission to guide that person.",
	steering_requires_impersonate_extent: "You cannot guide that body from here.",
	action_budget_exhausted: "No effort is available for that action.",
	action_recharging: "That is not ready yet.",
	unknown_economy_channel: "You cannot spend that kind of effort here.",
	action_economy_observability_error: "The world cannot tell whether you may act.",
	not_your_turn: "It is not your turn.",
	actor_authorization_failed: "You are not allowed to do that.",
	predicate_rejected: "That cannot be done right now.",
	affordance_selection_failed: "Nothing here lets you do that.",
	bound_exhausted: "You have nothing left to spend on that.",
	claim_contended: "Someone else already has hold of that.",
	insufficient_item_quantity: "You do not have enough of that.",
	invalid_args: "That is not a way you can do this.",
	invalid_outcome_template: "The world does not know how that should end.",
	invalid_resolution_mode: "The world does not know how to settle that.",
	manipulation_rejected: "That did not take.",
	missing_action_definition: "You do not know how to do that.",
	out_of_range: "That is too far away to reach.",
	precondition_failed: "The moment is not right for that.",
	self_target_not_eligible: "You cannot do that to yourself.",
	stale_item_source: "That is no longer in your hands.",
	stale_target: "That is no longer where you saw it.",
	unreachable_target: "You cannot get to that from here.",
	abandoned: "That was given up before it finished.",
	felicity_rejected: "That is not a fitting thing to say.",
	// ADR-0142 D-3: a prompt-bound answer sent without its open prompt.
	prompt_context_required: "That answer belongs to a question nobody is asking you right now.",
	predicate_no_longer_holds: "The way is closed to you right now.",
	movement_reach_exceeded: "That is farther than you can go.",
	movement_budget_exhausted: "You have no movement left.",
	spatial_missing_edge_or_relation: "There is no way there from here.",
	spatial_blocked_substrate_crossing: "Something blocks the way.",
	spatial_invalid_target_reference: "That is not a place you can go to.",
};

/** One world-legible English sentence for a manipulate refusal code. */
export function describeRefusal(reason: string): string {
	return REFUSAL_PROSE[reason] ?? UNKNOWN_REFUSAL;
}

// sk-jay0.1.46: the world-legible sentence above deliberately carries no
// engine token, so it cannot tell a tool-driving player WHERE the missing
// fact lives. This second register does: one sentence per code naming the
// PLAYER tool and field that repairs the call. Only codes whose remedy is a
// tool-surface fact (not a world fact) get a row; a blind player reads
// `player_message`, a tool caller reads `tool_hint`.
const REFUSAL_TOOL_HINT: Record<string, string> = {
	prompt_context_required:
		'Read the matching open prompts[] row from spellkave_manipulation_context. Send its occurrence_id with a listed response_action_ids entry as action_id to spellkave_manipulate or spellkave_communicate.',
};

/** Tool-surface repair hint for a refusal code, or undefined when the remedy is a world fact. */
export function describeRefusalToolHint(reason: string): string | undefined {
	return REFUSAL_TOOL_HINT[reason];
}

function parseFailureDetailReason(detail: string | undefined): string | undefined {
	if (detail === undefined || detail === "") return undefined;
	try {
		const parsed: unknown = JSON.parse(detail);
		if (parsed !== null && typeof parsed === "object" && "reason" in parsed) {
			const nested = (parsed as { reason: unknown }).reason;
			if (typeof nested === "string" && nested !== "") return nested;
		}
	} catch {
		// Malformed detail is not a code — fall through.
	}
	return undefined;
}

/**
 * Engine refusal code from a manipulate result. Precedence matches the
 * live SDK path: `provenance.failure_kind` (evaluation_provenance) →
 * known top-level `reason` (including returned refusal codes) → legacy
 * `failure_detail` JSON `.reason`, retained only as a prose fallback.
 */
export function refusalCodeFromActResult(result: {
	reason?: string;
	failure_detail?: string;
	provenance?: { failure_kind?: string; failure_detail?: string };
}): string | undefined {
	const kind = result.provenance?.failure_kind;
	if (typeof kind === "string" && kind !== "") return kind;
	if (result.reason && Object.hasOwn(REFUSAL_PROSE, result.reason)) return result.reason;
	const fromDetail =
		parseFailureDetailReason(result.provenance?.failure_detail) ??
		parseFailureDetailReason(result.failure_detail);
	if (fromDetail !== undefined) return fromDetail;
	if (result.reason !== undefined && result.reason !== "") return result.reason;
	return undefined;
}

const SELECTION_SKIP_PROSE: Record<string, string> = {
	capability_not_held: "You do not have the capability needed for this action.",
	not_your_turn: "It is not your turn.",
	predicate_false: "A requirement for this action is not met.",
	no_candidates: "No action is available here.",
	// These describe where a candidate applies, not malformed authoring.
	// A different candidate can reach its predicate in the same attempt.
	niche_unresolved: "This action is not available here.",
	movement_descriptor_mismatch: "This action does not offer a way to move.",
};

const MISCONFIGURED_SELECTION_REASONS = new Set([
	"missing_outcome_reference",
	"missing_outcome_template",
	"invalid_outcome_expression",
	"action_descriptor_missing",
	"unknown_field",
	"unknown_binding",
	"predicate_error",
]);

// Only the documented envelope refines prose. Never expose template IDs,
// original detail text, or predicate/target facts in the player message.
function describeSelectionRefusal(
	detail: string | undefined,
	manipulation: boolean,
): string | undefined {
	if (!detail) return undefined;
	let parsed: unknown;
	try {
		parsed = JSON.parse(detail);
	} catch {
		return undefined;
	}
	if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)
		|| !("selection_skips" in parsed) || !Array.isArray(parsed.selection_skips)) {
		return undefined;
	}
	if (parsed.selection_skips.length === 0) {
		return manipulation ? "Nothing here offers that action." : undefined;
	}
	const sentences = new Map<string, string>();
	for (const skip of parsed.selection_skips) {
		if (skip === null || typeof skip !== "object" || Array.isArray(skip)
			|| typeof skip.template_id !== "string" || typeof skip.reason !== "string") {
			return undefined;
		}
		const sentence = MISCONFIGURED_SELECTION_REASONS.has(skip.reason)
			? "This action is misconfigured in the world; tell the DM or author."
			: Object.hasOwn(SELECTION_SKIP_PROSE, skip.reason)
				? SELECTION_SKIP_PROSE[skip.reason]
				: undefined;
		// A future reason may change the explanation; keep the generic fallback.
		if (sentence === undefined) return undefined;
		sentences.set(skip.reason, sentence);
	}
	// A valid outcome for another verb (for example movement) can have no
	// manipulation action descriptor. If a candidate reached a concrete rule
	// refusal, that explains this attempt; the other verb is not evidence that
	// the attempted action is broken. With no such candidate, retain the defect.
	if (["predicate_false", "capability_not_held", "not_your_turn"].some(reason => sentences.has(reason))) {
		sentences.delete("action_descriptor_missing");
	}
	return [...new Set(sentences.values())].join(" ");
}

/** Selection diagnostics refine manipulation prose without changing its refusal code. */
export function describeManipulateRefusal(reason: string, detail: string | undefined): string {
	return describeSelectionRefusal(detail, true) ?? describeRefusal(reason);
}

/** Refine only documented movement diagnostics; never interpret predicate DSL as a remedy. */
export function describeMoveRefusal(reason: string, detail: string | undefined): string {
	const selection = describeSelectionRefusal(detail, false);
	if (selection !== undefined) return selection;
	if (reason === "predicate_rejected" || reason === "predicate_no_longer_holds") {
		const fields = detail?.split(";") ?? [];
		if (fields.includes("missing_traversal_affordance")) {
			return "This exit has no traversal action available, so you cannot move through it.";
		}
		const template = fields.find((field) => field.startsWith("affordance_template="))
			?.slice("affordance_template=".length);
		if (template && fields.includes("predicate_value=false")) {
			return `You cannot move through this exit because the traversal requirement “${template}” is not satisfied.`;
		}
	}
	return describeRefusal(reason);
}
