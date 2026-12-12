// What one spellkave_docs answer costs a model, counted as the hosts send it
// (`docsEnvelopeChars`). The ceilings hold for today's corpus and for synthetic
// ones far larger: the index degrades to shorter forms and to groups instead of
// failing, and every page stays reachable in a few calls.

import { DOCS_AUDIENCES } from "@spellkave/tool-contracts";
import { findAuthoringDocSection, isSupportedAuthoringDoc, listAuthoringDocSections } from "@spellkave/world-manifest/tooling";
import { describe, expect, it } from "vitest";
import {
	answerDocs,
	DOC_FETCH_ENVELOPE_CHARS,
	DOC_SECTION_CHARS,
	DOCS_ECHO_CHARS,
	DOCS_LIST_ENVELOPE_CHARS,
	DOCS_QUERY_LIMIT_MAX,
	discoverDocs,
	docIndex,
	docSectionNames,
	docsEnvelopeChars,
	docsIndexAnswer,
	type DocsIndexPage,
	docsLine,
	docsPageProblem,
	docsPathBase,
	insertAfter,
	mismatchLine,
	OUTLINE_SECTIONS_CHARS,
	outlineSectionLines,
	sectionPart,
	selectDocsPages,
} from "../authoring";
import { getAuthoringDoc, listAuthoringDocs } from "../docs-corpus";
import { readServerPages, SERVED_PAGE_KINDS } from "../docs-front-matter";

/** Pages an agent opens by id though no index lists them: the texts point at them. */
const REFERENCE_PAGES = ["tool-reference", "manifest-format", "dsl-grammar"];

function lineChars(id: string): number {
	const doc = getAuthoringDoc(id);
	if (!doc) throw new Error(`unknown page ${id}`);
	return docsLine(doc).length + 1 + JSON.stringify(id).length + 1;
}

/** The ids a listing names in its text: the first column after its head lines. */
function listedIds(listing: { text: string; details: { index_form: string; ids: string[] } }): string[] {
	if (listing.details.index_form === "groups") return [];
	const lines = listing.text.split("\n");
	const header = lines.findIndex((line) => line === "id" || line.startsWith("id | "));
	const ids = lines.slice(header + 1).flatMap((line) => line.startsWith("Reference (doc_paths") ? line.split(": ")[1]!.split(", ") : [line.split(" | ")[0]!]);
	expect(ids).toEqual(listing.details.ids);
	return ids;
}

/**
 * Follow every group an index answer names, as a model would with `doc_paths`,
 * and return the call on which each page was listed. Every answer on the way
 * must fit the list ceiling.
 */
function walk(pages: readonly DocsIndexPage[]): Map<string, number> {
	// Each call selects from the whole list, as answerDocs does, not from the parent group.
	const reached = new Map<string, number>();
	const visit = (selection: readonly DocsIndexPage[], base: string, call: number) => {
		const answer = docsIndexAnswer(selection, { base, ...(call > 1 ? { lead: "Docs in x:" } : {}) });
		expect(docsEnvelopeChars(answer), `call ${call} at "${base}"`).toBeLessThanOrEqual(DOCS_LIST_ENVELOPE_CHARS);
		expect(answer.details.total).toBe(selection.length);
		expect(answer.details.index_form, `count form at "${base}"`).not.toBe("count");
		for (const id of listedIds(answer)) if (!reached.has(id)) reached.set(id, call);
		if (answer.details.index_form !== "groups") return;
		expect(call, `still groups after ${call} calls at "${base}"`).toBeLessThan(3);
		const rows = answer.text.split("\n").slice(2);
		(answer.details.groups ?? []).forEach((selector, index) => {
			const next = selectDocsPages(pages, [selector]);
			// The count on the line is what the next call lists.
			expect(rows[index]?.startsWith(`${selector} | ${next.length}`), selector).toBe(true);
			expect(next.length, selector).toBeLessThan(selection.length);
			visit(next, docsPathBase([selector]), call + 1);
		});
	};
	visit(pages, "", 1);
	return reached;
}

