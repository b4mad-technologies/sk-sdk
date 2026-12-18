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
		...(meta.system ? { system: meta.system } : {}),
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

/** Resolve quality once; publication status below is its compatibility projection. */
export function servedDoc(page: DocsPageRecord, serverOrigin: ReadonlySet<string>): AuthoringDoc {
	const doc = pageDoc(page);
	const status = page.meta.content_status;
	const test = TEST_BACKED_DOCS[page.id];
	const tested = test !== undefined || page.expectedDiagnostics !== undefined || page.id === "tool-reference";
	const quality = page.source === "server"
		? page.meta.quality ?? "origin"
		: status ?? (tested ? "tested" : serverOrigin.has(page.id) ? "origin" : "unverified");
	const quality_evidence = page.source === "server"
		? [page.meta.quality ? "package front matter" : "pinned package origin"]
		: status ? ["page publication status"]
		: test ? [test]
		: page.expectedDiagnostics !== undefined ? ["packaged manifest validator diagnostics"]
		: page.id === "tool-reference" ? ["generated tool contract reference"]
		: serverOrigin.has(page.id) ? ["pinned package origin"] : [];
	return {
		...doc,
		quality,
		quality_evidence,
		...((page.updated ?? page.meta.updated) ? { updated: page.updated ?? page.meta.updated } : {}),
		...(page.provenance ? { provenance: page.provenance } : {}),
		...(doc.publication || (quality !== "tested" && quality !== "origin") ? {
			publication: {
				...doc.publication,
				content_status: quality === "tested" || quality === "origin" ? "implemented" as const : quality,
				supported_surfaces: doc.publication?.supported_surfaces ?? ["cli", "local-mcp"],
			},
		} : {}),
	};
}
