import { resolveDocsResult } from "@spellkave/author-tools";
import type { DocsAudience, DocsVersionEvidence } from "@spellkave/tool-contracts";
import { DOCS_PARAMS } from "@spellkave/tool-contracts/schemas";
import { Value } from "typebox/value";

/** Public help port: validates a request and projects corpus details to text and status.
 * It needs no world connection, character, or author grant. The host fixes `audience`
 * from the role it serves; the default `author` view is the whole corpus.
 */
export function readPublicDocs(
	args: unknown,
	evidence?: Readonly<DocsVersionEvidence>,
	audience: DocsAudience = "author",
) {
	const details = resolveDocsResult(Value.Parse(DOCS_PARAMS, args), evidence, audience);
	return {
		content: [{ type: "text" as const, text: JSON.stringify(details) }],
		isError: "ok" in details && details.ok === false,
	};
}
