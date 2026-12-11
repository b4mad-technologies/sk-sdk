// How a page record from the docs build becomes a served page: its front
// matter projected onto AuthoringDoc, then its verification verdict. Internal:
// no package export names this module; docs-corpus.ts applies it.
import type { AuthoringDoc } from "@spellkave/world-manifest/tooling";
import type { DocsPageRecord } from "./docs-front-matter.ts";
import { TEST_BACKED_DOCS } from "./docs-verification.ts";

function pageDoc(page: DocsPageRecord): AuthoringDoc {
	const { meta } = page;
	return {
		id: page.id,
		title: meta.title,
		kind: meta.kind,
		summary: meta.summary,
		tags: meta.tags,
		body: page.body,
		source_path: page.source_path,
		audience: meta.audience,
		...(meta.content_status || meta.supported_surfaces || meta.feature_prerequisites
			? {
					publication: {
						content_status: meta.content_status ?? "implemented",
						supported_surfaces: meta.supported_surfaces ?? ["cli", "local-mcp"],
						...(meta.feature_prerequisites ? { feature_prerequisites: meta.feature_prerequisites } : {}),
					},
				}
			: {}),
		...(page.toml === undefined ? {} : { toml: page.toml }),
		...(page.expectedDiagnostics === undefined ? {} : { expectedDiagnostics: page.expectedDiagnostics }),
		...(page.walkthrough === undefined ? {} : { walkthrough: page.walkthrough }),
	};
}

/**
 * An SDK page without a worked manifest or test evidence is unverified: kept
 * for the viewer and direct ids, out of the index and search. Server pages are
 * verified by their origin (serverOrigin); planned and historical pages keep their status.
 */
function withVerification(doc: AuthoringDoc, serverOrigin: ReadonlySet<string>): AuthoringDoc {
	if (
		serverOrigin.has(doc.id) ||
		(doc.publication && doc.publication.content_status !== "implemented") ||
		doc.id === "tool-reference" ||
		doc.toml !== undefined ||
		TEST_BACKED_DOCS[doc.id]
	)
		return doc;
	return {
		...doc,
		publication: {
			...doc.publication,
			content_status: "unverified",
			supported_surfaces: doc.publication?.supported_surfaces ?? ["cli", "local-mcp"],
		},
	};
}

/** The served page for a record; `serverOrigin` holds the ids a pinned server package ships. */
export function servedDoc(page: DocsPageRecord, serverOrigin: ReadonlySet<string>): AuthoringDoc {
	return withVerification(pageDoc(page), serverOrigin);
}
