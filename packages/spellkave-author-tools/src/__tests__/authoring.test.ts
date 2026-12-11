// embedded-manifest: {"category": "exact_text_oracle", "rationale": "include-root rendering assertions pin the exact row-free migration manifest boundary"}
// Offline regression for the companion authoring facet (co-evolution-live-agents §4).
//
// The load-bearing property: the Author's reference doc set comes from the
// packaged @spellkave/world-manifest corpus, not from filesystem globbing.

import { getToolContract, TOOL_GROUPS, toolContractsForRole } from "@spellkave/tool-contracts";
import { describe, expect, it } from "vitest";
import {
	AUTHORING_FACET_STEPS,
	createDocsTool,
	DOCS_TOOL,
	discoverDocs,
	docIndex,
	fetchDoc,
	loadAuthoringDocs,
	queryDocs,
	renderManifestIncludeRoot,
	resolveDocsResult,
	SECTION_OUTLINE_CHARS,
} from "../authoring";
import { extractAuthoringDocSection, listAuthoringDocSections } from "@spellkave/world-manifest/tooling";
import { listAuthoringDocs } from "../docs-corpus";

describe("unverified corpus publication", () => {
	it("omits unverified pages from every automatic discovery surface", () => {
		const unverified = listAuthoringDocs().filter((doc) => doc.publication?.content_status === "unverified");
		expect(unverified.length).toBeGreaterThan(0);
		for (const doc of unverified) {
			expect(discoverDocs()).not.toContain(doc.id);
			expect(docIndex().some((entry) => entry.rel === doc.id)).toBe(false);
			expect(queryDocs(doc.id, { limit: 10000, docPaths: [doc.id] }).some((hit) => hit.rel === doc.id)).toBe(false);
			expect(loadAuthoringDocs()).not.toContain(`===== ${doc.id} =====`);
		}
		expect(queryDocs("first place")[0]?.rel).toBe("first-place");
	});
	it.each([
		["hosted-authoring-guidance", "planned"],
		["evidence/auth-56-hosted-mcp", "historical"],
		["evidence/auth-56-hosted-mcp-transcript", "historical"],
	])("preserves %s publication facts without an unverified note", (id, status) => {
		for (const options of [{ full: true }, { outline: true }]) {
			const result = fetchDoc(id!, options);
			if (!result || "error" in result) throw new Error("expected retained page");
			expect(result.metadata?.content_status).toBe(status);
			expect(result.body).not.toMatch(/^Unverified:/);
		}
	});
	it("warns on full, outline and section requests without breaking direct links", () => {
		for (const options of [{ full: true }, { outline: true }, { section: "Problem" }]) {
			const result = fetchDoc("patterns/condition-hook-on-event", options);
			if (!result || "error" in result) throw new Error("expected retained page");
			expect(result.metadata?.content_status).toBe("unverified");
			expect(result.body).toMatch(/^Unverified: Not yet verified against the current world; may be wrong\.\n/);
		}
	});
});

