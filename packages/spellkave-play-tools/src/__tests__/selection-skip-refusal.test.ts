import { describe, expect, it } from "vitest";
import { slimActResultForPlayer, slimMoveResultForPlayer } from "../resolution";

const detailFor = (reasons: string[]) => JSON.stringify({
	message: "private original detail about a target",
	selection_skips: reasons.map((reason, i) => ({ template_id: reason === "no_candidates" ? "" : `private/template-${i}`, reason })),
});
const defectMessage = "This action is misconfigured in the world; tell the DM or author.";

for (const mode of ["move", "manipulate"] as const) {
	function slim(result: { status: string; reason?: string; provenance: { failure_kind: string; failure_detail: string } }) {
		return mode === "move" ? slimMoveResultForPlayer(result) : slimActResultForPlayer(result);
	}
	describe(`${mode} selection skips`, () => {
		function render(detail: string) {
			const result = slim({ status: "rejected", reason: "server refusal", provenance: {
				failure_kind: "affordance_selection_failed", failure_detail: detail,
			} });
			expect(result.failure_kind).toBe("affordance_selection_failed");
			expect(result.failure_detail).toBe(detail);
			return result.player_message;
		}

		it.each([
			["capability_not_held", "You do not have the capability needed for this action."],
			["not_your_turn", "It is not your turn."],
			["predicate_false", "A requirement for this action is not met."],
			["no_candidates", "No action is available here."],
			["niche_unresolved", "This action is not available here."],
			["movement_descriptor_mismatch", "This action does not offer a way to move."],
		])("explains %s without exposing target facts", (reason, message) => {
			expect(render(detailFor([reason]))).toBe(message);
		});

		it.each([
			"missing_outcome_reference", "missing_outcome_template",
			"invalid_outcome_expression", "action_descriptor_missing",
			"unknown_field", "unknown_binding", "predicate_error",
		])("uses neutral authoring prose for %s", (reason) => {
			expect(render(detailFor([reason]))).toBe(defectMessage);
		});

		it("deduplicates prose across mixed templates and reason groups", () => {
			expect(render(detailFor(["capability_not_held", "predicate_false", "predicate_false",
				"unknown_field", "unknown_binding", "not_your_turn"]))
			).toBe(`You do not have the capability needed for this action. A requirement for this action is not met. ${defectMessage} It is not your turn.`);
		});

		it.each([
			["predicate_false", "A requirement for this action is not met."],
			["capability_not_held", "You do not have the capability needed for this action."],
			["not_your_turn", "It is not your turn."],
		])("does not blame configuration when %s is mixed with an inapplicable niche", (reason, message) => {
			expect(render(detailFor(["niche_unresolved", reason])))
				.toBe(`This action is not available here. ${message}`);
		});

		it.each([
			"missing_outcome_reference", "missing_outcome_template", "invalid_outcome_expression",
			"unknown_field", "unknown_binding", "predicate_error",
		])("still names a real %s defect alongside an ordinary refusal", (reason) => {
			expect(render(detailFor(["predicate_false", reason])))
				.toBe(`A requirement for this action is not met. ${defectMessage}`);
		});

		it.each([
			["predicate_false", "A requirement for this action is not met."],
			["capability_not_held", "You do not have the capability needed for this action."],
			["not_your_turn", "It is not your turn."],
		])("uses the matching candidate's %s instead of blaming a different verb's missing action descriptor", (reason, message) => {
			for (const reasons of [["action_descriptor_missing", reason], [reason, "action_descriptor_missing"]]) {
				expect(render(detailFor(reasons))).toBe(message);
			}
		});

		it("retains the legacy turn fields without changing the failure kind", () => {
			const detail = JSON.stringify({ ...JSON.parse(detailFor(["not_your_turn"])),
				reason: "not_your_turn", current_actor: 42, session_id: 7 });
			expect(render(detail)).toBe("It is not your turn.");
		});

		it.each([
			'{"selection_skips":[', "plain detail", "null", "[]", '"text"',
			'{"message":"detail"}', '{"selection_skips":{}}',
			'{"selection_skips":[null]}', '{"selection_skips":[{"reason":"predicate_false"}]}',
			detailFor(["future_reason"]), detailFor(["predicate_false", "future_reason"]),
			detailFor(["toString"]),
		])("keeps generic prose for unsupported detail %s", (detail) => {
			expect(render(detail)).toBe("Nothing here lets you do that.");
		});

		it("interprets an empty list only for manipulation", () => {
			expect(render(detailFor([]))).toBe(mode === "manipulate"
				? "Nothing here offers that action." : "Nothing here lets you do that.");
		});

		it("does not present selection diagnostics as a confirmed refusal on unobserved results", () => {
			const result = slim({ status: "unobserved_timeout", provenance: {
				failure_kind: "affordance_selection_failed", failure_detail: detailFor(["predicate_false"]),
			} });
			expect(result.player_message ?? "").not.toContain("requirement");
		});
	});
}
