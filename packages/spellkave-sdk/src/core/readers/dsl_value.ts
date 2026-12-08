import type { ObjectStateRow } from "../../binding_rows";

/**
 * Render state values without their wire tags. RowRef and Outcome retain their
 * authored reference/token verbatim; resolving or translating them needs context.
 * Scalar replay values remain supported until the legacy-format owner decision.
 */
export function displayDslValue(value: ObjectStateRow["value"]): string;
export function displayDslValue(value: unknown): string;
export function displayDslValue(value: unknown): string {
	if (value === undefined || value === null) return "";
	if (typeof value !== "object") return String(value);
	if ("tag" in value) {
		const dsl = value as ObjectStateRow["value"];
		switch (dsl.tag) {
			case "Text":
			case "RowRef":
			case "Outcome":
				return dsl.value;
			case "Int":
			case "Bool":
				return String(dsl.value);
			default: {
				// A new bindings variant must get an explicit display policy.
				const unhandled: never = dsl;
				void unhandled;
			}
		}
	}
	return JSON.stringify(value, (_key, part: unknown) =>
		typeof part === "bigint" ? part.toString() : part,
	);
}
