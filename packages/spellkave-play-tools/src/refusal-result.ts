import { parseReducerRefusal } from "@spellkave/world-client";

/** A tool rejection for a returned reducer refusal; transport errors stay unclassified. */
export function refusalResult(error: unknown) {
	const refusal = parseReducerRefusal(error);
	if (refusal === undefined) return undefined;
	return {
		status: "rejected" as const,
		refusal_code: refusal.code,
		reason: refusal.message,
		retryable: refusal.retryable,
	};
}