describe("AUTH-56-01 portable docs provenance", () => {
	it("AUTH-56-02 retains planned hand-over while documenting implemented scene setup", () => {
		const doc = fetchDoc("hosted-authoring-guidance", { full: true });
		if (!doc || "error" in doc) throw new Error("expected explicit planning reference");
		expect(doc.metadata?.content_status).toBe("planned");
		expect(doc.metadata?.feature_prerequisites).toEqual([
			{
				feature: "parameterized-scene-setups",
				status: "implemented",
				minimum_revision: "dd6f2d57e394ebe303f6c7426640c809c27226ec",
			},
			{ feature: "role-binding-hand-over", status: "planned", minimum_revision: "unknown" },
		]);
		expect(discoverDocs()).not.toContain(doc.rel);
		expect(docIndex().some((entry) => entry.rel === doc.rel)).toBe(false);
		expect(queryDocs("hosted-authoring-guidance").some((entry) => entry.rel === doc.rel)).toBe(
			false,
		);
	});
	it("bounds and deduplicates links on a large index and omits links from outlines", () => {
		const full = fetchDoc("index", { full: true });
		const outline = fetchDoc("index", { outline: true });
		if (!full || !outline || "error" in full || "error" in outline)
			throw new Error("expected index");
		expect(full.metadata?.links?.length).toBeLessThanOrEqual(16);
		expect(
			new TextEncoder().encode(JSON.stringify(full.metadata?.links)).length,
		).toBeLessThanOrEqual(2000);
		expect(full.metadata?.links_total).toBeGreaterThan(full.metadata?.links?.length ?? 0);
		expect(full.metadata?.links_truncated).toBe(true);
		expect(full.metadata?.links_hint).toContain("section");
		expect(new Set(full.metadata?.links?.map((link) => link.href)).size).toBe(
			full.metadata?.links?.length,
		);
		expect(outline.metadata?.links).toBeUndefined();
		const section = fetchDoc("patterns/container-with-loot", { section: "Problem" });
		if (!section || "error" in section) throw new Error("expected section");
		expect(section.metadata?.links).toBeUndefined();
	});
	it("retains the same identity on full, section and outline responses", () => {
		for (const options of [{ full: true }, { section: "Problem" }, { outline: true }]) {
			const result = fetchDoc("patterns/container-with-loot", options);
			expect(result).toBeDefined();
			if (!result || "error" in result) throw new Error("expected packaged pattern");
			expect(result.metadata?.document_id).toBe(result.rel);
			expect(result.metadata?.corpus_revision).toMatch(/^sha256:[a-f0-9]{64}$/);
			expect(result.metadata?.compatibility).toBe("unknown");
		}
	});
	it("keeps unknown document and unknown section errors distinct", async () => {
		const tool = createDocsTool();
		const missing = await tool.execute("missing", { doc: "https://example.com/private" });
		expect(missing.details).toMatchObject({ ok: false, unknown_id: "https://example.com/private" });
		const section = await tool.execute("section", {
			doc: "patterns/container-with-loot",
			section: "missing",
		});
		expect(section.details).toMatchObject({ ok: false, unknown_section: "missing" });
	});
});

describe("discoverDocs — packaged corpus ids for the Author", () => {
	const docs = discoverDocs();

	it("finds guide ids and leaves reference pages out", () => {
		expect(docs).toContain("first-place");
		expect(docs).toContain("dm-oversight");
		for (const id of ["dsl-grammar", "manifest-format", "tool-reference", "index"]) {
			expect(docs).not.toContain(id);
			// Reference stays one direct fetch away.
			expect(fetchDoc(id, { outline: true })).toBeDefined();
		}
	});

	it("reaches example corpus ids", () => {
		expect(docs).toContain("communicate-with-actor");
	});

	it("returns sorted deterministic ids", () => {
		expect(docs.every((d) => /^[a-z0-9-]+(?:\/[a-z0-9-]+)*$/.test(d))).toBe(true);
		expect([...docs].sort()).toEqual(docs);
	});
});

describe("loadAuthoringDocs — concatenated reference context", () => {
	it("includes the discovered set's content, framed per file", () => {
		const ref = loadAuthoringDocs();
		expect(ref).toContain("===== first-place =====");
		expect(ref).not.toContain("===== manifest-format =====");
		expect(ref.length).toBeGreaterThan(100);
	});
});

describe("facet vocabulary", () => {
	it("names the four-step flow in order", () => {
		expect(AUTHORING_FACET_STEPS).toEqual(["discover-docs", "write-manifest", "validate", "apply"]);
	});
});

describe("renderManifestIncludeRoot", () => {
	it("renders a typed row-free migration root with ordered includes", () => {
		const rendered = renderManifestIncludeRoot([
			"../base/equipment/armor-slots.toml",
			"../base/equipment/tools.toml",
		]);

		expect(rendered).toContain('schema_version = "1.0.0"');
		expect(rendered).not.toContain("[[bundles]]");
		expect(rendered.match(/\[\[include\]\]/gu)).toHaveLength(2);
		expect(rendered.indexOf("armor-slots.toml")).toBeLessThan(rendered.indexOf("tools.toml"));
	});
});

