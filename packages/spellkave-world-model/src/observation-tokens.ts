/** Frozen presentation vocabulary; checked against the installed Rust validator. */
export const OBSERVATION_PLACEHOLDER_TOKENS = Object.freeze([
	"{target_name}", "{actor_name}", "{place_name}",
] as const);

/** Returns a fresh token list for outcome-description interpolation. */
export function observationPlaceholderTokens(): string[] {
	return [...OBSERVATION_PLACEHOLDER_TOKENS];
}
