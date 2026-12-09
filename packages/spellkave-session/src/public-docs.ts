import { resolveDocsResult } from "@spellkave/tool-authoring";
import type { DocsVersionEvidence } from "@spellkave/tool-contracts";
import { DOCS_PARAMS } from "@spellkave/tool-contracts/schemas";
import { Value } from "typebox/value";

/** Public help port: validates a request and projects corpus details to text and status.
 * It needs no world connection, character, or author grant.
 */
export function readPublicDocs(args: unknown, evidence?: Readonly<DocsVersionEvidence>) {
	const details = resolveDocsResult(Value.Parse(DOCS_PARAMS, args), evidence);
	return {
		content: [{ type: "text" as const, text: JSON.stringify(details) }],
		isError: "ok" in details && details.ok === false,
	};
}
