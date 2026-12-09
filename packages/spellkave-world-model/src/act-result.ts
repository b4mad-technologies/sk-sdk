/** Diagnostics emitted by the TypeScript runtime. The Luau host owns a separate
 * closed set; neither set is server vocabulary or an alias of the other. */
export type HostCode =
	| "ambiguous_handle"
	| "cross_domain"
	| "invalid_move_params"
	| "invalid_sensing_descriptor"
	| "malformed_args"
	| "move_in_flight"
	| "no_active_session"
	| "not_configured"
	| "not_connected"
	| "not_your_turn"
	| "option_unavailable"
	| "participant_context_conflict"
	| "participant_context_required"
	| "stale_handle"
	| "unknown_handle"
	| "unknown_participant_context"
	| "unsupported_manipulation_contract"
	| "unsupported_scene_action"
	| "unsupported_verb_class"
	| "utterance_required"
	/** Classifier-only fallback for a nonempty unregistered local code; no tool emits it. */
	| "unrecognized_host_code";

/** Canonical local diagnostic values, shared with roster adapters. */
export const HOST_CODES: Readonly<Record<HostCode, true>> = Object.freeze({
	ambiguous_handle: true,
	cross_domain: true,
	invalid_move_params: true,
	invalid_sensing_descriptor: true,
	malformed_args: true,
	move_in_flight: true,
	no_active_session: true,
	not_configured: true,
	not_connected: true,
	not_your_turn: true,
	option_unavailable: true,
	participant_context_conflict: true,
	participant_context_required: true,
	stale_handle: true,
	unknown_handle: true,
	unknown_participant_context: true,
	unsupported_manipulation_contract: true,
	unsupported_scene_action: true,
	unsupported_verb_class: true,
	utterance_required: true,
	unrecognized_host_code: true,
});

/** Whether a value belongs to the TypeScript runtime's closed local code set. */
export function isHostCode(value: unknown): value is HostCode {
	return typeof value === "string" && Object.hasOwn(HOST_CODES, value);
}

function localHostCode(value: unknown): HostCode | null {
	return nonEmptyString(value) === null ? null : isHostCode(value) ? value : "unrecognized_host_code";
}

/** Failure kinds shared by player clients while the server catalogue omits them.
 * Other kinds may still be forwarded verbatim from provenance. */
export const SHARED_FAILURE_KINDS = [
	"actor_authorization_failed",
	"capability_not_held",
	"claim_contended",
	"out_of_range",
	"precondition_failed",
	"predicate_rejected",
	"stale_target",
] as const;

/**
 * Closed player-facing classification of one PLAYER act-tool envelope.
 *
 * A reader, not a sniffer: discriminators are modelled fields
 * (`receipt.outcome`, `observation === null` + `observation_gap`,
 * `conversation.response.text`). The default arm is `undescribable`.
 * Quiet cannot be the default. See
 * `ledger/designs/play-act-result-vocabulary.md`.
 */

export type ActPlayerResult =
	| {
			kind: "rejected";
			admission: "rejected" | "unobserved" | "not_offered" | "in_flight";
			outcome: "rejected" | "unobserved";
			failure_kind?: string;
			refusal_code?: string;
			/** @description Local diagnostic, never a server code. unrecognized_host_code is classifier-only for a nonempty unregistered raw local code; no tool emits it. */
			host_code?: HostCode;
			player_message: string | null;
			reason: string | null;
	  }
	| {
			kind: "happened";
			outcome: "accepted";
			observation: string | null;
			spoken_by_player: string | null;
			reply: { speaker_name: string | null; text: string } | null;
			awaiting_response: boolean;
			resolution_message: string | null;
	  }
	| { kind: "quiet"; outcome: "accepted"; gap: string }
	| { kind: "undescribable"; outcome: "accepted" | "unobserved"; keys: string[] };

/**
 * Player-facing fallback for an action whose outcome was not confirmed.
 */
export const UNCONFIRMED_OUTCOME_MESSAGE = "The outcome could not be confirmed.";

const PREDISPATCH = new Set([
	"unknown_handle",
	"ambiguous_handle",
	"invalid_sensing_descriptor",
	"unsupported_verb_class",
	"cross_domain",
	"stale_handle",
	"option_unavailable",
	"move_in_flight",
]);

const VERB_KEYS = ["manipulate", "communicate", "sense", "move", "reaction", "advance"] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function ownKeys(value: unknown): string[] {
	return isRecord(value) ? Object.keys(value).sort() : [];
}

function unwrapDetails(input: unknown): unknown {
	if (isRecord(input) && "details" in input) return input.details;
	return input;
}

function nonEmptyString(value: unknown): string | null {
	return typeof value === "string" && value.trim() !== "" ? value : null;
}

function nestedVerb(receipt: Record<string, unknown>): Record<string, unknown> | null {
	for (const key of VERB_KEYS) {
		const inner = receipt[key];
		if (isRecord(inner)) return inner;
	}
	return null;
}

function readReply(
	conversation: Record<string, unknown> | null,
): { speaker_name: string | null; text: string } | null {
	if (conversation === null || !isRecord(conversation.response)) return null;
	const text = nonEmptyString(conversation.response.text);
	if (text === null) return null;
	const name = nonEmptyString(conversation.response.speaker_name);
	return { speaker_name: name, text };
}

