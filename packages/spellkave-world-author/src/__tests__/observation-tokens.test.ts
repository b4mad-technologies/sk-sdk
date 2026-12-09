import { observation_placeholder_tokens_json } from "@spellkave/validate-wasm";
import { observationPlaceholderTokens } from "@spellkave/world-events/observation-tokens";
import { expect, it } from "vitest";

it("keeps the portable observation vocabulary equal to the installed Rust validator", () => {
	expect(observationPlaceholderTokens()).toEqual(JSON.parse(observation_placeholder_tokens_json()));
});