const synthetic = (count: number, id: (n: number) => string): DocsIndexPage[] =>
	Array.from({ length: count }, (_, n) => ({
		id: id(n),
		title: `A server topic page about subject ${n + 1}`,
		kind: n % 3 === 0 ? "recipe" : "pattern",
		summary: `What subject ${n + 1} lets an author build, which rows it needs, and how a player sees the result in the world.`,
	}));

/** Today's own pages, then server topic pages as later bindings add them. */
function grown(count: number): DocsIndexPage[] {
	const own = discoverDocs()
		.filter((id) => !id.startsWith("topics/"))
		.map((id) => {
			const doc = getAuthoringDoc(id)!;
			return { id, title: doc.title, kind: doc.kind, summary: doc.summary };
		});
	return [...own, ...synthetic(Math.max(0, count - own.length), (n) => `topics/server-topic-number-${n + 1}`)].slice(0, count);
}

describe("spellkave_docs answer size", () => {
	it.each(DOCS_AUDIENCES)("keeps the %s index and an unknown id within the list ceiling", (audience) => {
		for (const params of [{}, { doc: "no-such-page" }]) {
			const answer = answerDocs(params, undefined, audience);
			expect(docsEnvelopeChars(answer), JSON.stringify(params)).toBeLessThanOrEqual(DOCS_LIST_ENVELOPE_CHARS);
			expect(answer.details).toMatchObject({ total: params.doc ? Math.min(5, discoverDocs(undefined, audience).length) : discoverDocs(undefined, audience).length });
		}
		// Corpus growth may select a shorter index form; all pages stay reachable.
		const pages = docIndex(undefined, audience).map((entry) => ({
			id: entry.rel, title: entry.title, kind: entry.kind, summary: entry.summary,
		}));
		const reached = walk(pages);
		expect([...reached.keys()].sort()).toEqual(discoverDocs(undefined, audience).sort());
	});

	it.each([
		["30 pages", grown(30), 1],
		["100 pages", grown(100), 2],
		["500 pages", grown(500), 3],
		["500 pages in one folder", synthetic(500, (n) => `topics/page-${n}`), 3],
		["500 pages over many folders", synthetic(500, (n) => `area-${n % 97}/page-${n}`), 3],
		["5,000 one-page folders", synthetic(5000, (n) => `folder-${n}/page`), 3],
		["5,000 pages in one folder", synthetic(5000, (n) => `topics/subject-${n}`), 3],
	] as const)("lists every page of %s within the ceiling and the expected calls", (_label, pages, calls) => {
		const reached = walk(pages);
		expect(pages.filter((page) => !reached.has(page.id)).map((page) => page.id)).toEqual([]);
		expect(Math.max(...reached.values())).toBeLessThanOrEqual(calls);
	});

	it("cuts groups at a folder before cutting inside a name, with example titles", () => {
		const pages = [...synthetic(300, (n) => `topics/subject-${n}`), ...synthetic(300, (n) => `rules/rule-${n}`)];
		const answer = docsIndexAnswer(pages);
		expect(answer.details).toMatchObject({ index_form: "groups", groups: ["topics/", "rules/"], total: 600 });
		expect(answer.text).toContain("\ntopics/ | 300 | e.g. A server topic page about subject 1; ");
		const inner = docsIndexAnswer(selectDocsPages(pages, ["topics/"]), { base: "topics/" });
		expect(inner.details.groups?.every((group) => /^topics\/subject-\d*\*$/.test(group))).toBe(true);
	});

	it("degrades through every form as the corpus grows", () => {
		const forms = [30, 50, 80, 140, 200].map(
			(count) => docsIndexAnswer(synthetic(count, (n) => `topics/page-${n}`)).details.index_form,
		);
		expect(forms).toEqual(["full", "short", "titles", "ids", "groups"]);
	});

	it.each([
		["380 ids under a 75-character prefix with 38 next characters", Array.from({ length: 380 }, (_, n) => `${"a".repeat(75)}${"abcdefghijklmnopqrstuvwxyz0123456789-/"[n % 38]}${n}`)],
		["60 ids sharing more than 80 characters", Array.from({ length: 60 }, (_, n) => `${"b".repeat(90)}${n}`)],
		["5,000 ids sharing 'topics/' and 78 characters", Array.from({ length: 5000 }, (_, n) => `topics/${"c".repeat(78)}${n}`)],
		["3,000 CJK ids", Array.from({ length: 3000 }, (_, n) => `主题/页面${"文".repeat(n % 40)}${n}`)],
		["identical ids", Array.from({ length: 400 }, () => "topics/same")],
	])("never exceeds the ceiling or answers a group with itself: %s", (_label, ids) => {
		const pages = ids.map((id) => ({ id, title: "A page", kind: "recipe", summary: "Some summary text." }));
		const started = performance.now();
		const answer = docsIndexAnswer(pages);
		expect(performance.now() - started).toBeLessThan(2000);
		expect(docsEnvelopeChars(answer)).toBeLessThanOrEqual(DOCS_LIST_ENVELOPE_CHARS);
		for (const group of answer.details.groups ?? []) {
			expect(selectDocsPages(pages, [group]).length, group).toBeLessThan(pages.length);
		}
		if (answer.details.index_form === "count") {
			expect(answer.text).toBe(`${pages.length} docs, too many to list or group. Search with query.`);
			expect(answer.details).toEqual({ ids: [], index_form: "count", total: pages.length });
		}
	});

	it("rejects page ids and titles the answers cannot carry", () => {
		const ok = { id: "topics/first-place", title: "Your first place" };
		expect(docsPageProblem(ok, SERVED_PAGE_KINDS)).toBeUndefined();
		for (const bad of [
			{ ...ok, id: "主题/页面" },
			{ ...ok, id: "topics/*" },
			{ ...ok, id: "Topics/First" },
			{ ...ok, id: "topics//x" },
			{ ...ok, id: "recipe" },
			{ ...ok, id: `topics/${"a".repeat(80)}` },
			{ ...ok, title: "t".repeat(121) },
		]) {
			expect(docsPageProblem(bad, SERVED_PAGE_KINDS), JSON.stringify(bad).slice(0, 60)).toBeDefined();
		}
		// The build names the page and the bindings version that shipped it.
		const page = (path: string, title: string) => ({ path, text: `---\ntitle: "${title}"\nsummary: "S."\nkind: recipe\naudience: [author]\n---\n\n# ${title}\n` });
		expect(() => readServerPages([page("topics/Bad_Id.md", "Fine")], "9.9.9")).toThrow(/topics\/Bad_Id\.md \(bindings package 9\.9\.9\): id/);
		expect(() => readServerPages([page("topics/fine.md", "t".repeat(121))], "9.9.9")).toThrow(/title is 121 characters/);
	});

	it("serves only ids the rule accepts, and short titles on every listable page", () => {
		const problems = listAuthoringDocs().flatMap((doc) => {
			// Unverified pages are never listed, so only their ids must hold.
			const title = isSupportedAuthoringDoc(doc) ? doc.title : "";
			const problem = docsPageProblem({ id: doc.id, title }, SERVED_PAGE_KINDS);
			return problem ? [`${doc.id}: ${problem}`] : [];
		});
		expect(problems).toEqual([]);
	});

	it("lists from doc_paths exactly the pages a group of the index counts", () => {
		const index = discoverDocs();
		for (const prefix of ["t", "d", "m", "p", "s", "topics/"]) {
			const selector = prefix.endsWith("/") ? prefix : `${prefix}*`;
			const listed = answerDocs({ doc_paths: [selector] });
			expect((listed.details as { total: number }).total, selector).toBe(index.filter((id) => id.startsWith(prefix)).length);
		}
	});

	it("says how many parts a section has when asked for one past the last", () => {
		const answer = answerDocs({ doc: "manifest-format", section: "Rows (part 99)" });
		expect(answer.details).toMatchObject({ ok: false, error: "unknown_section" });
		expect(answer.text).toMatch(/^Section "Rows" has \d+ parts: pass "Rows \(part 1\)" to "Rows \(part \d+\)", or full:true\.$/);
	});

	it("inserts the worked example without reading replacement patterns from the page", () => {
		const body = "# Page\n\n## Worked example\n\nRun `echo $'x' $& $1`.\n\n## After\n";
		const section = "## Worked example\n\nRun `echo $'x' $& $1`.\n\n";
		expect(insertAfter(body, section, "EXAMPLE")).toBe("# Page\n\n## Worked example\n\nRun `echo $'x' $& $1`.\n\nEXAMPLE\n\n## After\n");
	});

	it("names a heading under two parents of the same name by a longer chain", () => {
		const body = "## One\n\n### Shared\n\n#### Leaf\n\nx\n\n## Two\n\n### Shared\n\n#### Leaf\n\ny\n";
		const names = docSectionNames(body).map(({ name }) => name);
		expect(names).toEqual(["One", "One > Shared", "One > Shared > Leaf", "Two", "Two > Shared", "Two > Shared > Leaf"]);
		for (const name of names) expect(findAuthoringDocSection(body, name).kind, name).toBe("found");
	});

	it("keeps search summaries whatever form the index takes", () => {
		const hits = answerDocs({ query: "place", limit: 10 });
		expect(hits.text.split("\n")[1]).toBe("id | title | kind | summary");
		for (const id of (hits.details as { ids: string[] }).ids) expect(hits.text).toContain(docsLine(getAuthoringDoc(id)!));
	});

	it("keeps the longest possible hit list within the list ceiling", () => {
		// The worst case: the ten longest index lines in one answer.
		const pages = discoverDocs();
		const longest = [...pages].sort((a, b) => lineChars(b) - lineChars(a)).slice(0, DOCS_QUERY_LIMIT_MAX);
		const sample = answerDocs({ query: "x" });
		const worst = docsEnvelopeChars({
			text: `${DOCS_QUERY_LIMIT_MAX} hits for "${"q".repeat(DOCS_ECHO_CHARS)}". Open one with doc "<id>".\nid | title | kind | summary\n${longest.map((id) => docsLine(getAuthoringDoc(id)!)).join("\n")}`,
			details: { ...sample.details, ids: longest },
		});
		expect(worst, `ten longest hit lines: ${longest.join(", ")}`).toBeLessThanOrEqual(DOCS_LIST_ENVELOPE_CHARS);
		const broad = answerDocs({ query: "the a world place action", limit: 50 });
		expect(broad.details).toMatchObject({ shape: "hits" });
		expect((broad.details as { ids: string[] }).ids).toHaveLength(DOCS_QUERY_LIMIT_MAX);
		expect(docsEnvelopeChars(broad)).toBeLessThanOrEqual(worst);
	});

	it("opens every first-place authoring call in one compact section", () => {
		const outline = answerDocs({ doc: "first-place" });
		expect(outline.text).toContain("Build it: all AUTHOR calls");
		const steps = answerDocs({ doc: "first-place", section: "Build it: all AUTHOR calls" });
		expect(steps.details).toMatchObject({ shape: "doc", doc: { section: "Build it: all AUTHOR calls" } });
		expect(steps.text.length).toBeLessThanOrEqual(4000);
		expect(steps.text.match(/"tool":"spellkave_define_bundle"/g)).toHaveLength(1);
		expect(steps.text).toContain('"tool":"spellkave_bind_actor"');
		expect(steps.text).toContain("spellkave_apply_manifest_delta");
		expect(steps.text).toContain("sk tutorial check first-place");
		expect(steps.text).not.toContain("Background and optional next steps");
	});

	it("keeps the default fetch of every page an agent can open within the fetch ceiling", () => {
		const sizes = DOCS_AUDIENCES.flatMap((audience) =>
			[...discoverDocs(undefined, audience), ...(audience === "author" ? REFERENCE_PAGES : [])].map((id) => ({
				id,
				audience,
				chars: docsEnvelopeChars(answerDocs({ doc: id }, undefined, audience)),
			})),
		);
		const over = sizes.filter(({ chars }) => chars > DOC_FETCH_ENVELOPE_CHARS);
		expect(over).toEqual([]);
		const largest = sizes.reduce((max, size) => (size.chars > max.chars ? size : max));
		// Public URLs for package files make this topic the largest default fetch.
		expect(largest).toMatchObject({ id: "topics/first-place", audience: "author" });
	});

	it("counts what the hosts send: UTF-16 units of the MCP result", () => {
		const astral = "😀".repeat(100);
		const answer = { text: astral, details: { shape: "doc" } };
		expect(docsEnvelopeChars(answer)).toBe(
			JSON.stringify({ content: [{ type: "text", text: astral }], structuredContent: answer.details, isError: false }).length,
		);
		expect(docsEnvelopeChars(answer)).toBeGreaterThan(200);
	});

	it("echoes long caller text cut, and never carries it in the details", () => {
		const long = "x".repeat(10_000);
		for (const params of [{ doc: long }, { query: long }, { doc: "first-place", section: long }, { doc_paths: [long] }, { doc_paths: [`${long}/`] }]) {
			const answer = answerDocs(params);
			expect(docsEnvelopeChars(answer), Object.keys(params).join()).toBeLessThanOrEqual(DOCS_LIST_ENVELOPE_CHARS);
			expect(answer.text).not.toContain("x".repeat(DOCS_ECHO_CHARS + 1));
			expect(JSON.stringify(answer.details)).not.toContain("xxxx");
		}
	});

	it("bounds the outline of a page with 300 headings and names every section usably", () => {
		const body = Array.from({ length: 300 }, (_, n) =>
			[`## Chapter ${n}`, "", "Text.", "", `### Detail; part ${n}`, "", "More text.", "", "### Example", "", "Code."].join("\n"),
		).join("\n\n");
		const names = docSectionNames(body);
		const lines = outlineSectionLines(names);
		expect(lines.join("\n").length).toBeLessThanOrEqual(OUTLINE_SECTIONS_CHARS + 120);
		// Deeper headings go first, then the rest is counted.
		expect(lines.some((line) => line.includes("Detail"))).toBe(false);
		expect(lines.at(-1)).toMatch(/^- and \d+ more sections \(deeper headings are left out/);
		// A repeated heading gets its parent; a '; ' inside a heading stays one name.
		expect(names.some(({ name }) => name === "Detail; part 7")).toBe(true);
		expect(names.some(({ name }) => name === "Chapter 7 > Example")).toBe(true);
		for (const { name } of names) expect(findAuthoringDocSection(body, name).kind, name).toBe("found");
	});

	it("names every section of every page so that section accepts the name", () => {
		const unresolved: string[] = [];
		for (const doc of listAuthoringDocs()) {
			if (listAuthoringDocSections(doc.body).length > 400) continue; // tool-reference: covered by its own tests
			for (const { name } of docSectionNames(doc.body)) {
				const answer = answerDocs({ doc: doc.id, section: name });
				if ((answer.details as { ok?: boolean }).ok === false) unresolved.push(`${doc.id}: ${name}`);
			}
		}
		// Known upstream defect: this shipped page's H1 and H2 are identical,
		// so its root heading cannot be selected unambiguously by name.
		expect(unresolved).toEqual(["topics/spell-identity-minimal: One spell, one identity"]);
	});

	it("records the duplicate title heading in the shipped spell identity topic", () => {
		const doc = getAuthoringDoc("topics/spell-identity-minimal")!;
		const heading = "One spell, one identity";
		expect(listAuthoringDocSections(doc.body).filter((section) => section.heading === heading)
			.map((section) => section.level)).toEqual([1, 2]);
		expect(findAuthoringDocSection(doc.body, heading)).toEqual({
			kind: "ambiguous", matches: [heading, `${heading} > ${heading}`],
		});
		expect(findAuthoringDocSection(doc.body, `${heading} > ${heading}`).kind).toBe("found");
	});

	it("cuts long text into parts that keep fences whole and split no character", () => {
		const fenced = ["Intro", "", "~~~toml", ...Array.from({ length: 400 }, (_, n) => `key_${n} = "${"v".repeat(40)}"`), "~~~", "", "    indented code", "Outro"].join("\n");
		const longLine = `${"😀".repeat(5000)}\nend`;
		for (const text of [fenced, longLine]) {
			const first = sectionPart(text, 1, 3000)!;
			const parts = Array.from({ length: first.parts }, (_, n) => sectionPart(text, n + 1, 3000)!);
			for (const part of parts) {
				expect(part.text.length).toBeLessThanOrEqual(3000);
				// No lone surrogate: the text survives a UTF-8 round trip.
				expect(new TextDecoder().decode(new TextEncoder().encode(part.text))).toBe(part.text);
			}
			if (text === fenced) for (const part of parts) expect((part.text.match(/^~~~/gm)?.length ?? 0) % 2).toBe(0);
			expect(parts.at(-1)?.last).toBe(true);
			expect(sectionPart(text, first.parts + 1, 3000)).toBeUndefined();
		}
	});

	it("keeps every section answer of an unverified page, note included, within the section ceiling", () => {
		const over: string[] = [];
		for (const doc of listAuthoringDocs().filter((entry) => entry.publication?.content_status === "unverified")) {
			for (const section of listAuthoringDocSections(doc.body)) {
				const answer = answerDocs({ doc: doc.id, section: section.heading });
				if (answer.text.length > DOC_SECTION_CHARS) over.push(`${doc.id}: ${section.heading}`);
			}
		}
		expect(over).toEqual([]);
	});

	it("says a version mismatch once, in the text, and nothing on unknown", () => {
		const evidence = { server_revision: "server-old", compatibility: "mismatch" } as const;
		for (const params of [{}, { query: "place" }, { doc: "first-place" }, { doc: "no-such-doc" }, { doc: "first-place", section: "nope" }]) {
			const known = answerDocs(params, evidence);
			const line = mismatchLine(known.details.metadata)!;
			expect(line, JSON.stringify(params)).toContain("server-old");
			expect(known.text.split("\n").filter((text) => text === line)).toHaveLength(1);
			expect(answerDocs(params).text).not.toContain("Version mismatch");
		}
	});

	it("sends nothing twice: the details hold selectors and facts, never the text", () => {
		const textKeys = ["title", "summary", "body", "headings", "excerpt", "toml", "walkthrough", "unknown_id", "unknown_section", "doc_id", "hint", "tools"];
		const keys = (value: unknown): string[] =>
			Array.isArray(value)
				? value.flatMap(keys)
				: value && typeof value === "object"
					? Object.entries(value).flatMap(([key, item]) => [key, ...keys(item)])
					: [];
		for (const params of [
			{},
			{ query: "place" },
			{ doc: "first-place" },
			{ doc: "authored-dark-cave" },
			{ doc: "authored-dark-cave", section: "Worked example" },
			{ doc: "authored-dark-cave", full: true },
			{ doc: "no-such-doc" },
			{ doc: "tool-reference", section: "Example 1" },
			{ doc_paths: ["patterns/"] },
		]) {
			const { text, details } = answerDocs(params);
			expect(keys(details).filter((key) => textKeys.includes(key)), JSON.stringify(params)).toEqual([]);
			for (const id of (details as { ids?: string[] }).ids ?? []) expect(text).toContain(id);
		}
	});

	it("groups reference ids compactly and lists the group by kind", () => {
		const ids = ["dsl-grammar", "manifest-format", "privileges", "tool-reference"];
		const index = answerDocs({});
		expect(index.text).toContain(`Reference (doc_paths ["reference"]): ${ids.join(", ")}`);
		expect(index.text).not.toContain("manifest-format | ");
		const group = answerDocs({ doc_paths: ["reference"] });
		expect(group.details).toMatchObject({ ids, total: 4 });
		for (const id of ids) expect(group.text).toContain(`${id} | `);
	});

	it("lists a reference page by name, and names the nearest for an unknown folder", () => {
		expect(answerDocs({ doc_paths: ["dsl-grammar"] }).details).toMatchObject({ ids: ["dsl-grammar"], total: 1 });
		const missing = answerDocs({ doc_paths: ["patern/"] });
		expect(missing.text).toMatch(/^No docs in patern\/\. Nearest: patterns\//);
	});
});
