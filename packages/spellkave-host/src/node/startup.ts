import { OperationError } from "@spellkave/tool-contracts/operation";
import type { SessionPhase } from "../session-errors.ts";

// Only these two fields cross the startup channel. In particular, never
// forward exception text, process output, connection details or a binding.
type Phase = SessionPhase | "startup";
type Failure = { phase: Phase; reason: "actor_not_controlled" | "startup_failed" };

function startupPhase(value: unknown): Phase {
	switch (value) {
		case "ready":
		case "setup":
		case "resolve_actor":
		case "factual_context":
			return value;
		default:
			return "startup";
	}
}

function failure(phase: unknown, reason: unknown): Failure {
	return {
		phase: startupPhase(phase),
		reason: phase === "resolve_actor" && reason === "actor_not_controlled"
			? "actor_not_controlled" : "startup_failed",
	};
}

export function startupFailure(error: unknown): Failure {
	if (!(error instanceof Error)) return failure(undefined, undefined);
	return failure("phase" in error && error.phase, "code" in error && error.code);
}

/** A local failure before the daemon accepted a PLAYER request. */
export class DaemonStartupError extends OperationError {
	readonly code: Failure["reason"];
	readonly phase: Phase;

	constructor(message?: unknown) {
		const fields = typeof message === "object" && message !== null ? message : {};
		const { phase, reason } = failure("phase" in fields && fields.phase, "reason" in fields && fields.reason);
		const missing = reason === "actor_not_controlled";
		super(missing ? "configuration" : "connection", missing
			? "The signed-in identity does not control this body or the body has no stored location. Check the profile and body ID with sk seat held."
			: `Session daemon failed during ${phase} before accepting a request.`);
		this.code = reason;
		this.phase = phase;
	}
}
