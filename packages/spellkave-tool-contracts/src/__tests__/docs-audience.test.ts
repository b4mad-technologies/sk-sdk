import { describe, expect, it } from "vitest";
import { DOCS_TOOL } from "../authoring-tool-names";
import { TOOL_ROLES } from "../contract-data";
import { docsAudienceForTools, docsToolPresentation } from "../docs-audience";
import { getToolContract, toolContractsForRole } from "../metadata";
import { modelToolDescription } from "../tool-examples";
import { toolTextFindings } from "../tool-text-rules";

describe("docs audience", () => {
	it("gives the author view only to a roster that holds the docs tool", () => {
		const audiences = Object.fromEntries(
			TOOL_ROLES.map((role) => [role, docsAudienceForTools(toolContractsForRole(role).map((tool) => tool.name))]),
		);
		expect(audiences).toEqual({ PLAYER: "player", DM: "player", AUTHOR: "author" });
		expect(docsAudienceForTools([])).toBe("player");
	});

	it("presents the author view with the AUTHOR contract's own text", () => {
		const contract = getToolContract(DOCS_TOOL);
		expect(docsToolPresentation("author")).toEqual({
			label: contract.label,
			description: modelToolDescription(contract),
		});
	});

	it("presents the player view without modding or authoring wording", () => {
		const { label, description } = docsToolPresentation("player");
		expect(`${label} ${description}`).not.toMatch(/modding|authoring|onramp|tool-reference|manifest|TOML/i);
		expect(description).toContain("player/workflows");
	});

	it("keeps the player text within the tool-text rules", () => {
		const { label, description } = docsToolPresentation("player");
		const { promptSnippet: _snippet, promptGuidelines: _guidelines, cli: _cli, ...contract } =
			getToolContract(DOCS_TOOL);
		const findings = toolTextFindings({ ...contract, label, description }).filter(
			(finding) => !finding.location.startsWith("parameters"),
		);
		expect(findings).toEqual([]);
	});
});
