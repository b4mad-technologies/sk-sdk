// embedded-manifest: {"category": "exact_text_oracle", "rationale": "include-root rendering assertions pin the exact row-free migration manifest boundary"}
// Offline regression for the companion authoring facet (co-evolution-live-agents §4).
//
// The load-bearing property: the Author's reference doc set comes from the
// packaged @spellkave/world-manifest corpus, not from filesystem globbing.

import { selectDocsPages } from "../docs-answer";
import { getToolContract, TOOL_GROUPS, toolContractsForRole } from "@spellkave/tool-contracts";
import { describe, expect, it } from "vitest";
import {
	AUTHORING_FACET_STEPS,
	answerDocs,
	createDocsTool,
	DOCS_TOOL,
	discoverDocs,
	docIndex,
	fetchDoc as fetchDocAnswer,
	loadAuthoringDocs,
	queryDocs,
	renderManifestIncludeRoot,
	DOC_SECTION_CHARS,
	mismatchLine,
	resolveDocsResult,
} from "../authoring";
import { extractAuthoringDocSection, listAuthoringDocSections } from "@spellkave/world-manifest/tooling";
import { authoringDocMetadata, isServerAuthoringDoc, listAuthoringDocs } from "../docs-corpus";

/** A page answer as one flat record: its details, with the text it carries as `body`. */
function fetchDoc(...args: Parameters<typeof fetchDocAnswer>) {
	const answer = fetchDocAnswer(...args);
	return answer === undefined || "error" in answer ? answer : { ...answer.details, body: answer.text };
}

