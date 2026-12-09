import { readFileSync } from "node:fs";
import Ajv2020 from "ajv/dist/2020.js";
import { Check as checkRuntimeSchema } from "typebox/value";
import { describe, expect, it } from "vitest";

import { TOOL_CONTRACTS } from "../metadata";

const target_ref = "entity:9007199254740993";
const action_id = "core/speak";
const ajv = new Ajv2020({ strictSchema: false });

describe.each([
	["spellkave_communicate", { target_ref, action_id, dispatch_text: "Hello" }, [
		{ target_id: target_ref, speech_act_id: action_id, utterance: "Hello" },
		{ target_ref, action_id, dispatch_text: 9 },
	]],
	["spellkave_manipulate", { target_ref, action_id }, [
		{ target_id: target_ref, action_id },
		{ target_ref, action_id: null },
	]],
	["spellkave_scene_detail", { target_ref }, [{ target_ref: 9 }]],
	["spellkave_item_detail", { target_ref }, [{ target_ref: 9 }]],
	["spellkave_release_claim", { target_ref }, [{ target_id: target_ref }, { target_ref: "" }]],
] as const)("%s exported parameters", (name, valid, invalid) => {
	const contract = TOOL_CONTRACTS.find((tool) => tool.name === name)!;
	const schema = JSON.parse(readFileSync(new URL(`../../schemas/${name}.json`, import.meta.url), "utf8"));
	const checkJsonSchema = ajv.compile(schema);

	it("agrees with the runtime validator on canonical and invalid inputs", () => {
		for (const [input, accepted] of [[valid, true], ...invalid.map((value) => [value, false] as const)] as const) {
			expect(checkRuntimeSchema(contract.parameters, input)).toBe(accepted);
			expect(checkJsonSchema(input)).toBe(accepted);
		}
	});
});

it("pins the scene handle length mismatch until TypeBox counts code points, then remove the documented caveat", () => {
	const name = "spellkave_scene_detail";
	const contract = TOOL_CONTRACTS.find((tool) => tool.name === name)!;
	const schema = JSON.parse(readFileSync(new URL(`../../schemas/${name}.json`, import.meta.url), "utf8"));
	const input = { handle: "e\u0301", rev: "r" }; // One grapheme cluster, two code points.

	expect(ajv.compile(schema)(input)).toBe(true);
	// When a TypeBox upgrade accepts this handle, the mismatch is gone. Remove the README caveat.
	expect(checkRuntimeSchema(contract.parameters, input)).toBe(false);
});
