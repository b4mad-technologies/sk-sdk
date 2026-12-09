/** Structured port errors; decoding the server envelope belongs to the live host. */
export function reducerRefusal(error: unknown): { code: string; retryable: boolean } | undefined {
	const seen = new Set<object>();
	for (let current = error; typeof current === "object" && current !== null && !seen.has(current);) {
		seen.add(current);
		const refusal = current as { code?: unknown; retryable?: unknown; cause?: unknown };
		if (typeof refusal.code === "string" && typeof refusal.retryable === "boolean")
			return { code: refusal.code, retryable: refusal.retryable };
		current = refusal.cause;
	}
	return undefined;
}
