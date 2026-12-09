import { describe, expect, it } from "vitest";

import { TOOL_CONTRACTS } from "../metadata";
import { PLAYER_TOOL_CONTRACTS } from "../roster";

/**
 * OpenAI-backed hosts reject a tool whose `parameters` root is an anyOf/oneOf
 * union, and tool hosts forward our TypeBox schema verbatim — a union root took down
 * every prompt that carried the AUTHOR roster (sk-jay0.7.90). Unions below the
 * root are fine; only the root is constrained.
 */
describe("tool parameter roots", () => {
	const serialised = TOOL_CONTRACTS.map((contract) => ({
		name: contract.name,
		schema: JSON.parse(JSON.stringify(contract.parameters)) as Record<string, unknown>,
	}));

	it.each(PLAYER_TOOL_CONTRACTS)("rejects unknown keys on $name", ({ parameters }) => {
		expect(parameters).toHaveProperty("additionalProperties", false);
	});

	it("exposes every live contract as a plain object root", () => {
		const offenders = serialised.filter(
			({ schema }) =>
				schema.type !== "object" ||
				schema.anyOf !== undefined ||
				schema.oneOf !== undefined ||
				schema.allOf !== undefined,
		);
		expect(offenders.map(({ name }) => name)).toEqual([]);
	});
});
