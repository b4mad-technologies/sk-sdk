// The served docs corpus: server topic pages from the pinned bindings package,
// the language reference pages of @spellkave/validate-wasm, and every SDK page,
// all built at preparation from page front matter. spellkave_docs, the docs
// viewer and the tests read pages, page metadata and publication facts here.
import type { DocsAudience, DocsMetadata } from "@spellkave/world-model/docs-metadata";
import {
	type AuthoringDoc,
	type AuthoringDocKind,
	type AuthoringExample,
	composePublicDocCorpora,
	isAuthoringDocForAudience,
	isSupportedAuthoringDoc,
} from "@spellkave/world-manifest/tooling";
import { type DocsPageRecord, LANGUAGE_VIEWER_DIR, SERVER_VIEWER_DIR } from "./docs-front-matter";
import { DOCS_CORPUS_REVISION, DOCS_PAGES } from "./docs-pages.generated";
import { TEST_BACKED_DOCS } from "./docs-verification";

/**
 * Content identity of the served corpus. Typed as `string`, not as the literal
 * hash: generated API pages print the declared type, and a literal there
 * changes with every corpus edit.
 */
export const authoringCorpusRevision: string = DOCS_CORPUS_REVISION;


/** Kinds that are reference material: fetchable by id, never in the index or hits. */
const REFERENCE_KINDS: ReadonlySet<AuthoringDocKind> = new Set(["reference"]);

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
 * Pages verified by origin: the topic pages of the pinned bindings package,
 * which the server tests where it writes them. Every other page is the SDK's.
 */
const SERVER_PAGE_IDS: ReadonlySet<string> = new Set(
	DOCS_PAGES.filter((page) => page.source === "server").map((page) => page.id),
);

/** True for a page the pinned bindings package ships: verified by origin. */
export function isServerAuthoringDoc(id: string): boolean {
	return SERVER_PAGE_IDS.has(id);
}

/**
 * Pages a pinned server package ships, verified where the server writes them:
 * the bindings topic pages and the language reference from validate-wasm.
 */
const SERVER_ORIGIN_IDS: ReadonlySet<string> = new Set(
	DOCS_PAGES.filter((page) => page.source !== "sdk").map((page) => page.id),
);

/**
 * An SDK page without a worked manifest or test evidence is unverified: kept
 * for the viewer and direct ids, out of the index and search. Server pages are
 * verified by their origin (see SERVER_ORIGIN_IDS); planned and historical pages keep their status.
 */