describe("docIndex — bounded catalogue derived from discoverDocs", () => {
	it("lists exactly the discovered docs and nothing else (cannot drift)", () => {
		const index = docIndex();
		expect(index.map((e) => e.rel).sort()).toEqual([...discoverDocs()].sort());
	});

	it("groups the index from general guidance to specific examples", () => {
		const order = ["Start here", "Recipes", "Guides", "Patterns", "Troubleshooting", "Worked examples"];
		const topics = [...new Set(docIndex().map((entry) => entry.topic))];
		expect(topics.every((topic) => order.includes(topic))).toBe(true);
		expect(topics).toEqual(order.filter((topic) => topics.includes(topic)));
		expect(topics[0]).toBe("Start here");
	});

	it("carries a non-empty title per entry (heading or basename)", () => {
		for (const entry of docIndex()) {
			expect(entry.title.length).toBeGreaterThan(0);
		}
	});

	it("carries kind + non-empty summary on every index entry", () => {
		for (const entry of docIndex()) {
			expect(entry.kind.length).toBeGreaterThan(0);
			expect(entry.summary.length).toBeGreaterThan(0);
		}
		expect(docIndex().some((e) => e.kind === "repair")).toBe(true);
	});

	it("is bounded — paths only, never the concatenated bodies", () => {
		const index = docIndex();
		const rendered = index.map((e) => `${e.rel} ${e.title}`).join("\n");
		expect(rendered).not.toContain("===== ");
		expect(rendered.length).toBeLessThan(loadAuthoringDocs().length);
	});
});

describe("queryDocs — deterministic DOCS-ONLY retrieval (pull, not dump)", () => {
	it("a known query surfaces the expected packaged doc among hits", () => {
		const hits = queryDocs("dm oversight", { limit: 5 });
		expect(hits[0]?.rel).toBe("dm-oversight");
	});

	// Progressive exposure: a hit carries the page summary, never body text.
	it("returns the summary, not body text", () => {
		const hit = queryDocs("dm oversight", { limit: 1 })[0];
		expect(hit?.summary.length ?? 0).toBeGreaterThan(0);
		expect(hit?.excerpt).toBe(hit?.summary);
		expect(hit?.body).toBe(hit?.summary);
		expect(hit?.body_chars ?? 0).toBeGreaterThan(hit?.summary.length ?? 0);
	});

	it("ranks a title or tag match above a body mention", () => {
		const hits = queryDocs("oversight", { limit: 50 });
		const first = hits[0];
		expect(first && `${first.rel} ${first.title}`.toLowerCase()).toContain("oversight");
		expect(queryDocs("manifest format").some((hit) => hit.rel === "manifest-format")).toBe(false);
	});

	it("keeps the synthetic onramp id directly accessible while unverified", () => {
		expect(queryDocs("modding onramp").some((hit) => hit.rel === "onramp")).toBe(false);
		const doc = fetchDoc("onramp", { full: true });
		if (!doc || "error" in doc) throw new Error("expected retained onramp");
		expect(doc.metadata?.content_status).toBe("unverified");
		expect(doc.body).toContain("# Modding Spellkave — onramp");
	});

	it("every result originates from the discovered set (firewall)", () => {
		const discovered = new Set(discoverDocs());
		for (const q of ["manifest", "dsl grammar interaction", "actor communicate speech"]) {
			for (const hit of queryDocs(q, { limit: 10 })) {
				expect(discovered.has(hit.rel)).toBe(true);
			}
		}
	});

	it("never escapes the corpus, even with a filter aimed elsewhere", () => {
		// A filter pointing at source can only narrow the corpus set -> no hits.
		const hits = queryDocs("manifest", { docPaths: ["server/src"] });
		expect(hits).toEqual([]);
	});

	it("is deterministic and bounded by limit", () => {
		expect(queryDocs("manifest format", { limit: 2 })).toEqual(
			queryDocs("manifest format", { limit: 2 }),
		);
		expect(queryDocs("modding", { limit: 1 }).length).toBeLessThanOrEqual(1);
	});

	it("returns nothing for terms absent from the corpus", () => {
		expect(queryDocs("zzzznonexistenttoken")).toEqual([]);
	});

	it("narrows the corpus before applying limit, not after (#1983)", () => {
		// A doc that scores non-zero but does NOT crack the global top-3 must
		// still be reachable by naming it. Filtering after a limit-bounded
		// query returned [] here — the filter silently did nothing except
		// delete results, which is the opposite of "narrow the search".
		const ranked = queryDocs("spell", { limit: 1000 }).map((hit) => hit.rel);
		const low = ranked[ranked.length - 1] ?? "";
		const named = queryDocs("spell", { docPaths: [low], limit: 3 });

		expect(ranked.length).toBeGreaterThan(3);
		expect(queryDocs("spell", { limit: 3 }).map((hit) => hit.rel)).not.toContain(low);
		expect(named.map((hit) => hit.rel)).toContain(low);
	});

	it("applies limit to the narrowed set", () => {
		const both = queryDocs("place", { docPaths: ["dm-oversight", "first-place"], limit: 2 });
		expect(both).toHaveLength(2);
		expect(queryDocs("place", { docPaths: ["dm-oversight", "first-place"], limit: 1 })).toHaveLength(1);
	});

	it("searches a reference page when doc_paths names it, though plain search leaves it out", () => {
		expect(queryDocs("spell", { limit: 1000 }).map((hit) => hit.rel)).not.toContain("dsl-grammar");
		expect(queryDocs("spell", { docPaths: ["dsl-grammar"], limit: 3 }).map((hit) => hit.rel)).toEqual(["dsl-grammar"]);
		expect(queryDocs("verb", { docPaths: ["tool-reference"] }).map((hit) => hit.rel)).toEqual(["tool-reference"]);
	});

	it("matches doc_paths by exact id, or by folder when the path ends in '/'", () => {
		const rels = (docPaths: string[]) => queryDocs("place", { docPaths, limit: 1000 }).map((hit) => hit.rel);
		expect(rels(["first-place"])).toEqual(["first-place"]);
		expect(rels(["topics/"])).toEqual(["topics/first-place"]);
		expect(rels(["place"])).toEqual([]);
	});

	it("keeps test-backed concept pages in search", () => {
		for (const id of ["fixture-correctness", "interaction-dsl-and-world-authoring"])
			expect(discoverDocs(), id).toContain(id);
	});
});

