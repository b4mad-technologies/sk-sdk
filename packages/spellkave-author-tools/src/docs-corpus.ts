// The served docs corpus: server client pages from the pinned bindings package,
// the language reference pages of @spellkave/validate-wasm, and every SDK page,
// all built at preparation from page front matter. spellkave_docs, the docs
// viewer and the tests read pages, page metadata and publication facts here.
import type { DocsAudience, DocsMetadata } from "@spellkave/world-model/docs-metadata";
import {
	type AuthoringDoc,
	type AuthoringExample,
	composePublicDocCorpora,
	isAuthoringDocForAudience,
} from "@spellkave/world-manifest/tooling";
import { LANGUAGE_VIEWER_DIR, SERVER_VIEWER_DIR } from "./docs-front-matter";
import { DOCS_CORPUS_REVISION, DOCS_PAGES } from "./docs-pages.generated";
import { servedDoc } from "./docs-served";

/**
 * Content identity of the served corpus. Typed as `string`, not as the literal
 * hash: generated API pages print the declared type, and a literal there
 * changes with every corpus edit.
 */
export const authoringCorpusRevision: string = DOCS_CORPUS_REVISION;


/**
 * Client pages shipped by the pinned bindings package. Their quality comes
 * from package front matter; source identity alone does not override it.
 */
const SERVER_PAGE_IDS: ReadonlySet<string> = new Set(
	DOCS_PAGES.filter((page) => page.source === "server").map((page) => page.id),
);

/** True for a page the pinned bindings package ships. */
export function isServerAuthoringDoc(id: string): boolean {
	return SERVER_PAGE_IDS.has(id);
}

/**
 * Pages a pinned server package ships, verified where the server writes them:
 * the bindings client pages and the language reference from validate-wasm.
 */
const SERVER_ORIGIN_IDS: ReadonlySet<string> = new Set(
	DOCS_PAGES.filter((page) => page.source !== "sdk").map((page) => page.id),
);

const DOCS: AuthoringDoc[] = composePublicDocCorpora([DOCS_PAGES.map((page) => servedDoc(page, SERVER_ORIGIN_IDS))]);
/** Worked examples: SDK pages with a manifest and its checked validator diagnostics. */
const EXAMPLES: AuthoringExample[] = DOCS_PAGES.flatMap((page) =>
	page.toml !== undefined && page.expectedDiagnostics !== undefined
		? [{ id: page.id, intent: page.intent ?? page.meta.summary, tags: page.meta.tags, toml: page.toml, expectedDiagnostics: page.expectedDiagnostics }]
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

/** Searchable and browsable pages; planned and historical pages remain direct-fetch only. */
export function isIndexedAuthoringDoc(doc: AuthoringDoc): boolean {
	return !["planned", "historical"].includes(doc.quality ?? doc.publication?.content_status ?? "implemented");
}

/** A ranked search result: the page and its score (higher ranks first). */
export interface CorpusQueryResult<T> {
	item: T;
	score: number;
}

const STOP_WORDS = new Set(["the", "a", "an", "i", "do", "does", "how", "to", "of", "and", "or", "in", "on", "is", "it", "for", "with", "my", "can"]);

function terms(query: string): string[] {
	return [...new Set((query.toLowerCase().match(/[a-z0-9]+(?:[_-][a-z0-9]+)*/g) ?? [])
		.filter((term) => !STOP_WORDS.has(term)))];
}

/** Compound identifiers match as a whole and as individual words. */
function words(text: string): Set<string> {
	return new Set((text.toLowerCase().match(/[a-z0-9]+(?:[_-][a-z0-9]+)*/g) ?? [])
		.flatMap((word) => [word.replace(/_/g, "-"), ...word.split(/[_-]/)]));
}

/**
 * Rank indexed pages for a query. Each term counts once, by the strongest
 * field it appears in: title or id, then tags, then summary, then body. A term
 * that names a tag exactly counts like a title word. A repair page's body counts
 * like a summary, so exact error text finds the repair that quotes it.
 */
export function queryAuthoringDocs(
	query: string,
	limit = 5,
	candidate: (doc: AuthoringDoc) => boolean = isIndexedAuthoringDoc,
): CorpusQueryResult<AuthoringDoc>[] {
	const queryTerms = terms(query);
	return DOCS.filter(candidate)
		.map((doc) => {
			const head = words(`${doc.id} ${doc.title}${doc.kind === "reference" ? "" : ` ${doc.kind}`}`);
			const tags = doc.tags.map((tag) => tag.toLowerCase().replace(/_/g, "-"));
			const tagWords = words(tags.join(" "));
			const summary = words(doc.kind === "reference" ? "" : doc.summary);
			const body = words(doc.kind === "reference" ? "" : doc.body);
			let score = 0;
			for (const rawTerm of queryTerms) {
				const term = rawTerm.replace(/_/g, "-");
				if (head.has(term) || tags.includes(term)) score += 4;
				else if (tagWords.has(term)) score += 3;
				else if (summary.has(term)) score += 2;
				else if (body.has(term)) score += doc.kind === "repair" ? 2 : 1;
			}
			return { item: doc, score };
		})
		.filter((result) => result.score > 0)
		.sort((a, b) => b.score - a.score || Number(["tested", "origin"].includes(b.item.quality ?? "")) - Number(["tested", "origin"].includes(a.item.quality ?? "")) || a.item.id.localeCompare(b.item.id))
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
		quality: doc.quality,
		quality_evidence: doc.quality_evidence,
		...(doc.updated ? { updated: doc.updated } : {}),
		...(doc.provenance ? { provenance: doc.provenance } : {}),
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
	// Collection status describes the tool, independently of individual page quality.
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
