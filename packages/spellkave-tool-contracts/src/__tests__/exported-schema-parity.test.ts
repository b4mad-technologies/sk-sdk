import { DECIMAL_ID_PATTERN, isDecimalId } from "@spellkave/world-model";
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

describe.each([
	["spellkave_move", (id: string) => ({ edge_id: id })],
	["spellkave_communicate", (id: string) => ({ target_ref, action_id, occurrence_id: id })],
	["spellkave_manipulate", (id: string) => ({ target_ref, action_id, occurrence_id: id })],
	["spellkave_manipulate", (id: string) => ({ target_ref, action_id, control_token: { ...control_token, actor_id: id } })],
	["spellkave_session_close", (id: string) => ({ session_id: id, outcome: "completed" })],
	["spellkave_session_move", (id: string) => ({ session_id: id, move_template_id: "core/move" })],
] as const)("%s decimal addressing", (name, input) => {
	const contract = TOOL_CONTRACTS.find((tool) => tool.name === name)!;
	const schema = JSON.parse(readFileSync(new URL(`../../schemas/${name}.json`, import.meta.url), "utf8"));
	const checkJsonSchema = ajv.compile(schema);

	it.each([
		["0", true], ["9007199254740993", true], ["18446744073709551615", true],
		// The shared lexical pattern is not a u64 maximum-value check.
		["18446744073709551616", true], ["99999999999999999999", true],
		["00", false], ["01", false], ["100000000000000000000", false],
		["-1", false], ["1.0", false], [" 1", false], ["", false],
	] as const)("agrees at boundary %s (accepted=%s)", (id, accepted) => {
		expect(checkRuntimeSchema(contract.parameters, input(id))).toBe(accepted);
		expect(checkJsonSchema(input(id))).toBe(accepted);
	});
});

it("exports the closed local host_code vocabulary on act results", () => {
	const schema = JSON.parse(readFileSync(new URL("../../../spellkave-world-model/schemas/act-player-result.json", import.meta.url), "utf8"));
	const check = ajv.compile(schema);
	const rejected = { kind: "rejected", admission: "rejected", outcome: "rejected", player_message: null, reason: null };
	for (const host_code of ["malformed_args", "not_configured", "unknown_handle", "unrecognized_host_code"]) {
		expect(check({ ...rejected, host_code })).toBe(true);
	}
	for (const host_code of ["kind-act-invalid-args", "unregistered_code", ""]) {
		expect(check({ ...rejected, host_code })).toBe(false);
	}
});


it("keeps numeric parameter and JSDoc-generated event patterns equal to the shared constant", () => {
	let patterns = 0;
	function visit(value: unknown): void {
		if (value === null || typeof value !== "object") return;
		const node = value as Record<string, unknown>;
		if (typeof node.pattern === "string" && node.pattern.includes("[0-9]")) {
			expect(node.pattern).toBe(DECIMAL_ID_PATTERN);
			patterns++;
		}
		for (const child of Object.values(node)) visit(child);
	}
	for (const contract of TOOL_CONTRACTS) visit(contract.parameters);
	visit(JSON.parse(readFileSync(new URL("../../../spellkave-world-model/schemas/world-event.json", import.meta.url), "utf8")));
	expect(patterns).toBeGreaterThan(0);
	for (const [value, valid] of [["0", true], ["18446744073709551616", true], ["01", false], ["100000000000000000000", false], [1, false]] as const) {
		expect(isDecimalId(value)).toBe(valid);
	}
});

it("keeps implementation package names and retired prompt spellings out of model-facing descriptions", () => {
	function visit(value: unknown): void {
		if (value === null || typeof value !== "object") return;
		for (const [key, child] of Object.entries(value)) {
			if (key === "description" && typeof child === "string") {
				expect(child).not.toMatch(/@spellkave\/|responseActionIds?/);
			}
			visit(child);
		}
	}
	for (const contract of TOOL_CONTRACTS) visit(contract);
});
