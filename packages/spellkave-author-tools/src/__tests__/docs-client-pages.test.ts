import { beforeAll, describe, expect, it } from "vitest";
import { isAuthoringDocForAudience } from "@spellkave/world-manifest/tooling";
import { answerDocs, discoverDocs, resolveDocsResult } from "../authoring";
import { DOCS_LIST_ENVELOPE_CHARS, docsEnvelopeChars } from "../docs-answer";
import { authoringDocMetadata, authoringDocSourcePath, getAuthoringDoc, isServerAuthoringDoc, listAuthoringDocs } from "../docs-corpus";
import { readServerPages, splitFrontMatter, type BindingsDocsFile, type DocsPageRecord } from "../docs-front-matter";
import { bindingsVersion, listBindingsDocs } from "../node/bindings-docs";

let pages: DocsPageRecord[];
let clientFiles: BindingsDocsFile[];
let skipped: string[];
beforeAll(async () => {
	const files = clientFiles = (await listBindingsDocs("client")).map((file) => ({ ...file, path: file.path.slice("client/".length) }));
	pages = readServerPages(files, bindingsVersion());
	skipped = files.filter((file) => file.path.endsWith(".md") && !splitFrontMatter(file.text, file.path)).map((file) => file.path);
});

describe("pinned client pages", () => {
	it("serves every front-mattered client page with stable path ids and no SDK collisions", () => {
		const files = clientFiles.filter((file) => file.path.endsWith(".md"));
		const expected = files.filter((file) => splitFrontMatter(file.text, file.path));
		expect(pages.length).toBe(expected.length);
		expect(pages.length + skipped.length).toBe(files.length);
		const served = listAuthoringDocs().filter((doc) => isServerAuthoringDoc(doc.id));
		expect(new Set(served.map((doc) => doc.id))).toEqual(new Set(pages.map((page) => page.id)));
		const sdkIds = new Set(listAuthoringDocs().filter((doc) => !isServerAuthoringDoc(doc.id)).map((doc) => doc.id));
		for (const page of pages) {
			const path = page.source_path.replace("docs/server/client/", "");
			const stem = path.slice(0, -3);
			const canonical = stem.replace(/(^|\/)README$/, "$1index").toLowerCase().replaceAll("_", "-");
			expect(page.id).toBe(path.startsWith("topics/") ? stem : `client/${canonical}`);
			expect(sdkIds.has(page.id), page.id).toBe(false);
			expect(authoringDocSourcePath(page.id)?.endsWith(`/docs/client/${path}`)).toBe(true);
			expect(getAuthoringDoc(page.id)).toMatchObject({ kind: page.meta.kind, audience: page.meta.audience });
			expect(resolveDocsResult({ doc: page.id })).toMatchObject({ shape: "doc", metadata: { document_id: page.id } });
			expect(discoverDocs()).toContain(page.id);
			const search = resolveDocsResult({ query: page.id });
			if (search.shape !== "hits") throw new Error(`expected search hits for ${page.id}`);
			expect(search.ids, page.id).toContain(page.id);
			const player = page.meta.audience.includes("player");
			expect(isAuthoringDocForAudience(getAuthoringDoc(page.id)!, "player")).toBe(player);
			const playerResult = resolveDocsResult({ doc: page.id }, undefined, "player");
			if (player) expect(playerResult).toMatchObject({ shape: "doc", metadata: { document_id: page.id } });
			else expect(playerResult, page.id).toMatchObject({ ok: false, error: "unknown_doc" });
		}
		// Every page search scans the expanded published corpus on shared hosts.
	}, 60_000);

	it.each([
		["actor_spatial_location_set", "client/reference/reducers/actor-spatial-location-set"],
		["entity_definition", "client/reference/tables/entity-definition"],
	])("finds the reference page by its exact schema name %s through the docs tool", (query, id) => {
		const result = resolveDocsResult({ query, limit: 50 });
		expect(result.shape).toBe("hits");
		if (result.shape === "hits") expect(result.ids).toContain(id);
	});

	it("preserves package quality, build date and provenance on every opened client page", () => {
		for (const page of pages) {
			const path = page.source_path.replace("docs/server/client/", "");
			const metadata = authoringDocMetadata(page.id)!;
			expect(metadata.quality, page.id).toBe(page.meta.quality);
			expect(metadata.quality_evidence).toEqual(["package front matter"]);
			expect(metadata.updated, page.id).toBe(page.meta.updated);
			expect(metadata.provenance).toMatchObject({ version: bindingsVersion(), path: `docs/client/${path}` });
			expect(metadata.provenance?.package.endsWith("/bindings")).toBe(true);
			const opened = answerDocs({ doc: page.id, meta: true });
			expect(opened.details).toMatchObject({ metadata: {
				quality: metadata.quality, updated: metadata.updated, provenance: metadata.provenance,
			} });
			expect(opened.text).toContain(`Quality: ${metadata.quality}`);
			expect(opened.text).toContain(`Updated: ${metadata.updated}`);
			if (metadata.quality === "unverified") {
				expect(opened.text).toContain("Unverified:");
			}
		}
	});

	it("resolves the first-place guide and diagnostics links to served ids", () => {
		const doc = getAuthoringDoc("topics/first-place")!;
		for (const path of ["manifests", "manifest-diagnostics"]) {
			expect(doc.body).toContain(`](../${path}.md)`);
			expect(authoringDocMetadata(doc.id)?.links).toContainEqual({ href: `../${path}.md`, document_id: `client/${path}` });
		}
	});

	it("keeps the expanded index within its host envelope with corpus-derived totals", () => {
		const answer = answerDocs({});
		expect(answer.details).toMatchObject({ total: discoverDocs().length });
		expect(docsEnvelopeChars(answer)).toBeLessThanOrEqual(DOCS_LIST_ENVELOPE_CHARS);
	});
});
