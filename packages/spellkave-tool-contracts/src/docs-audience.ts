import type { DocsAudience } from "@spellkave/world-model/docs-metadata";
import type { TSchema } from "typebox";
import { DOCS_MODES_TEXT, DOCS_UNKNOWN_TEXT } from "./authoring-schemas";
import { DOCS_TOOL } from "./authoring-tool-names";
import { getToolContract, type ToolContract } from "./metadata";
import { modelToolDescription } from "./tool-examples";

export { DOCS_AUDIENCES, type DocsAudience } from "@spellkave/world-model/docs-metadata";

/**
 * The docs view for a caller's tool roster. `spellkave_docs` belongs to the AUTHOR
 * roster only, so a roster holding it is an author's; every other roster (PLAYER, DM)
 * reads the player view. A host passes the roster it already knows for the session.
 */
export function docsAudienceForTools(toolNames: readonly string[]): DocsAudience {
	return toolNames.includes(DOCS_TOOL) ? "author" : "player";
}

/** What a host shows a model as the docs tool's label, description and parameters. */
export interface DocsToolPresentation {
	label: string;
	/** Model-visible description, examples included. */
	description: string;
	/** Parameter schema whose field descriptions use examples that work in this view. */
	parameters: TSchema;
}

// Player field texts are the AUTHOR texts with examples that succeed in the player
// view: [author text, player text] per field. A contract edit that drops one fails here.
const PLAYER_FIELD_EXAMPLES: Readonly<Record<string, readonly [string, string]>> = {
	query: ["'reaction window'", "'refusal'"],
	// Player pages carry no worked example.
	section: ["'Fact shape', 'Parent > Heading' for a repeated name, or 'Worked example'", "'Orient', or 'Parent > Heading' for a repeated name"],
	full: [" with its worked example,", ""],
	doc_paths: ["['patterns/']", "['player/']"],
};

/** The AUTHOR schema as plain JSON with the player field texts; the contract stays untouched. */
function playerParameters(): TSchema {
	const schema = JSON.parse(JSON.stringify(getToolContract(DOCS_TOOL).parameters)) as {
		properties: Record<string, { description?: string }>;
	};
	for (const [field, [author, player]] of Object.entries(PLAYER_FIELD_EXAMPLES)) {
		const property = schema.properties[field];
		if (!property?.description?.includes(author))
			throw new Error(`spellkave_docs field '${field}' no longer says ${author}`);
		property.description = property.description.replace(author, player);
	}
	return schema as unknown as TSchema;
}

// The player view holds no AUTHOR reference, so its text names no authoring page.
// It also stays true for the whole corpus, which a host serves when it cannot
// tell the caller's role at call time.
const PLAYER_DOCS_TEXT = {
	label: "Spellkave Help",
	description:
		"Read the packaged Spellkave help; reading needs no character or grant and changes nothing in the world, though the server offering this tool may itself need a world connection. " +
		`${DOCS_MODES_TEXT} ${DOCS_UNKNOWN_TEXT} ` +
		"To act in the world use the offered gameplay tools; doc 'player/workflows' explains the observe, attempt and recover loop.",
};
let playerPresentation: DocsToolPresentation | undefined;

/**
 * Label, description and parameter schema of `spellkave_docs` for an audience. The author view is the
 * AUTHOR contract's own text; the player view has its own text and adds no tool to any
 * role roster.
 */
export function docsToolPresentation(audience: DocsAudience): DocsToolPresentation {
	if (audience === "player") {
		playerPresentation ??= { ...PLAYER_DOCS_TEXT, parameters: playerParameters() };
		return playerPresentation;
	}
	const contract: ToolContract = getToolContract(DOCS_TOOL);
	return {
		label: contract.label,
		description: modelToolDescription(contract),
		parameters: contract.parameters,
	};
}
