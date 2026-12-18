/** Host-selected syntax for follow-up hints; never a tool parameter. */
export type CallStyle = "tool-call" | "cli";

export function docsCallSyntax(style: CallStyle = "tool-call") {
	return style === "cli" ? {
		open: "sk docs <id>",
		query: "--query <text>",
		full: "--full",
		meta: "--meta",
		section: "--section",
		reference: "--doc-paths reference",
		paths: "--doc-paths",
		group: (selector: string) => `sk docs --doc-paths "${selector}"`,
		index: "Run sk docs to list docs, or sk docs --query <text> to search.",
		/** Plugin pages are not in this corpus; the CLI opens them through their area. */
		pluginPage: "A plugin's pages open with sk area <plugin> --page <id>; plain sk lists the plugin areas.",
	} : {
		open: 'doc "<id>"',
		query: "query",
		full: "full:true",
		meta: "meta:true",
		section: "section",
		reference: 'doc_paths ["reference"]',
		paths: "doc_paths",
		group: (selector: string) => `doc_paths ["${selector}"]`,
		index: "Call without doc or query to list docs, or pass query to search.",
		pluginPage: undefined,
	};
}

export function explainCall(style: CallStyle, kind: string, id?: string, prefix?: string): string {
	return style === "cli"
		? `sk explain ${kind}${id === undefined ? "" : ` ${id}`}${prefix === undefined ? "" : ` --prefix ${prefix}`}`
		: `spellkave_explain kind:"${kind}"${id === undefined ? "" : ` id:"${id}"`}${prefix === undefined ? "" : ` prefix:"${prefix}"`}`;
}
