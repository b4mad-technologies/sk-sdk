import type { DocsAudience } from "@spellkave/world-model/docs-metadata";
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

/** What a host shows a model as the docs tool's label and description. */
export interface DocsToolPresentation {
	label: string;
	/** Model-visible description, examples included. */
	description: string;
}

// The player view holds no AUTHOR reference, so its text names no authoring page.
// It also stays true for the whole corpus, which a host serves when it cannot
// tell the caller's role at call time.
const PLAYER_DOCS_PRESENTATION: DocsToolPresentation = {
	label: "Spellkave Help",
	description:
		"Read the packaged Spellkave help; no world or character is needed, and reading changes nothing in the world. " +
		"Without `query` or `doc` it returns the index (shape 'index'; each entry has rel, title, kind, summary and has_example); " +
		"`query` returns ranked hits (shape 'hits') with a summary and an excerpt of about 600 characters; " +
		"`doc` returns that document (shape 'doc'). " +
		"A document over 8,000 characters comes back as an outline unless `section` or `full` is set. " +
		"An unknown `doc` or an unknown or ambiguous `section` answers ok false with the index or the doc's headings. " +
		"To act in the world use the offered gameplay tools; doc 'player/workflows' explains the observe, attempt and recover loop.",
};

/**
 * Label and description of `spellkave_docs` for an audience. The author view is the
 * AUTHOR contract's own text; the player view has its own text and adds no tool to any
 * role roster.
 */
export function docsToolPresentation(audience: DocsAudience): DocsToolPresentation {
	if (audience === "player") return PLAYER_DOCS_PRESENTATION;
	const contract: ToolContract = getToolContract(DOCS_TOOL);
	return { label: contract.label, description: modelToolDescription(contract) };
}
