import { OperationError } from "@spellkave/tool-contracts/operation";
import { bindingMismatchAdvice, compareWorldVersion, plainVersion } from "@spellkave/world-client";
import type { SessionPhase } from "../session-errors.ts";

// Only these fields cross the startup channel. In particular, never forward
// exception text, process output, connection details or a binding. The two
// versions cross only as their `x.y.z` core, on both sides.
type Phase = SessionPhase | "startup";
/** Why this sk build cannot read the world, by the module and bindings versions. */
type MismatchReason = "client_outdated" | "world_outdated" | "binding_mismatch";
type Reason = "actor_not_controlled" | MismatchReason | "startup_failed";
type Failure = { phase: Phase; reason: Reason; worldVersion?: string; clientVersion?: string };

const MISMATCH: Record<ReturnType<typeof compareWorldVersion>, MismatchReason> = {
	world_newer: "client_outdated",
	world_older: "world_outdated",
	same_or_unknown: "binding_mismatch",
};
const isMismatch = (reason: unknown): boolean =>
	reason === "client_outdated" || reason === "world_outdated" || reason === "binding_mismatch";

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

function failure(phase: unknown, reason: unknown, worldVersion?: unknown, clientVersion?: unknown): Failure {
	if (isMismatch(reason)) {
		// The reason follows from the versions, whatever the sender claimed.
		const world = plainVersion(worldVersion), client = plainVersion(clientVersion);
		return { phase: startupPhase(phase), reason: MISMATCH[compareWorldVersion(world, client)],
			...(world ? { worldVersion: world } : {}), ...(client ? { clientVersion: client } : {}) };
	}
	return {
		phase: startupPhase(phase),
		reason: phase === "resolve_actor" && reason === "actor_not_controlled"
			? "actor_not_controlled" : "startup_failed",
	};
}

export function startupFailure(error: unknown): Failure {
	if (!(error instanceof Error)) return failure(undefined, undefined);
	// The world-client refusals for a world whose consumed tables, calls or
	// shapes this build cannot read (BindingDriftError and BindingShapeError).
	if (error.name === "BindingShapeError" || error.name === "BindingDriftError") {
		const drift = error as Error & { phase?: unknown; moduleVersion?: unknown; bindingsVersion?: unknown };
		return failure(drift.phase, "binding_mismatch", drift.moduleVersion, drift.bindingsVersion);
	}
	return failure("phase" in error && error.phase, "code" in error && error.code);
}

function describe({ phase, reason, worldVersion, clientVersion }: Failure): string {
	if (reason === "actor_not_controlled")
		return "The signed-in identity does not control this body or the body has no stored location. Check the profile and body ID with sk seat held.";
	if (isMismatch(reason))
		return `This sk build cannot read this world (world module ${worldVersion ?? "unknown"}, sk bindings ${clientVersion ?? "unknown"}). `
			+ bindingMismatchAdvice(worldVersion, clientVersion);
	return `Session daemon failed during ${phase} before accepting a request.`;
}

/** A local failure before the daemon accepted a PLAYER request. */
export class DaemonStartupError extends OperationError {
	readonly code: Reason;
	readonly phase: Phase;
	/** The world module version (`x.y.z`) of a version mismatch, when the daemon could read it. */
	readonly worldVersion?: string;
	/** The bindings version (`x.y.z`) of this sk build, for a version mismatch. */
	readonly clientVersion?: string;

	constructor(message?: unknown) {
		const fields = typeof message === "object" && message !== null ? message : {};
		const parsed = failure("phase" in fields && fields.phase, "reason" in fields && fields.reason,
			"worldVersion" in fields ? fields.worldVersion : undefined, "clientVersion" in fields ? fields.clientVersion : undefined);
		super(parsed.reason === "startup_failed" ? "connection" : "configuration", describe(parsed));
		this.code = parsed.reason;
		this.phase = parsed.phase;
		if (parsed.worldVersion) this.worldVersion = parsed.worldVersion;
		if (parsed.clientVersion) this.clientVersion = parsed.clientVersion;
	}
}