describe("spellkave_docs — one dual-shape tool exposed from the one companion package (#1968, precedent #1931)", () => {
	it("with a query, returns only discovered-set hits (shape: 'hits')", async () => {
		const tool = createDocsTool();
		expect(tool.name).toBe(DOCS_TOOL);
		const result = await tool.execute("id", { query: "manifest format" });
		expect(result.details.shape).toBe("hits");
		const discovered = new Set(discoverDocs());
		if (result.details.shape === "hits") {
			for (const hit of result.details.hits) {
				expect(discovered.has(hit.rel)).toBe(true);
			}
		}
	});

	it("without a query, returns the bounded index (shape: 'index')", async () => {
		const tool = createDocsTool();
		expect(tool.name).toBe(DOCS_TOOL);
		const result = await tool.execute("id", {});
		expect(result.details.shape).toBe("index");
		if (result.details.shape === "index") {
			expect(result.details.index.map((e) => e.rel).sort()).toEqual([...discoverDocs()].sort());
		}
	});

	it("a query returns summary hits, not full prose bodies", async () => {
		const tool = createDocsTool();
		const result = await tool.execute("id", { query: "dm oversight" });
		expect(result.details.shape).toBe("hits");
		if (result.details.shape === "hits") {
			const hit = result.details.hits[0];
			expect(hit?.body).toBe(hit?.summary);
			expect(hit?.body_chars ?? 0).toBeGreaterThan(hit?.summary.length ?? 0);
		}
	});

	// --- The `doc` shape (#1983): what retired `spellkave-author examples show`. ---

	it("with a doc id, returns that one doc whole including its worked manifest", async () => {
		const tool = createDocsTool();
		const result = await tool.execute("id", { doc: "dm-oversight" });

		expect(result.details.shape).toBe("doc");
		if (result.details.shape !== "doc" || result.details.doc === null) throw new Error("no doc");
		const doc = result.details.doc;
		expect(doc.rel).toBe("dm-oversight");
		// The payload a caller can ACT on — the whole point of the shape.
		expect(doc.toml).toContain("schema_version");
		// A merged id keeps its example walkthrough beside the concept prose.
		expect(doc.walkthrough?.length ?? 0).toBeGreaterThan(0);
	});

	it("browse and search advertise a copyable example without carrying it", async () => {
		const tool = createDocsTool();
		const index = await tool.execute("id", {});
		const hits = await tool.execute("id", { query: "dm hidden region" });

		if (index.details.shape !== "index") throw new Error("not the index shape");
		expect(index.details.index.some((entry) => entry.has_example)).toBe(true);
		expect(index.details.index.every((entry) => !("toml" in entry))).toBe(true);

		if (hits.details.shape !== "hits") throw new Error("not the hits shape");
		// The marker rides along; the TOML does not — every result would
		// otherwise pay for a payload the caller may not want.
		expect(hits.details.hits.every((hit) => !("toml" in hit))).toBe(true);
		expect(hits.details.hits.some((hit) => hit.has_example)).toBe(true);
	});

	it("reports an unknown doc id as a failure, but answers with the index anyway", async () => {
		const tool = createDocsTool();
		const result = await tool.execute("id", { doc: "no-such-doc" });

		if (result.details.shape !== "doc") throw new Error("not the doc shape");
		expect(result.details.doc).toBeNull();
		// Both halves matter: helpful (here are the ids) AND honest (this missed),
		// so a shell caller gating on the exit code still sees a failure.
		if (result.details.doc !== null) throw new Error("expected a miss");
		expect(result.details.ok).toBe(false);
		if (!("unknown_id" in result.details)) throw new Error("expected unknown_id miss");
		expect(result.details.unknown_id).toBe("no-such-doc");
		expect(result.details.index.length).toBeGreaterThan(0);
	});

	it("prefers doc over query when a caller sets both", async () => {
		const tool = createDocsTool();
		const result = await tool.execute("id", { doc: "manifest-format", query: "anything" });
		expect(result.details.shape).toBe("doc");
	});
});

