import type { ObjectStateRow } from "../../binding_rows";

/**
 * Render state values without their wire tags. RowRef and Outcome retain their
 * authored reference/token verbatim; resolving or translating them needs context.
 */
export function displayDslValue(value: ObjectStateRow["value"]): string {
	switch (value.tag) {
		case "Text":
		case "RowRef":
		case "Outcome":
			return value.value;
		case "Int":
		case "Bool":
			return String(value.value);
		default: {
			const unhandled: never = value;
			return unhandled;
		}
	}
}
