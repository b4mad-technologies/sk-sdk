import { docsToolResult } from "@spellkave/author-tools";
import type { DocsAudience, DocsVersionEvidence } from "@spellkave/tool-contracts";
import { DOCS_PARAMS } from "@spellkave/tool-contracts/schemas";
import { Value } from "typebox/value";

/** Public help port: validates a request and answers with the docs text, its structure and status.
 * It needs no world connection, character, or author grant. The host fixes `audience`
 * from the role it serves; the default `author` view is the whole corpus.
 */
export function readPublicDocs(
	args: unknown,
	evidence?: Readonly<DocsVersionEvidence>,
	audience: DocsAudience = "author",
) {
	const { content, details } = docsToolResult(Value.Parse(DOCS_PARAMS, args), evidence, audience);
	// MCP clients read the text; the structure rides along as structured content.
	return {
		content,
		structuredContent: details as unknown as Record<string, unknown>,
		isError: "ok" in details && details.ok === false,
	};
}
