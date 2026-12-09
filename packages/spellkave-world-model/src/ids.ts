/** Canonical unsigned decimal ID syntax shared with the Luau brain schema.
 * This lexical bound does not enforce the u64 maximum value. */
export const DECIMAL_ID_PATTERN = "^(0|[1-9][0-9]{0,19})$";

const decimalId = new RegExp(DECIMAL_ID_PATTERN);

/** Whether a value uses canonical decimal ID syntax (not a u64 range check). */
export function isDecimalId(value: unknown): value is string {
	return typeof value === "string" && decimalId.test(value);
}