describe("fetchDoc section selector", () => {
	it("returns one section body when the heading matches", () => {
		const doc = fetchDoc("onramp", { section: "AUTHOR path" });
		expect(doc && !("error" in doc)).toBe(true);
		if (doc && !("error" in doc)) {
			expect(doc.body).toMatch(/AUTHOR path/i);
			const full = fetchDoc("onramp");
			const fullLen = full && !("error" in full) ? full.body.length : 0;
			expect(doc.body.length).toBeLessThan(fullLen);
			expect(doc.section).toBeTruthy();
		}
	});

	it("fails clearly on an unknown section without returning the full body", () => {
		const doc = fetchDoc("onramp", { section: "this-heading-does-not-exist-zz" });
		expect(doc && "error" in doc && doc.error === "unknown_section").toBe(true);
	});

	it("returns a tool's whole tool-reference entry: nested tables and every example", () => {
		const doc = fetchDoc("tool-reference", { section: "spellkave_define_behavior" });
		if (!doc || "error" in doc) throw new Error("expected the tool entry");
		const full = fetchDoc("tool-reference", { full: true });
		if (!full || "error" in full) throw new Error("expected the full page");
		const start = full.body.indexOf("## `spellkave_define_behavior`\n");
		const end = full.body.indexOf("\n## ", start + 1) + 1;
		expect(doc.body).toBe(full.body.slice(start, end));
		expect(doc.body).toContain('#### `effect` (primitive "Spawn")');
		expect(doc.body).toContain("##### `effect.attacks[]`");
		expect(doc.body).toContain("### Example 1");
		expect(doc.body).toContain("### Example 2");
		// Larger than the whole-document outline limit, yet not cut or outlined.
		expect(doc.body.length).toBeGreaterThan(8_000);
		expect(doc.outline).toBeUndefined();
	});

	it("keeps every tool's entry within 20,000 characters", () => {
		// The largest entries are the nested tools spellkave_define_behavior (about 18,000)
		// and spellkave_define_action_verb (about 16,300); executed example results are
		// cut at 4,000 characters by the page generator.
		const index = fetchDoc("tool-reference");
		if (!index || "error" in index) throw new Error("expected the index");
		const oversized = (index.tools ?? []).flatMap((tool) => {
			const entry = fetchDoc("tool-reference", { section: tool.name });
			if (!entry || "error" in entry) throw new Error(`expected the entry of ${tool.name}`);
			return entry.body.length > 20_000 ? [`${tool.name}: ${entry.body.length}`] : [];
		});
		expect(oversized).toEqual([]);
		const docs = fetchDoc("tool-reference", { section: "spellkave_docs" });
		if (!docs || "error" in docs) throw new Error("expected the docs entry");
		expect(docs.body).toMatch(/^Result shortened: the first [\d,]+ of [\d,]+ characters are shown\.$/m);
	});

	it("stops a tool's entry before the next tool", async () => {
		const result = await createDocsTool().execute("id", {
			doc: "tool-reference",
			section: "spellkave_query",
		});
		if (result.details.shape !== "doc" || result.details.doc === null) {
			throw new Error("expected the tool entry");
		}
		const body = result.details.doc.body;
		expect(body).toContain("#### `explore`");
		expect(body).toContain("##### `explore.ref`");
		expect(body).toContain("### Example");
		expect(body).not.toContain("spellkave_eval");
		expect(body.match(/^## /gm)).toHaveLength(1);
	});

	it("reaches a unique nested heading by its own name", () => {
		const doc = fetchDoc("tool-reference", { section: "effect.attacks[]" });
		if (!doc || "error" in doc) throw new Error("expected the nested table");
		expect(doc.section).toBe("`effect.attacks[]`");
		expect(doc.body.match(/^#+ /gm)).toHaveLength(1);
	});

	it("refuses a heading shared by several tools instead of returning the first", async () => {
		const result = await createDocsTool().execute("id", {
			doc: "tool-reference",
			section: "Example 1",
		});
		if (result.details.shape !== "doc" || result.details.doc !== null) {
			throw new Error("expected a refusal");
		}
		expect(result.details.ok).toBe(false);
		if (!("unknown_section" in result.details)) throw new Error("expected a section refusal");
		expect(result.details.matches).toEqual([
			"`spellkave_place` > Example 1",
			"`spellkave_define_behavior` > Example 1",
			"`spellkave_define_action_verb` > Example 1",
		]);
	});

	it("accepts every listed match back as section, through the docs tool", async () => {
		const tool = createDocsTool();
		const refusal = await tool.execute("id", { doc: "tool-reference", section: "Example 1" });
		if (refusal.details.shape !== "doc" || !("matches" in refusal.details)) throw new Error("expected matches");
		const bodies = new Set<string>();
		for (const match of refusal.details.matches ?? []) {
			const result = await tool.execute("id", { doc: "tool-reference", section: match });
			if (result.details.shape !== "doc" || result.details.doc === null) throw new Error(`no section for ${match}`);
			expect(result.details.doc.section).toBe("Example 1");
			bodies.add(result.details.doc.body);
		}
		expect(bodies.size).toBe(3);
		const place = await tool.execute("id", { doc: "tool-reference", section: "spellkave_place>example 2" });
		if (place.details.shape !== "doc" || place.details.doc === null) throw new Error("expected the example");
		expect(place.details.doc.body).toContain('"entity_key": "aoe_blast/lever"');
	});

	it("bounds every section answer in the corpus unless full is set", () => {
		// A section larger than the limit answers with its own text and its subsections.
		const allowance = 2_000;
		const over: string[] = [];
		let largest = 0;
		for (const doc of listAuthoringDocs()) {
			for (const heading of new Set(listAuthoringDocSections(doc.body).map((s) => s.heading))) {
				if (heading === "") continue;
				const answer = fetchDoc(doc.id, { section: heading });
				if (!answer) throw new Error(doc.id);
				if ("error" in answer) {
					for (const match of answer.matches ?? []) {
						const hit = fetchDoc(doc.id, { section: match });
						if (!hit || "error" in hit) throw new Error(`${doc.id}: ${match} does not resolve`);
						largest = Math.max(largest, hit.body.length);
						if (hit.body.length > SECTION_OUTLINE_CHARS + allowance) over.push(`${doc.id} > ${match}`);
					}
					continue;
				}
				largest = Math.max(largest, answer.body.length);
				if (answer.body.length > SECTION_OUTLINE_CHARS + allowance) over.push(`${doc.id} > ${heading}`);
			}
		}
		expect(over).toEqual([]);
		expect(largest).toBeGreaterThan(15_000);
	});

	it("answers a large section with its own text and subsections, and full with all of it", () => {
		const outline = fetchDoc("tool-reference", { section: "Tool reference — AUTHOR surface" });
		if (!outline || "error" in outline) throw new Error("expected the title section");
		expect(outline.outline).toBe(true);
		expect(outline.body.length).toBeLessThan(SECTION_OUTLINE_CHARS);
		expect(outline.body).toContain("- `spellkave_define_behavior`");
		expect(outline.body).not.toContain("| Field |");
		const doc = listAuthoringDocs().find((entry) => entry.id === "tool-reference");
		if (!doc) throw new Error("expected tool-reference");
		const full = fetchDoc("tool-reference", { section: "Tool reference — AUTHOR surface", full: true });
		if (!full || "error" in full) throw new Error("expected the whole section");
		expect(full.body).toBe(extractAuthoringDocSection(doc.body, "Tool reference — AUTHOR surface")?.body);
		expect(full.outline).toBeUndefined();
		const rows = fetchDoc("manifest-format", { section: "Rows" });
		if (!rows || "error" in rows) throw new Error("expected Rows");
		expect(rows.outline).toBe(true);
		expect(rows.body.length).toBeLessThan(SECTION_OUTLINE_CHARS);
	});

	it("prefers an exact heading over an earlier heading that only contains the text", () => {
		const doc = fetchDoc("patterns/offer-vs-resolution-roll", { section: "Solution" });
		if (!doc || "error" in doc) throw new Error("expected the section");
		expect(doc.section).toBe("Solution");
	});

	it("answers an unknown section as before: ok false with the doc's headings", async () => {
		const result = await createDocsTool().execute("id", {
			doc: "onramp",
			section: "this-heading-does-not-exist-zz",
		});
		if (result.details.shape !== "doc" || result.details.doc !== null) {
			throw new Error("expected a refusal");
		}
		expect(result.details.ok).toBe(false);
		if (!("unknown_section" in result.details)) throw new Error("expected a section refusal");
		expect(result.details.unknown_section).toBe("this-heading-does-not-exist-zz");
		expect(result.details.headings.length).toBeGreaterThan(0);
		expect("matches" in result.details).toBe(false);
	});
});

describe("progressive doc exposure — outline / full / excerpt", () => {
	it("defaults tool-reference to a verb index (not nested heading spam)", () => {
		const doc = fetchDoc("tool-reference");
		expect(doc && !("error" in doc)).toBe(true);
		if (doc && !("error" in doc)) {
			expect(doc.outline).toBe(true);
			expect(doc.tools?.length ?? 0).toBeGreaterThan(15);
			expect(doc.tools?.some((tool) => tool.name === "spellkave_define_session")).toBe(true);
			expect(doc.body).toMatch(/\| Tool \| Label \| Summary \|/);
			expect(doc.body).not.toMatch(/^- Example$/m);
			expect(doc.body_chars ?? 0).toBeGreaterThan(50_000);
		}
	});

	it("lists the tool-reference index by contract group", () => {
		const doc = fetchDoc("tool-reference");
		if (!doc || "error" in doc) throw new Error("expected the index");
		const tools = doc.tools ?? [];
		const groups = TOOL_GROUPS.map(({ id }) => id as string);
		expect(tools.map((tool) => tool.name).sort()).toEqual(
			toolContractsForRole("AUTHOR").map((tool) => tool.name).sort(),
		);
		expect(tools.map((tool) => tool.group)).toEqual(
			tools.map((tool) => tool.group).sort((a, b) => groups.indexOf(a ?? "") - groups.indexOf(b ?? "")),
		);
		for (const tool of tools) expect(tool.group).toBe(getToolContract(tool.name).group);
		expect(doc.body).toContain("| Group | Tool | Label | Summary |");
		expect(doc.body).toContain("| `core` | `spellkave_docs` |");
	});

	it("opens one tool page via section / second positional name", () => {
		const doc = fetchDoc("tool-reference", { section: "spellkave_define_session" });
		expect(doc && !("error" in doc)).toBe(true);
		if (doc && !("error" in doc)) {
			expect(doc.section).toMatch(/spellkave_define_session/);
			expect(doc.body).toMatch(/spellkave_define_session/);
			expect(doc.body).toMatch(/Field/);
			expect(doc.body.length).toBeLessThan(20_000);
		}
	});

	it("returns full oversized body only with full: true", () => {
		const doc = fetchDoc("tool-reference", { full: true });
		expect(doc && !("error" in doc)).toBe(true);
		if (doc && !("error" in doc)) {
			expect(doc.outline).toBeUndefined();
			expect(doc.body.length).toBeGreaterThan(50_000);
			expect(doc.oversized).toBe(true);
		}
	});

	it("query hits never embed the tool-reference full body", () => {
		const hits = queryDocs("tool reference", { limit: 5 });
		for (const hit of hits) {
			expect(hit.excerpt.length).toBeLessThanOrEqual(700);
			expect(hit.body).toBe(hit.excerpt);
		}
	});
});

describe("host-supplied docs version evidence and old clients", () => {
	it("keeps ordinary content identical while reporting a known mismatch", () => {
		const offline = fetchDoc("patterns/container-with-loot", { full: true });
		const mismatch = fetchDoc("patterns/container-with-loot", {
			full: true,
			versionEvidence: { server_revision: "server-old", compatibility: "mismatch" },
		});
		expect(offline && "metadata" in offline ? offline.metadata?.compatibility : undefined).toBe(
			"unknown",
		);
		if (!mismatch || "error" in mismatch || !offline || "error" in offline)
			throw new Error("Missing docs");
		expect(mismatch.metadata).toMatchObject({
			compatibility: "mismatch",
			server_revision: "server-old",
		});
		const { metadata: _offlineMetadata, ...oldClientContent } = offline;
		const { metadata: _mismatchMetadata, ...newClientContent } = mismatch;
		expect(newClientContent).toEqual(oldClientContent);
	});
	it("retains unknown versions and ordinary safe lookup failures", () => {
		const doc = fetchDoc("patterns/container-with-loot", {
			section: "Problem",
			versionEvidence: { server_revision: "unknown", compatibility: "compatible" },
		});
		expect(doc && "metadata" in doc ? doc.metadata?.compatibility : undefined).toBe("unknown");
		expect(fetchDoc("/private/world.toml")).toBeUndefined();
		expect(fetchDoc("patterns/container-with-loot", { section: "not-a-section" })).toMatchObject({
			error: "unknown_section",
		});
	});
});

describe("PG-4 additive discovery and refusal provenance", () => {
	it("bounds metadata on actual tool index, hits, full and both refusal envelopes", async () => {
		const tool = createDocsTool();
		const results = await Promise.all(
			[
				{},
				{ query: "container loot" },
				{ doc: "patterns/container-with-loot", full: true },
				{ doc: "no-such-doc" },
				{ doc: "hosted-authoring-guidance", section: "no-such-section" },
			].map((args) => tool.execute("pg4", args)),
		);
		const revision = results[0]!.details.metadata?.corpus_revision;
		expect(revision).toMatch(/^sha256:/);
		for (const result of results) {
			expect(result.details.metadata).toMatchObject({
				corpus_revision: revision,
				compatibility: "unknown",
				server_revision: "unknown",
			});
			expect(result.details.metadata?.supported_surfaces.length).toBeGreaterThan(0);
			expect(result.details.metadata?.links).toBeUndefined();
			expect(JSON.stringify(result.details.metadata).length).toBeLessThan(2000);
		}
		for (const result of [results[0]!, results[1]!, results[3]!]) {
			const details = result.details;
			const rows = "index" in details ? details.index : "hits" in details ? details.hits : [];
			expect(rows.length).toBeGreaterThan(0);
			for (const row of rows) {
				expect(row.metadata).toMatchObject({
					document_id: row.rel,
					corpus_revision: revision,
					content_status: "implemented",
					compatibility: "unknown",
				});
				expect(row.metadata?.links).toBeUndefined();
				expect(JSON.stringify(row.metadata).length).toBeLessThan(2000);
				if ("excerpt" in row) expect(row.body.length).toBeLessThanOrEqual(700);
				else expect(row).not.toHaveProperty("body");
			}
		}
		expect(results[3]!.details).toMatchObject({
			ok: false,
			doc: null,
			unknown_id: "no-such-doc",
			metadata: { document_id: "index" },
		});
		expect(results[4]!.details).toMatchObject({
			ok: false,
			doc: null,
			unknown_section: "no-such-section",
			metadata: {
				document_id: "hosted-authoring-guidance",
				content_status: "planned",
				feature_prerequisites: expect.any(Array),
			},
		});
	});
	it("applies trusted host evidence consistently without changing legacy content", () => {
		for (const args of [
			{},
			{ query: "container loot" },
			{ doc: "unknown" },
			{ doc: "patterns/container-with-loot", section: "unknown" },
		]) {
			const offline = resolveDocsResult(args);
			const known = resolveDocsResult(args, {
				server_revision: "server-old",
				compatibility: "mismatch",
			});
			const stripMetadata = (value: unknown): unknown =>
				Array.isArray(value)
					? value.map(stripMetadata)
					: value && typeof value === "object"
						? Object.fromEntries(
								Object.entries(value)
									.filter(([key]) => key !== "metadata")
									.map(([key, item]) => [key, stripMetadata(item)]),
							)
						: value;
			expect(stripMetadata(known)).toEqual(stripMetadata(offline));
			expect(known.metadata).toMatchObject({
				server_revision: "server-old",
				compatibility: "mismatch",
			});
			for (const row of "index" in known ? known.index : "hits" in known ? known.hits : [])
				expect(row.metadata).toMatchObject({
					server_revision: "server-old",
					compatibility: "mismatch",
				});
		}
	});
});
