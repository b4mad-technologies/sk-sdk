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
		const before = JSON.stringify(contract.parameters);
		const author = docsToolPresentation("author");
		expect(author).toEqual({
			label: contract.label,
			description: modelToolDescription(contract),
			parameters: contract.parameters,
		});
		expect(author.parameters).toBe(contract.parameters);
		docsToolPresentation("player");
		expect(JSON.stringify(contract.parameters)).toBe(before);
	});

	it("presents the player view without modding or authoring wording", () => {
		const { label, description } = docsToolPresentation("player");
		expect(`${label} ${description}`).not.toMatch(/modding|authoring|onramp|tool-reference|manifest|TOML/i);
		expect(description).toContain("player/workflows");
		expect(description).toContain("may itself need a world connection");
	});

	it("projects player field texts with examples from the player view and keeps every field", () => {
		const contract = getToolContract(DOCS_TOOL);
		const player = docsToolPresentation("player").parameters as {
			properties: Record<string, { description?: string }>;
		};
		const author = contract.parameters as unknown as typeof player;
		expect(Object.keys(player.properties)).toEqual(Object.keys(author.properties));
		const texts = Object.values(player.properties).map((field) => field.description ?? "").join(" ");
		expect(texts).not.toMatch(/Fact shape|patterns\/|reaction window|worked example/);
		expect(player.properties.section?.description).toContain("'Orient'");
		expect(player.properties.doc_paths?.description).toContain("['player/']");
		expect(player.properties.query?.description).toContain("'refusal'");
		// Same shape apart from the field texts.
		const strip = (schema: unknown) =>
			JSON.parse(JSON.stringify(schema), (key, value) => (key === "description" ? undefined : value));
		expect(strip(player)).toEqual(strip(author));
	});

	it("keeps the player text within the tool-text rules", () => {
		const { label, description } = docsToolPresentation("player");
		const { promptSnippet: _snippet, promptGuidelines: _guidelines, cli: _cli, ...contract } =
			getToolContract(DOCS_TOOL);
		const { parameters } = docsToolPresentation("player");
		const findings = toolTextFindings({ ...contract, label, description, parameters });
		expect(findings).toEqual([]);
	});
});
