export const PRESENT_GROUPS = 'participant_tag_group_count("faction:")';

/**
 * Count faction groups with participants lacking the supplied incapacitating condition.
 * The condition must exist in the world's content bundles; this checks ID syntax only.
 * @param incapacitatedConditionId A namespaced condition ID, such as `rules/condition/incapacitated` or `rules/defeated`, with slash-separated letters, digits, underscores, dots or hyphens.
 * @throws If the ID is empty or is not namespaced.
 */
export function standingGroupsPredicate(incapacitatedConditionId: string): string {
	if (
		typeof incapacitatedConditionId !== "string" ||
		incapacitatedConditionId.trim() !== incapacitatedConditionId ||
		!/^[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)+$/.test(incapacitatedConditionId)
	) {
		throw new Error("incapacitatedConditionId must be a non-empty namespaced condition ID");
	}
	return `participant_tag_group_count("faction:", "${incapacitatedConditionId}")`;
}

/**
 * End combat when at least two factions are present and at most one remains standing.
 * @param incapacitatedConditionId A condition ID from the world's bundles; see {@link standingGroupsPredicate} for ID syntax.
 * @throws If the ID is empty or is not namespaced.
 */
export function combatTerminationPredicate(incapacitatedConditionId: string): string {
	return `${PRESENT_GROUPS} >= 2 && ${standingGroupsPredicate(incapacitatedConditionId)} <= 1`;
}

/**
 * Detect a combat winner when exactly one faction remains standing.
 * @param incapacitatedConditionId A condition ID from the world's bundles; see {@link standingGroupsPredicate} for ID syntax.
 * @throws If the ID is empty or is not namespaced.
 */
export function combatWinnerPredicate(incapacitatedConditionId: string): string {
	return `${standingGroupsPredicate(incapacitatedConditionId)} == 1`;
}
