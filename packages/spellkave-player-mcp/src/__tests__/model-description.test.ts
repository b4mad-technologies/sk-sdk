// MCP clients have no field for example calls either: the tool description a
// client hands its model is the contract's model text, prose plus examples.
// keep-file(K5): MCP tool descriptions are the tool-contracts model text
import { getToolContract, modelToolDescription, PLAYER_TOOL_CONTRACTS } from "@spellkave/tool-contracts";
import { describe, expect, it } from "vitest";
import { mcpToolDescriptors, playerMcpToolDescriptors } from "../tools.ts";

describe("MCP tool descriptions", () => {
	it("carry a tool's example calls after its prose", () => {
		const explain = getToolContract("spellkave_explain");
		const [descriptor] = mcpToolDescriptors([explain]);
		expect(descriptor!.description).toBe(modelToolDescription(explain));
		expect(descriptor!.description).toContain("\n\nExamples:\n- ");
	});

	it("use the model text for every PLAYER tool", () => {
		expect(playerMcpToolDescriptors.map(({ description }) => description))
			.toEqual(PLAYER_TOOL_CONTRACTS.map(modelToolDescription));
	});
});