function withVerification(doc: AuthoringDoc): AuthoringDoc {
	if (
		SERVER_ORIGIN_IDS.has(doc.id) ||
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

const DOCS: AuthoringDoc[] = composePublicDocCorpora([DOCS_PAGES.map(pageDoc)]).map(withVerification);
/** Worked examples: SDK pages with a manifest and its checked validator diagnostics. */
const EXAMPLES: AuthoringExample[] = DOCS.flatMap((doc) =>
	doc.toml !== undefined && doc.expectedDiagnostics !== undefined
		? [{ id: doc.id, intent: doc.summary, tags: doc.tags, toml: doc.toml, expectedDiagnostics: doc.expectedDiagnostics }]
		: [],
);
const BY_ID = new Map(DOCS.map((doc) => [doc.id, doc]));
const BY_SOURCE = new Map(DOCS.map((doc) => [doc.source_path, doc]));

/** Every served page, with its publication verdict; unverified pages included. */
export function listAuthoringDocs(): AuthoringDoc[] {
	return [...DOCS];
}

/** SDK page folders and the package specifier their files are installed under. */
const PACKAGE_DOCS: readonly (readonly [string, string])[] = [
	["packages/spellkave-author-tools/docs/", "@spellkave/author-tools/docs/"],
	["packages/spellkave-world-manifest/docs/", "@spellkave/world-manifest/docs/"],
	// The language reference, a dependency of @spellkave/world-manifest.
	[`${LANGUAGE_VIEWER_DIR}/`, "@spellkave/validate-wasm/docs/"],
];

/**
 * Where an installed package ships a page's Markdown, as a specifier for
 * `import.meta.resolve`, e.g. `@spellkave/author-tools/docs/first-place.md`;
 * a server page names its file in the pinned bindings package, e.g.
 * `@spellkave/bindings/docs/client/topics/first-place.md`; a language reference
 * page names its file in `@spellkave/validate-wasm`. `undefined` for an
 * unknown id and for guides kept only in the repository's `docs/` folder.
 */
export function authoringDocSourcePath(id: string): string | undefined {
	const doc = BY_ID.get(id);
	const path = doc?.source_path ?? "";
	if (doc && isServerAuthoringDoc(id) && path.startsWith(`${SERVER_VIEWER_DIR}/`))
		return `@spellkave/bindings/docs/client/${path.slice(SERVER_VIEWER_DIR.length + 1)}`;
	const entry = PACKAGE_DOCS.find(([folder]) => path.startsWith(folder));
	return entry ? `${entry[1]}${path.slice(entry[0].length)}` : undefined;
}

/** One served page by id, or `undefined` for an unknown id. */
export function getAuthoringDoc(id: string): AuthoringDoc | undefined {
	return BY_ID.get(id);
}

/** Overview and topic pages: what the index lists and search returns. */
export function isIndexedAuthoringDoc(doc: AuthoringDoc): boolean {
	return isSupportedAuthoringDoc(doc) && !REFERENCE_KINDS.has(doc.kind);
}

/** A ranked search result: the page and its score (higher ranks first). */
export interface CorpusQueryResult<T> {
	item: T;
	score: number;
}

function terms(query: string): string[] {
	return query
		.toLowerCase()
		.split(/[^a-z0-9_/-]+/)
		.filter(Boolean);
}

const variants = (term: string) => [term, term.replace(/_/g, "-"), term.replace(/-/g, "_")];

/**
 * Rank indexed pages for a query. Each term counts once, by the strongest
 * field it appears in: title or id, then tags, then summary, then body. A term
 * that names a tag exactly counts like a title word.
 */
export function queryAuthoringDocs(
	query: string,
	limit = 5,
	candidate: (doc: AuthoringDoc) => boolean = isIndexedAuthoringDoc,
): CorpusQueryResult<AuthoringDoc>[] {
	const queryTerms = terms(query);
	return DOCS.filter(candidate)
		.map((doc) => {
			const head = `${doc.id} ${doc.title}`.toLowerCase();
			const tags = doc.tags.map((tag) => tag.toLowerCase());
			const summary = doc.summary.toLowerCase();
			const body = doc.body.toLowerCase();
			let score = 0;
			for (const term of queryTerms) {
				if (head.includes(term) || variants(term).some((v) => tags.includes(v) || v === doc.id)) score += 4;
				else if (tags.some((tag) => tag.includes(term))) score += 3;
				else if (summary.includes(term)) score += 2;
				else if (body.includes(term)) score += 1;
			}
			return { item: doc, score };
		})
		.filter((result) => result.score > 0)
		.sort((a, b) => b.score - a.score || a.item.id.localeCompare(b.item.id))
		.slice(0, limit);
}

/** Most structured links one metadata answer carries. */
export const DOC_LINK_LIMIT = 16;
/** UTF-8 byte budget of one metadata answer's structured links. */
export const DOC_LINK_BYTES = 2000;

/**
 * Metadata for one page. `audience` limits structured links to pages that view
 * serves, before they are counted or truncated.
 */
export function authoringDocMetadata(
	id: string,
	deliveredBody?: string,
	audience: DocsAudience = "author",
): DocsMetadata | undefined {
	const doc = getAuthoringDoc(id);
	if (!doc) return undefined;
	const directory = (doc.source_path ?? "").split("/").slice(0, -1);
	const links: NonNullable<DocsMetadata["links"]> = [];
	const seen = new Set<string>();
	let linksTotal = 0;
	let linkBytes = 2;
	for (const match of (deliveredBody ?? doc.body).matchAll(/\]\(([^\s)]+)\)/g)) {
		const href = match[1];
		if (!href) continue;
		if (seen.has(href)) continue;
		seen.add(href);
		if (/^[a-z][a-z0-9+.-]*:|^\//i.test(href)) continue;
		const [path, section] = href.split("#");
		const parts = [...directory];
		if (path)
			for (const part of path.split("/")) {
				if (part === "..") parts.pop();
				else if (part && part !== ".") parts.push(part);
			}
		const candidate = path ? BY_SOURCE.get(parts.join("/")) : doc;
		const target = candidate && isAuthoringDocForAudience(candidate, audience) ? candidate : undefined;
		if (target) {
			linksTotal += 1;
			const link = { href, document_id: target.id, ...(section ? { section } : {}) };
			// UTF-8 byte budget, portable to browser builds without a Node import.
			const bytes = new TextEncoder().encode(JSON.stringify(link)).length + 1;
			if (links.length < DOC_LINK_LIMIT && linkBytes + bytes <= DOC_LINK_BYTES) {
				links.push(link);
				linkBytes += bytes;
			}
		}
	}
	return {
		document_id: id,
		corpus_revision: authoringCorpusRevision,
		content_status: doc.publication?.content_status ?? "implemented",
		// Surface claims are authored publication facts, not inferred from generation.
		supported_surfaces: doc.publication?.supported_surfaces ?? ["cli", "local-mcp"],
		...(doc.publication?.feature_prerequisites
			? { feature_prerequisites: doc.publication.feature_prerequisites }
			: {}),
		server_revision: "unknown",
		compatibility: "unknown",
		...(links.length ? { links } : {}),
		...(linksTotal ? { links_total: linksTotal } : {}),
		...(linksTotal > links.length
			? {
					links_truncated: true,
					links_hint:
						"Retrieve a section by heading to resolve that section's links within the same budget.",
				}
			: {}),
	};
}

/** Collection id of the player view's answers that are not about one page. */
export const PLAYER_DOCS_COLLECTION_ID = "player-help";

/** `document_id` of an author answer about the whole collection; no page has this id. */
export const AUTHOR_DOCS_COLLECTION_ID = "index";

/**
 * Metadata for an answer about the collection rather than one page (index, hits,
 * unknown id). It names the collection of the caller's view, never a page.
 */
export function authoringCollectionMetadata(audience: DocsAudience = "author"): DocsMetadata | undefined {
	// The collection has its own status: the index lists verified pages only,
	// whatever the status of the `index` page itself.
	return {
		document_id: audience === "author" ? AUTHOR_DOCS_COLLECTION_ID : PLAYER_DOCS_COLLECTION_ID,
		corpus_revision: authoringCorpusRevision,
		content_status: "implemented",
		supported_surfaces: ["cli", "local-mcp"],
		server_revision: "unknown",
		compatibility: "unknown",
	};
}

/** Every worked example, sorted by id. */
export function listAuthoringExamples(): AuthoringExample[] {
	return [...EXAMPLES].sort((a, b) => a.id.localeCompare(b.id));
}

/** One worked example by id, or `undefined`. */
export function getAuthoringExample(id: string): AuthoringExample | undefined {
	return EXAMPLES.find((example) => example.id === id);
}

/** Rank worked examples by how many query terms their id, intent and tags hold. */
export function queryAuthoringExamples(query: string, limit = 5): CorpusQueryResult<AuthoringExample>[] {
	const queryTerms = terms(query);
	return EXAMPLES.map((example) => {
		const haystack = [example.id, example.intent, example.tags.join(" ")].join(" ").toLowerCase();
		return { item: example, score: queryTerms.filter((term) => haystack.includes(term)).length };
	})
		.filter((result) => result.score > 0)
		.sort((a, b) => b.score - a.score || a.item.id.localeCompare(b.item.id))
		.slice(0, limit);
}
