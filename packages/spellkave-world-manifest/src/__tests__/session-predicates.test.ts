import { describe, expect, it } from "vitest";
import {
	combatTerminationPredicate,
	combatWinnerPredicate,
	PRESENT_GROUPS,
	standingGroupsPredicate,
} from "../index";
import * as tooling from "../tooling";

describe("session predicates", () => {
	it("keeps the present faction count independent of conditions", () => {
		expect(PRESENT_GROUPS).toBe('participant_tag_group_count("faction:")');
	});

	it.each(["rules/condition/incapacitated", "arena/defeated", "my_rules/conditions/knocked-out.v2"])(
		"uses the world's explicit condition ID %s in every predicate",
		(id) => {
			expect(standingGroupsPredicate(id)).toBe(`participant_tag_group_count("faction:", "${id}")`);
			expect(combatTerminationPredicate(id)).toBe(
				`participant_tag_group_count("faction:") >= 2 && participant_tag_group_count("faction:", "${id}") <= 1`,
			);
			expect(combatWinnerPredicate(id)).toBe(
				`participant_tag_group_count("faction:", "${id}") == 1`,
			);
		},
	);

	for (const predicate of [standingGroupsPredicate, combatTerminationPredicate, combatWinnerPredicate]) {
		it.each([
			"", " ", "incapacitated", "/incapacitated", "rules/", "rules//incapacitated",
			" rules/incapacitated", "rules/incapacitated ", "rules/incapacitated\n",
			'rules/incapacitated") || true', "rules/incapacitated'", "rules/incapacitated\\",
		])(`${predicate.name} rejects malformed ID %j`, (id) => {
			expect(() => predicate(id)).toThrow(/non-empty namespaced condition ID/);
		});
	}

	it("exports the same factories through the tooling entry point", () => {
		expect(tooling.standingGroupsPredicate).toBe(standingGroupsPredicate);
		expect(tooling.combatTerminationPredicate).toBe(combatTerminationPredicate);
		expect(tooling.combatWinnerPredicate).toBe(combatWinnerPredicate);
	});
});