function happenedFields(details: Record<string, unknown>, receipt: Record<string, unknown>) {
	const conversation = isRecord(details.conversation) ? details.conversation : null;
	const spoken = conversation === null ? null : nonEmptyString(conversation.spoken_by_player);
	const verb = nestedVerb(receipt);
	return {
		observation: nonEmptyString(details.observation),
		spoken_by_player: spoken,
		reply: readReply(conversation),
		awaiting_response: conversation?.awaiting_response === true,
		resolution_message: verb === null ? null : nonEmptyString(verb.player_message),
	};
}

/**
 * Reads a tool result or its details envelope into the closed player-action vocabulary. Uses
 * explicit receipt, observation and reply fields; unfamiliar results remain undescribable
 * rather than being treated as quiet success.
 */
export function classifyActResult(input: unknown): ActPlayerResult {
	const details = unwrapDetails(input);
	if (!isRecord(details)) return { kind: "undescribable", outcome: "unobserved", keys: [] };

	const receipt = details.receipt;
	if (isRecord(receipt) && (receipt.status === "dispatched" || receipt.status === "rejected")) {
		const outcome = receipt.outcome;
		if (outcome === "rejected" || outcome === "unobserved") {
			const verb = nestedVerb(receipt);
			const hostCode = outcome === "rejected" ? localHostCode(nonEmptyString(receipt.host_code) ?? nonEmptyString(verb?.host_code) ?? nonEmptyString(details.host_code)) : null;
			// A foreign/newer diagnostic is still LOCAL; never turn it into server codes.
			const serverRejected = outcome === "rejected" && hostCode === null;
			const failureKind = serverRejected ? nonEmptyString(verb?.failure_kind) : null;
			const refusalCode = serverRejected ? nonEmptyString(verb?.refusal_code) : null;
			return {
				kind: "rejected",
				admission: outcome,
				outcome,
				...(hostCode === null ? {} : { host_code: hostCode }),
				...(failureKind === null ? {} : { failure_kind: failureKind }),
				...(refusalCode === null ? {} : { refusal_code: refusalCode }),
				player_message: verb === null ? null : nonEmptyString(verb.player_message),
				reason: nonEmptyString(verb?.reason) ?? nonEmptyString(receipt.reason) ?? nonEmptyString(details.reason),
			};
		}
		if (outcome === "travelling") {
			return { kind: "happened", outcome: "accepted", ...happenedFields(details, receipt) };
		}
		if (outcome === "accepted") {
			const fields = happenedFields(details, receipt);
			if (
				fields.reply !== null ||
				fields.observation !== null ||
				fields.resolution_message !== null
			) {
				return { kind: "happened", outcome, ...fields };
			}
			const gap = nonEmptyString(details.observation_gap);
			if (details.observation === null && gap !== null) {
				return { kind: "quiet", outcome, gap };
			}
			return { kind: "undescribable", outcome, keys: ownKeys(details) };
		}
		return { kind: "undescribable", outcome: "unobserved", keys: ownKeys(details) };
	}

	const status = nonEmptyString(details.status);
	const hostCode =
		(details.outcome === "rejected" ? localHostCode(details.host_code) : null) ??
		(status !== null && PREDISPATCH.has(status) && isHostCode(status) ? status : null);
	if (hostCode !== null) {
		return {
			kind: "rejected",
			admission: details.status === "move_in_flight" ? "in_flight" : "not_offered",
			outcome: "rejected",
			host_code: hostCode,
			player_message: null,
			reason: nonEmptyString(details.reason),
		};
	}

	return { kind: "undescribable", outcome: "unobserved", keys: ownKeys(details) };
}

/**
 * Renders one classified action result, preferring authored player messages, heard replies and
 * observation prose while retaining unconfirmed and unrenderable outcomes.
 */
export function renderActResultLine(result: ActPlayerResult): string {
	switch (result.kind) {
		case "rejected":
			if (result.player_message !== null) return result.player_message;
			if (result.admission === "unobserved") return UNCONFIRMED_OUTCOME_MESSAGE;
			if (
				(result.host_code !== undefined || result.admission === "not_offered" || result.admission === "in_flight") &&
				result.reason !== null
			) {
				return result.reason;
			}
			return "The world refused.";
		case "happened":
			if (result.reply !== null) {
				const who = result.reply.speaker_name ?? "Someone";
				return `${who} says: "${result.reply.text}"`;
			}
			// The observation says what the actor DID (the authored outcome
			// prose); the resolution message says how a stochastic act CAME OUT.
			// A client that printed only the first could not tell a success
			// from a failure (seen live, sk-jay0.1.8.63.40). Both are the
			// world's own words, printed as opaque prose, in that order.
			if (result.observation !== null) {
				return result.resolution_message === null ||
					result.observation.includes(result.resolution_message)
					? result.observation
					: `${result.observation} ${result.resolution_message}`;
			}
			if (result.resolution_message !== null) return result.resolution_message;
			if (result.awaiting_response) return "You spoke. No reply yet.";
			if (result.spoken_by_player !== null) return result.spoken_by_player;
			return "The world answered, but this client cannot render it.";
		case "quiet":
			return "Nothing you notice changes.";
		case "undescribable":
			return "The world answered, but this client cannot render it.";
	}
}
