import { classifyActResult, isHostCode } from "@spellkave/world-model";
import { OperationError, type OperationFinding } from "../operation.ts";
import type { RosterOperationCode, RosterOperationOutcome } from "./operation.ts";

function record(value: unknown): Record<string, unknown> | undefined {
	return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}
function text(value: unknown): string | undefined {
	return typeof value === "string" && value.trim() !== "" ? value : undefined;
}

/** Minimal complete text/image envelope accepted at daemon delivery boundaries. */
export interface RosterToolResult {
	content: Array<{ type: "text"; text: string } | { type: "image"; data: string; mimeType: string }>;
	details?: unknown;
}

/** Validate an untrusted daemon result without cloning content, details or metadata. */
export function isRosterToolResult(value: unknown): value is RosterToolResult {
	const envelope = record(value);
	if (!envelope || !Array.isArray(envelope.content)) return false;
	return envelope.content.every(value => {
		const block = record(value);
		return block?.type === "text" ? typeof block.text === "string" :
			block?.type === "image" && typeof block.data === "string" && typeof block.mimeType === "string";
	});
}

/**
 * Project a complete roster result without cloning or mutating it. Explicit rejected action
 * receipts override an outer details.ok:true flag. An accepted action with
 * an unsuccessful resolution remains a value; prose is never a discriminator.
 * Unknown local host codes use unrecognized_host_code; arbitrary details.code
 * values remain in the original result and do not widen the rejection vocabulary.
 */
export function projectRosterResult<V>(
	result: V, options: { readonly findings?: readonly OperationFinding[] } = {},
): RosterOperationOutcome<V> {
	const action = classifyActResult(result);
	if (action.kind === "rejected") {
		return {
			kind: "rejected", code: action.host_code ?? action.outcome, result,
			message: action.player_message ?? action.reason ?? (action.outcome === "unobserved" ? "The outcome could not be confirmed." : "The world refused."),
			...(action.failure_kind === undefined ? {} : { failure_kind: action.failure_kind }),
			...(action.refusal_code === undefined ? {} : { refusal_code: action.refusal_code }),
		};
	}
	const envelope = record(result);
	const details = record(envelope && "details" in envelope ? envelope.details : result);
	if (details?.ok === false && details.code === "usage") {
		throw new OperationError("configuration", text(details.message) ?? text(details.reason) ?? "Invalid tool arguments.", { cause: result });
	}
	// Flat refusal results include typed pre-dispatch refusals as well as
	// AUTHOR's explicit ok:false convention. Failure provenance alone is not refusal.
	if (details && (details.ok === false || details.status === "rejected" || details.status === "unobserved" || details.outcome === "rejected" || details.outcome === "unobserved" || isHostCode(details.status))) {
		const unobserved = details.status === "unobserved" || details.outcome === "unobserved";
		const local = unobserved ? undefined : text(details.host_code) ?? (isHostCode(details.status) ? details.status : undefined);
		let code: RosterOperationCode = unobserved ? "unobserved" : "rejected";
		if (local !== undefined) code = isHostCode(local) ? local : "unrecognized_host_code";
		const failureKind = local === undefined && !unobserved ? text(details.failure_kind) : undefined;
		const refusalCode = local === undefined && !unobserved ? text(details.refusal_code) : undefined;
		return {
			kind: "rejected", code, result,
			message: text(details.player_message) ?? text(details.reason) ?? text(details.message) ?? text(details.error) ?? (unobserved ? "The outcome could not be confirmed." : "The world refused."),
			...(failureKind === undefined ? {} : { failure_kind: failureKind }),
			...(refusalCode === undefined ? {} : { refusal_code: refusalCode }),
		};
	}
	return { kind: "ok", value: result, ...(options.findings === undefined ? {} : { findings: options.findings }) };
}

/**
 * Project a daemon reply using the same roster classification as an in-process
 * invocation. Error frames are usage/transport failures, never world rejections.
 * Socket errors and arbitrary thrown failures remain the caller's thrown errors.
 */
export function projectRosterResponse<V>(response:
	| { readonly ok: true; readonly result: V }
	| { readonly ok: false; readonly error: { readonly message: string; readonly code?: string } },
): RosterOperationOutcome<V> {
	if (response.ok) return projectRosterResult(response.result);
	const usage = response.error.code === "bad_request" || response.error.code === "unknown_tool";
	throw new OperationError(usage ? "configuration" : "connection", response.error.message);
}

/**
 * Project the named structured publisher-baseline refusal. A message prefix is
 * never evidence of rejection; all other thrown failures remain unclassified.
 * The delivery supplies a complete result for this pre-result refusal.
 */
export function projectRosterFailure<V>(error: unknown, result: (refusal: {
	readonly code: "baseline_unavailable"; readonly message: string;
}) => V): RosterOperationOutcome<V> | undefined {
	if (!(error instanceof Error) || !("code" in error) || error.code !== "baseline_unavailable") return undefined;
	return { kind: "rejected", code: "rejected", message: error.message,
		result: result({ code: "baseline_unavailable", message: error.message }) };
}
