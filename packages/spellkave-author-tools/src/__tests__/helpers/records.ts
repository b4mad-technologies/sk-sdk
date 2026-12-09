export function isRecord(value: unknown): value is Record<string, unknown> {
	return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function record(value: unknown): Record<string, unknown> {
	if (!isRecord(value)) throw new Error("expected a manifest record");
	return value;
}

export function recordRows(value: unknown): Record<string, unknown>[] {
	if (!Array.isArray(value) || !value.every(isRecord)) throw new Error("expected manifest rows");
	return value;
}
