import { readFileSync } from "node:fs";
import Ajv2020 from "ajv/dist/2020.js";
import { Check as checkRuntimeSchema } from "typebox/value";
import { describe, expect, it } from "vitest";

import { TOOL_CONTRACTS } from "../metadata";

const target_ref = "entity:9007199254740993";
const action_id = "core/speak";
const control_token = { world_instance_id: "world", generation: "1", actor_id: "2", body_entity_id: "3" };
const ajv = new Ajv2020({ strictSchema: false });

describe.each([
	["spellkave_communicate", { target_ref, action_id, dispatch_text: "Hello" }, [
		{ target_id: target_ref, speech_act_id: action_id, utterance: "Hello" },
		{ target_ref, action_id, dispatch_text: 9 },
		{ target_ref, action_id, utterance: "Hello" },
	]],
	["spellkave_manipulate", { target_ref, action_id, control_token }, [
		{ target_ref, action_id, control_token: { ...control_token, extra: true } },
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

// Detail tools retain a plain object root for model-host compatibility. The
// execution body, rather than a root union, enforces exactly one addressing mode.
describe.each(["spellkave_scene_detail", "spellkave_item_detail"])("%s addressing contract", (name) => {
	const contract = TOOL_CONTRACTS.find((tool) => tool.name === name)!;
	const schema = JSON.parse(readFileSync(new URL(`../../schemas/${name}.json`, import.meta.url), "utf8"));
	const checkJsonSchema = ajv.compile(schema);

	it("exports a closed plain object without root combinators", () => {
		for (const parameters of [contract.parameters, schema]) {
			expect(parameters.type).toBe("object");
			expect(parameters.additionalProperties).toBe(false);
			for (const keyword of ["anyOf", "oneOf", "allOf"]) expect(parameters).not.toHaveProperty(keyword);
			expect(parameters.description).toContain("runtime requires exactly one addressing mode");
		}
	});

	it("leaves missing and mixed addressing modes to the runtime refusal", () => {
		for (const input of [{}, { handle: "i:7" }, { rev: "r1" },
			{ target_ref, handle: "i:7", rev: "r1" }]) {
			expect(checkRuntimeSchema(contract.parameters, input)).toBe(true);
			expect(checkJsonSchema(input)).toBe(true);
		}
	});

	it("rejects unknown and retired keys even alongside valid addressing", () => {
		for (const input of [{ target_id: target_ref }, { target_ref, target_id: target_ref },
			{ handle: "i:7", rev: "r1", extra: true }]) {
			expect(checkRuntimeSchema(contract.parameters, input)).toBe(false);
			expect(checkJsonSchema(input)).toBe(false);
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
