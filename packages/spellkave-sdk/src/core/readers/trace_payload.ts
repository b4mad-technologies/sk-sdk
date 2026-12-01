const DECIMAL_U64 = /^[0-9]{1,20}$/;
const MAX_U64 = "18446744073709551615";

// These top-level fields carry kernel-assigned identifiers. Leave other
// authored payload fields in their original JSON types.
const traceIdFields = ["addressee", "mover", "occurrence_id"] as const;

export function isTraceU64(value: unknown): value is string {
	return typeof value === "string" && DECIMAL_U64.test(value) &&
		(value.length < MAX_U64.length || value <= MAX_U64);
}

export function parseTracePayload(raw: string): unknown {
	try {
		const exactIds = new WeakMap<object, Map<string, string>>();
		const payload: unknown = JSON.parse(raw, function (
			this: object,
			key: string,
			value: unknown,
			context?: { source?: string },
		) {
			if (typeof value !== "number" || !traceIdFields.some((field) => field === key)) return value;
			// A Rust u64 can arrive as a JSON number. Read the token before
			// using JavaScript's rounded number. Older engines can still read
			// the safe-integer subset.
			const id = context?.source ?? (Number.isSafeInteger(value) ? String(value) : undefined);
			if (!isTraceU64(id)) return value;
			let fields = exactIds.get(this);
			if (fields === undefined) {
				fields = new Map();
				exactIds.set(this, fields);
			}
			fields.set(key, id);
			return value;
		});
		if (payload !== null && typeof payload === "object" && !Array.isArray(payload)) {
			for (const [key, id] of exactIds.get(payload) ?? []) {
				(payload as Record<string, unknown>)[key] = id;
			}
		}
		return payload;
	} catch {
		return null;
	}
}
