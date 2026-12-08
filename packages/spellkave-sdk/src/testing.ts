import { SenderError } from "spacetimedb";

/** Build the real server refusal envelope for offline reducer tests. */
export function refusalError(
	code: string,
	options: { message?: string; retryable?: boolean; details?: unknown } = {},
): SenderError {
	return new SenderError(JSON.stringify({
		code,
		message: options.message ?? code,
		retryable: options.retryable ?? false,
		details: options.details ?? null,
	}));
}