describe("unverified corpus publication", () => {
	it("includes unverified pages in discovery and search", () => {
		const unverified = listAuthoringDocs().filter((doc) => doc.publication?.content_status === "unverified" && !isServerAuthoringDoc(doc.id) && doc.id !== "privileges");
		expect(unverified.length).toBeGreaterThan(0);
		for (const doc of unverified) {
			expect(discoverDocs()).toContain(doc.id);
			expect(docIndex().some((entry) => entry.rel === doc.id)).toBe(true);
			expect(queryDocs(doc.id, { limit: 10000, docPaths: [doc.id] }).some((hit) => hit.rel === doc.id)).toBe(true);
			if (doc.kind !== "reference") expect(loadAuthoringDocs()).toContain(`===== ${doc.id} =====`);
		}
		// Packaged client pages keep their real verdict and label too.
		for (const doc of listAuthoringDocs().filter((entry) => isServerAuthoringDoc(entry.id) && entry.quality === "unverified")) {
			expect(discoverDocs()).toContain(doc.id);
			expect(docIndex().find((entry) => entry.rel === doc.id)?.metadata?.quality).toBe("unverified");
			expect(queryDocs(doc.id, { docPaths: [doc.id] }).map((hit) => hit.rel)).toContain(doc.id);
			expect(answerDocs({ query: doc.id, doc_paths: [doc.id] }).text).toContain(" | unverified");
		}
		expect(queryDocs("first place")[0]?.rel).toBe("first-place");
	});
	it.each([
		["hosted-authoring-guidance", "planned"],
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
	it("bounds and deduplicates page links, and leaves them out of fetched pages", () => {
		const full = authoringDocMetadata("patterns");
		expect(full?.links?.length).toBeLessThanOrEqual(16);
		expect(new TextEncoder().encode(JSON.stringify(full?.links)).length).toBeLessThanOrEqual(2000);
		expect(full?.links_total).toBeGreaterThan(full?.links?.length ?? 0);
		expect(full?.links_truncated).toBe(true);
		expect(full?.links_hint).toContain("section");
		expect(new Set(full?.links?.map((link) => link.href)).size).toBe(full?.links?.length);
		// A fetched page carries its links in its text, not again in the metadata.
		for (const options of [{ full: true }, { outline: true }, { section: "Problem" }]) {
			const answer = fetchDoc("patterns/container-with-loot", options);
			if (!answer || "error" in answer) throw new Error("expected the page");
			expect(answer.metadata?.links).toBeUndefined();
		}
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
		expect(missing.details).toMatchObject({ ok: false, error: "unknown_doc" });
		const section = await tool.execute("section", {
			doc: "patterns/container-with-loot",
			section: "missing",
		});
		expect(section.details).toMatchObject({ ok: false, error: "unknown_section" });
	});
});

describe("discoverDocs — packaged corpus ids for the Author", () => {
	const docs = discoverDocs();

	it("finds guide and reference ids", () => {
		expect(docs).toContain("first-place");
		expect(docs).toContain("dm-oversight");
		for (const id of ["dsl-grammar", "manifest-format", "tool-reference"]) {
			expect(docs).toContain(id);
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
		const order = ["Start here", "Recipes", "Guides", "Patterns", "Troubleshooting", "Worked examples", "Reference", "Changelog"];
		const topics = [...new Set(docIndex().map((entry) => entry.topic))];
		expect(topics.every((topic) => order.includes(topic))).toBe(true);
		expect(topics).toEqual(order.filter((topic) => topics.includes(topic)));
		expect(topics[0]).toBe("Start here");
		expect(docIndex().slice(0, 6).map(page => page.rel)).toEqual(["first-life", "first-meal", "currents", "food-particles", "sensing", "harm-and-shelter"]);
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
	it("ignores stop words and matches words and page kinds", () => {
		expect(queryDocs("the")).toEqual([]);
		expect(queryDocs("how do I author a spell?")).toEqual(queryDocs("author spell"));
		expect(queryDocs("tutorial", { limit: 1000 }).map((hit) => hit.rel)).toContain("first-world");
		const substringOnly = listAuthoringDocs().filter((doc) => discoverDocs().includes(doc.id) &&
			`${doc.id} ${doc.title} ${doc.tags.join(" ")} ${doc.summary} ${doc.body}`.toLowerCase().includes("door") &&
			!/(^|[^a-z0-9])door([^a-z0-9]|$)/i.test(`${doc.id} ${doc.title} ${doc.tags.join(" ")} ${doc.summary} ${doc.body}`));
		expect(substringOnly.length).toBeGreaterThan(0);
		expect(queryDocs("door", { docPaths: substringOnly.map((doc) => doc.id) })).toEqual([]);
		expect(queryDocs("spell")).toHaveLength(5);
		expect(queryDocs("action_verb")).toEqual(queryDocs("action-verb"));
	});

	it("a known query surfaces the expected packaged doc among hits", () => {
		const hits = queryDocs("dm oversight", { limit: 5 });
		expect(hits[0]?.rel).toBe("dm-oversight");
	});

	// Progressive exposure: a hit carries the page summary, never body text.
	it("returns the summary, not body text", () => {
		const hit = queryDocs("dm oversight", { limit: 1 })[0];
		expect(hit?.summary.length ?? 0).toBeGreaterThan(0);
		expect(hit).not.toHaveProperty("body");
		expect(hit?.body_chars ?? 0).toBeGreaterThan(hit?.summary.length ?? 0);
	});

	it("ranks a title or tag match above a body mention", () => {
		const hits = queryDocs("oversight", { limit: 50 });
		const first = hits[0];
		expect(first && `${first.rel} ${first.title}`.toLowerCase()).toContain("oversight");
		expect(queryDocs("manifest format").some((hit) => hit.rel === "manifest-format")).toBe(true);
	});

	it("keeps the synthetic onramp id directly accessible while unverified", () => {
		expect(queryDocs("modding onramp").some((hit) => hit.rel === "onramp")).toBe(true);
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

	it("searches references by id, title and tags only, including the reference kind selector", () => {
		const ids = ["manifest-format", "dsl-grammar", "tool-reference", "privileges"];
		for (const id of ids) {
			expect(queryDocs(id, { docPaths: ["reference"] }).map((hit) => hit.rel)).toContain(id);
		}
		expect(queryDocs("grammar").map((hit) => hit.rel)).toContain("dsl-grammar");
		expect(queryDocs("elevation", { docPaths: ["reference"] }).map((hit) => hit.rel)).toContain("privileges");
		for (const doc of listAuthoringDocs().filter((doc) => ids.includes(doc.id))) {
			const metadata = `${doc.id} ${doc.title} ${doc.tags.join(" ")}`.toLowerCase();
			const bodyWord = doc.body.toLowerCase().match(/[a-z]{6,}/g)?.find((word) => !metadata.includes(word));
			expect(bodyWord).toBeDefined();
			expect(queryDocs(bodyWord!, { docPaths: [doc.id] })).toEqual([]);
		}
	});

	it("matches doc_paths by exact id, or by folder when the path ends in '/'", () => {
		const rels = (docPaths: string[]) => queryDocs("place", { docPaths, limit: 1000 }).map((hit) => hit.rel);
		expect(rels(["first-place"])).toEqual(["first-place"]);
		const topics = rels(["topics/"]);
		expect(topics).toContain("topics/first-place");
		expect(topics).toEqual(queryDocs("place", { limit: 1000 })
			.map((hit) => hit.rel).filter((id) => id.startsWith("topics/")));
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
			for (const id of result.details.ids) expect(discovered.has(id)).toBe(true);
		}
	});

	it("without a query, returns the bounded index (shape: 'index')", async () => {
		const tool = createDocsTool();
		expect(tool.name).toBe(DOCS_TOOL);
		const result = await tool.execute("id", {});
		expect(result.details.shape).toBe("index");
		if (result.details.shape === "index") {
			const named = new Set([...result.details.ids, ...selectDocsPages(listAuthoringDocs(), result.details.groups ?? []).map((doc) => doc.id)]);
			for (const doc of listAuthoringDocs().filter((doc) => ["tested", "origin"].includes(doc.quality ?? "")))
				expect(named.has(doc.id), doc.id).toBe(true);
			// The text carries page or group lines; details carry their selectors.
			const text = result.content[0]?.type === "text" ? result.content[0].text : "";
			for (const id of result.details.ids) expect(text).toContain(id);
		}
	});

	it("a query returns summary hits, not full prose bodies", async () => {
		const tool = createDocsTool();
		const result = await tool.execute("id", { query: "dm oversight" });
		expect(result.details.shape).toBe("hits");
		const text = result.content[0]?.type === "text" ? result.content[0].text : "";
		expect(text).toContain("dm-oversight | ");
		expect(text.length).toBeLessThan(2000);
	});

	// --- The `doc` shape (#1983): what retired `spellkave-author examples show`. ---

	it("opens a page's worked manifest as section 'Worked example', and with full", async () => {
		const tool = createDocsTool();
		const text = (result: { content: Array<{ type: string; text?: string }> }) => result.content[0]?.text ?? "";
		const page = await tool.execute("id", { doc: "dm-oversight" });
		if (page.details.shape !== "doc" || page.details.doc === null) throw new Error("no doc");
		expect(page.details.doc).toMatchObject({ rel: "dm-oversight", has_example: true });
		expect(text(page)).not.toContain("schema_version");
		expect(text(page)).toContain(`with the worked example (${page.details.doc.example_chars} chars, also section "Worked example")`);
		// The payload a caller can ACT on: walkthrough, manifest, expected diagnostics.
		const example = await tool.execute("id", { doc: "dm-oversight", section: "Worked example" });
		expect(text(example)).toContain("schema_version");
		if (example.details.shape !== "doc" || example.details.doc === null) throw new Error("no example");
		// This manifest is longer than one section answer: it comes cut, with its whole size.
		expect(example.details.doc).toMatchObject({ section: "Worked example", truncated: true, section_chars: page.details.doc.example_chars });
		const full = await tool.execute("id", { doc: "dm-oversight", full: true });
		expect(text(full)).toContain("## Worked example");
		expect(text(full)).toContain("schema_version");
	});

	it("browse and search advertise a copyable example without carrying it", async () => {
		const tool = createDocsTool();
		const index = await tool.execute("id", {});
		const hits = await tool.execute("id", { query: "dm hidden region" });

		// Neither carries a manifest; the fetch of one page says whether it has one.
		for (const result of [index, hits]) {
			expect(JSON.stringify(result)).not.toContain("schema_version");
			expect(JSON.stringify(result.details)).not.toContain("has_example");
		}
	});

	it("reports an unknown doc id with at most five nearest ids", async () => {
		const tool = createDocsTool();
		const result = await tool.execute("id", { doc: "no-such-doc" });

		if (result.details.shape !== "doc") throw new Error("not the doc shape");
		expect(result.details.doc).toBeNull();
		// Both halves matter: helpful (here are the ids) AND honest (this missed),
		// so a shell caller gating on the exit code still sees a failure.
		if (result.details.doc !== null) throw new Error("expected a miss");
		expect(result.details.ok).toBe(false);
		if (!("error" in result.details) || result.details.error !== "unknown_doc") throw new Error("expected unknown_doc");
		expect(result.details.ids).toHaveLength(5);
		expect(result.details.index_form).toBe("ids");
		expect(result.content[0]?.type === "text" && result.content[0].text).toMatch(/^Unknown doc "no-such-doc"\. Nearest: .*\nCall without doc or query/);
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
			const full = fetchDoc("onramp", { full: true });
			const fullLen = full && !("error" in full) ? full.body.length : 0;
			expect(doc.body.length).toBeLessThan(fullLen);
			expect(doc.section).toBeTruthy();
		}
	});

	it("fails clearly on an unknown section without returning the full body", () => {
		const doc = fetchDoc("onramp", { section: "this-heading-does-not-exist-zz" });
		expect(doc && "error" in doc && doc.error === "unknown_section").toBe(true);
	});

	it("returns a tool's whole tool-reference entry with full: nested tables and every example", () => {
		const doc = fetchDoc("tool-reference", { section: "spellkave_define_behavior", full: true });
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
		expect(doc.body.length).toBeGreaterThan(DOC_SECTION_CHARS);
		expect(doc.truncated).toBeUndefined();
		// Without full the same entry comes cut at a line break, with its size.
		const cut = fetchDoc("tool-reference", { section: "spellkave_define_behavior" });
		if (!cut || "error" in cut) throw new Error("expected the tool entry");
		expect(cut).toMatchObject({ truncated: true, section_chars: doc.body.length });
		// The note comes first: which part, how to get the next one, and full.
		const [note, ...rest] = cut.body.split("\n\n");
		expect(note).toMatch(
			new RegExp(`^_Part 1 of \\d+ of section ".*spellkave_define_behavior.*" \\(${doc.body.length} chars\\); next: section ".*\\(part 2\\)"; full:true gives all of it`),
		);
		expect(full.body.slice(start, end).startsWith(rest.join("\n\n").replace(/\n```$/, ""))).toBe(true);
	});

	it("keeps every tool's entry within 20,000 characters", () => {
		// The largest entries are the nested tools spellkave_define_behavior (about 18,000)
		// and spellkave_define_action_verb (about 16,300); executed example results are
		// cut at 4,000 characters by the page generator.
		const oversized = toolContractsForRole("AUTHOR").flatMap((tool) => {
			const entry = fetchDoc("tool-reference", { section: tool.name, full: true });
			if (!entry || "error" in entry) throw new Error(`expected the entry of ${tool.name}`);
			return entry.body.length > 20_000 ? [`${tool.name}: ${entry.body.length}`] : [];
		});
		expect(oversized).toEqual([]);
		const docs = fetchDoc("tool-reference", { section: "spellkave_docs", full: true });
		if (!docs || "error" in docs) throw new Error("expected the docs entry");
		// The docs answer is small enough now that its executed example is shown whole.
		expect(docs.body).not.toMatch(/^Result shortened: /m);
	});

	it("stops a tool's entry before the next tool", async () => {
		const result = await createDocsTool().execute("id", {
			doc: "tool-reference",
			section: "spellkave_query",
			full: true,
		});
		if (result.details.shape !== "doc" || result.details.doc === null) {
			throw new Error("expected the tool entry");
		}
		const body = result.content[0]?.type === "text" ? result.content[0].text : "";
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
		if (!("matches" in result.details)) throw new Error("expected a section refusal");
		expect(result.details.matches).toEqual([
			"`spellkave_place` > Example 1",
			"`spellkave_define_behavior` > Example 1",
			"`spellkave_define_action_verb` > Example 1",
			"`spellkave_write_rows` > Example 1",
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
			bodies.add(result.content[0]?.type === "text" ? result.content[0].text : "");
		}
		expect(bodies.size).toBe(4);
		const place = await tool.execute("id", { doc: "tool-reference", section: "spellkave_place>example 2" });
		if (place.details.shape !== "doc" || place.details.doc === null) throw new Error("expected the example");
		expect(place.content[0]?.type === "text" && place.content[0].text).toContain('"entity_key": "aoe_blast/lever"');
	});

	it("bounds every section answer in the corpus unless full is set", () => {
		// The cut text and its closing line fit the bound; only an unverified note adds to it.
		const allowance = 100;
		const over: string[] = [];
		let largest = { id: "", heading: "", chars: 0 };
		const check = (id: string, heading: string, answer: ReturnType<typeof fetchDoc>) => {
			if (!answer || "error" in answer) throw new Error(`${id}: ${heading} does not resolve`);
			const whole = answer.section_chars ?? answer.body.length;
			if (whole > largest.chars) largest = { id, heading, chars: whole };
			if (answer.body.length > DOC_SECTION_CHARS + allowance) over.push(`${id} > ${heading}: ${answer.body.length}`);
		};
		for (const doc of listAuthoringDocs()) {
			const headings = new Set(listAuthoringDocSections(doc.body).map((s) => s.heading));
			if (doc.toml !== undefined) check(doc.id, "Worked example", fetchDoc(doc.id, { section: "Worked example" }));
			for (const heading of headings) {
				if (heading === "") continue;
				const answer = fetchDoc(doc.id, { section: heading });
				if (answer && "error" in answer) {
					for (const match of answer.matches ?? []) check(doc.id, match, fetchDoc(doc.id, { section: match }));
					continue;
				}
				check(doc.id, heading, answer);
			}
		}
		expect(over).toEqual([]);
		// The largest section today is the title section of tool-reference.
		expect(largest).toMatchObject({ id: "tool-reference" });
		expect(largest.chars).toBeGreaterThan(50_000);
	});

	it("cuts a large section at a line break unless full is set", () => {
		const cut = fetchDoc("manifest-format", { section: "Rows" });
		if (!cut || "error" in cut) throw new Error("expected Rows");
		expect(cut.truncated).toBe(true);
		expect(cut.section_chars).toBeGreaterThan(DOC_SECTION_CHARS);
		expect(cut.body.length).toBeLessThanOrEqual(DOC_SECTION_CHARS);
		expect(cut.body).toMatch(/^_Part 1 of \d+ of section "Rows" .*; next: section "Rows \(part 2\)"; full:true gives all of it; or open a subsection: "/);
		// The next part continues where the first stopped; the last says so by naming no next part.
		const second = fetchDoc("manifest-format", { section: "Rows (part 2)" });
		if (!second || "error" in second) throw new Error("expected part 2");
		expect(second).toMatchObject({ truncated: true, part: 2 });
		const last = fetchDoc("manifest-format", { section: `Rows (part ${second.parts})` });
		if (!last || "error" in last) throw new Error("expected the last part");
		expect(last.body).not.toContain("; next: section");
		expect(fetchDoc("manifest-format", { section: `Rows (part ${(second.parts ?? 0) + 1})` })).toMatchObject({ error: "unknown_section" });
		const doc = listAuthoringDocs().find((entry) => entry.id === "manifest-format");
		if (!doc) throw new Error("expected manifest-format");
		const full = fetchDoc("manifest-format", { section: "Rows", full: true });
		if (!full || "error" in full) throw new Error("expected the whole section");
		expect(full.body).toBe(extractAuthoringDocSection(doc.body, "Rows")?.body);
		expect(full.truncated).toBeUndefined();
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
		expect(result.details).toMatchObject({ error: "unknown_section" });
		expect("matches" in result.details).toBe(false);
		// The sections to choose from are in the text, once, one name per line.
		expect(result.content[0]?.type === "text" && result.content[0].text).toMatch(/^No section "this-heading-does-not-exist-zz" in onramp; pass one of:\n- /);
	});
});

describe("progressive doc exposure — outline / full / excerpt", () => {
	it("defaults tool-reference to its verb names by group (not nested heading spam)", () => {
		const doc = fetchDoc("tool-reference");
		if (!doc || "error" in doc) throw new Error("expected the index");
		expect(doc.outline).toBe(true);
		expect(doc.body).toContain("spellkave_define_session");
		expect(doc.body).not.toMatch(/^- Example$/m);
		expect(doc.body_chars ?? 0).toBeGreaterThan(50_000);
	});

	it("lists every AUTHOR tool once, under its contract group, in group order", () => {
		const doc = fetchDoc("tool-reference");
		if (!doc || "error" in doc) throw new Error("expected the index");
		const groups = doc.body.split("\n").flatMap((line) => {
			const match = /^- ([a-z-]+) \([^)]*\): (.+)$/.exec(line);
			return match ? [{ group: match[1]!, tools: match[2]!.split(", ") }] : [];
		});
		const order = TOOL_GROUPS.map(({ id }) => id as string);
		expect(groups.map(({ group }) => group)).toEqual(order.filter((id) => groups.some((g) => g.group === id)));
		expect(groups.flatMap(({ tools }) => tools).sort()).toEqual(
			toolContractsForRole("AUTHOR").map((tool) => tool.name).sort(),
		);
		for (const { group, tools } of groups) for (const tool of tools) expect(getToolContract(tool).group).toBe(group);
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
		}
	});

	it("query hits never embed the tool-reference full body", () => {
		const hits = queryDocs("tool reference", { limit: 5 });
		for (const hit of hits) {
			expect(hit.summary.length).toBeLessThanOrEqual(700);
			expect(hit).not.toHaveProperty("body");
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
		const { metadata: _offlineMetadata, body: oldBody, ...oldClientContent } = offline;
		const { metadata: _mismatchMetadata, body: newBody, ...newClientContent } = mismatch;
		expect(newClientContent).toEqual(oldClientContent);
		// The text says it once, first, for a client that shows the model only the text.
		expect(newBody).toBe(`${mismatchLine(mismatch.metadata)}\n\n${oldBody}`);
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
		// Index, hits and an unknown id carry selectors only: no per-page metadata or text.
		for (const result of [results[0]!, results[1]!, results[3]!]) {
			const details = result.details as { ids?: string[]; groups?: string[] };
			expect((details.ids?.length ?? 0) + (details.groups?.length ?? 0)).toBeGreaterThan(0);
			const expectedKeys = result === results[3]
				? ["doc", "error", "ids", "index_form", "metadata", "ok", "shape", "total"]
				: result === results[0]
					? ["ids", "index_form", "metadata", "shape", "total"]
					: ["ids", "metadata", "shape"];
			if (details.groups) expectedKeys.push("groups");
			expect(Object.keys(result.details).sort()).toEqual(expectedKeys.sort());
		}
		expect(results[3]!.details).toMatchObject({
			ok: false,
			doc: null,
			error: "unknown_doc",
			metadata: { document_id: "index" },
		});
		expect(results[4]!.details).toMatchObject({
			ok: false,
			doc: null,
			error: "unknown_section",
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
									// The mismatch line takes room, so a full index may become a shorter form.
									.filter(([key]) => key !== "metadata" && key !== "index_form")
									.map(([key, item]) => [key, stripMetadata(item)]),
							)
						: value;
			expect(stripMetadata(known)).toEqual(stripMetadata(offline));
			expect(known.metadata).toMatchObject({
				server_revision: "server-old",
				compatibility: "mismatch",
			});
		}
	});
});
