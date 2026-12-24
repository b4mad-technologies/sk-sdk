import { OperationError } from "@spellkave/tool-contracts/operation";
import type { SessionPhase } from "../session-errors.ts";

// Only these fields cross the startup channel. In particular, never forward
// exception text, process output, connection details or a binding. The two
// versions are checked against a version pattern on both sides.
type Phase = SessionPhase | "startup";
type Reason = "actor_not_controlled" | "client_outdated" | "startup_failed";
type Failure = { phase: Phase; reason: Reason; worldVersion?: string; clientVersion?: string };

const VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
const version = (value: unknown) => typeof value === "string" && VERSION.test(value) ? value : undefined;
const UPDATE = 'npm install --global --prefix "$HOME/.local" @spellkave/cli@latest';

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
	if (reason === "client_outdated") {
		const world = version(worldVersion), client = version(clientVersion);
		return { phase: startupPhase(phase), reason, ...(world ? { worldVersion: world } : {}), ...(client ? { clientVersion: client } : {}) };
	}
	return {
		phase: startupPhase(phase),
		reason: phase === "resolve_actor" && reason === "actor_not_controlled"
			? "actor_not_controlled" : "startup_failed",
	};
}

export function startupFailure(error: unknown): Failure {
	if (!(error instanceof Error)) return failure(undefined, undefined);
	// The world-client refusal for a world whose consumed shapes this build
	// cannot read (BindingShapeError, @spellkave/world-client).
	if (error.name === "BindingShapeError") {
		const shape = error as Error & { phase?: unknown; moduleVersion?: unknown; bindingsVersion?: unknown };
		return failure(shape.phase, "client_outdated", shape.moduleVersion, shape.bindingsVersion);
	}
	return failure("phase" in error && error.phase, "code" in error && error.code);
}

function describe({ phase, reason, worldVersion, clientVersion }: Failure): string {
	if (reason === "actor_not_controlled")
		return "The signed-in identity does not control this body or the body has no stored location. Check the profile and body ID with sk seat held.";
	if (reason === "client_outdated")
		return `This sk build cannot read this world (world module ${worldVersion ?? "unknown"}, sk bindings ${clientVersion ?? "unknown"}). `
			+ `Update sk: ${UPDATE}, or use a client built for the world's version.`;
	return `Session daemon failed during ${phase} before accepting a request.`;
}

/** A local failure before the daemon accepted a PLAYER request. */
export class DaemonStartupError extends OperationError {
	readonly code: Reason;
	readonly phase: Phase;
	/** The world module version, for `client_outdated` when the daemon could read it. */
	readonly worldVersion?: string;
	/** The bindings version of this sk build, for `client_outdated`. */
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
