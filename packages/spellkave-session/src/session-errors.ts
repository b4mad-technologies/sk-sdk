/**
 * Lifecycle phase reported by actor-session progress callbacks and tagged startup errors.
 */
export type SessionPhase = "ready" | "setup" | "resolve_actor" | "factual_context";

/**
 * Thrown when a bounded `openSession` phase does not complete in time. The
 * message stays the same shape prior callers already match on
 * (`"<label> timed out after <ms>ms"`); `phase`/`timeoutMs` are additive.
 */
export class OpenSessionTimeoutError extends Error {
	readonly phase: SessionPhase;
	readonly timeoutMs: number;
	constructor(phase: SessionPhase, timeoutMs: number, message: string) {
		super(message);
		this.name = "OpenSessionTimeoutError";
		this.phase = phase;
		this.timeoutMs = timeoutMs;
	}
}

/** Tags any thrown `Error` with the `openSession` phase it failed in, without
 * altering its message — callers that already assert on error text (e.g. the
 * unchanged "not found in live actor_spatial_location" message) keep passing. */
export function withPhase(err: unknown, phase: SessionPhase): unknown {
	if (err instanceof Error) (err as Error & { phase?: SessionPhase }).phase = phase;
	return err;
}

/**
 * Refuses work whose owning session, world channel or generation is no longer usable.
 */
export class SessionClosedError extends Error {
	constructor(message = "Session is closed") {
		super(message);
		this.name = "SessionClosedError";
	}
}


/** `timeoutMs === undefined` runs `work` with no bound at all (no timer is
 * even created) — the compat default for `readyTimeoutMs`/
 * `factualContextTimeoutMs` (#3477 RUM-lane review). */
export async function awaitWithTimeout<T>(
	work: Promise<T>,
	timeoutMs: number | undefined,
	message: string,
	phase: SessionPhase,
): Promise<T> {
	if (timeoutMs === undefined) {
		try {
			return await work;
		} catch (err) {
			throw withPhase(err, phase);
		}
	}
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		return await Promise.race([
			work,
			new Promise<T>((_, reject) => {
				timer = setTimeout(
					() => reject(new OpenSessionTimeoutError(phase, timeoutMs, message)),
					timeoutMs,
				);
			}),
		]);
	} catch (err) {
		throw withPhase(err, phase);
	} finally {
		if (timer !== undefined) clearTimeout(timer);
	}
}
