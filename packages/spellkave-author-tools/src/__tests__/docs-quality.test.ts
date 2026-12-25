import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";
import { DOCS_PAGES } from "../docs-pages.generated";
import { authoringDocMetadata, getAuthoringDoc, listAuthoringDocs, queryAuthoringDocs } from "../docs-corpus";
import { answerDocs } from "../authoring";
import { docsIndexAnswer, docsLine, selectDocsPages, docsEnvelopeChars, DOCS_LIST_ENVELOPE_CHARS } from "../docs-answer";
import { servedDoc } from "../docs-served";
import type { DocsPageRecord } from "../docs-front-matter";

const record: DocsPageRecord = {
	id: "probe", source: "sdk", source_path: "docs/probe.md", body: "# Probe",
	meta: { title: "Probe", summary: "Summary", kind: "guide", tags: [], audience: ["author"] },
};

const git = promisify(execFile);

describe("one quality verdict and its evidence", () => {
	it("honors every server verdict even when the SDK has manifest evidence", () => {
		for (const quality of ["tested", "origin", "unverified", "historical", "planned"] as const) {
			const doc = servedDoc({ ...record, source: "server", toml: "", meta: { ...record.meta, quality } }, new Set(["probe"]));
			expect(doc.quality).toBe(quality);
			expect(doc.quality_evidence).toEqual(["package front matter"]);
			expect(doc.publication?.content_status ?? "implemented").toBe(["tested", "origin"].includes(quality) ? "implemented" : quality);
		}
	});
	it("carries a server page's subsystem onto the served page", () => {
		const server = { ...record, source: "server" as const, meta: { ...record.meta, system: "Actions and outcomes" } };
		expect(servedDoc(server, new Set()).system).toBe("Actions and outcomes");
		expect(servedDoc(record, new Set())).not.toHaveProperty("system");
	});
	it("derives SDK quality from test evidence, origin and publication facts", () => {
		expect(servedDoc(record, new Set()).quality).toBe("unverified");
		expect(servedDoc(record, new Set(["probe"])).quality).toBe("origin");
		expect(servedDoc({ ...record, id: "first-world" }, new Set())).toMatchObject({ quality: "tested", quality_evidence: [expect.stringContaining("tutorial-check.test.ts")] });
		expect(servedDoc({ ...record, expectedDiagnostics: [] }, new Set()).quality).toBe("tested");
		for (const content_status of ["planned", "historical"] as const)
			expect(servedDoc({ ...record, expectedDiagnostics: [], meta: { ...record.meta, content_status } }, new Set()).quality).toBe(content_status);
	});
	it("ships derived facts on every opened page and stores SDK commit dates in the prepared corpus", async () => {
		const sdkPages = DOCS_PAGES.filter((page) => page.source === "sdk");
		const dates = new Map<string, string>();
		// Keep the independent per-path history query (including Git's merge
		// simplification), but overlap a bounded number of process waits.
		for (let start = 0; start < sdkPages.length; start += 4) {
			await Promise.all(sdkPages.slice(start, start + 4).map(async (page) => {
				const { stdout } = await git("git", ["log", "-1", "--format=%cI", "--", page.source_path], { cwd: new URL("../../../..", import.meta.url), encoding: "utf8" });
				// The corpus stores the commit time in UTC, the day the page-history check compares.
				dates.set(page.source_path, new Date(stdout.trim()).toISOString());
			}));
		}
		for (const page of DOCS_PAGES) {
			const metadata = authoringDocMetadata(page.id)!;
			expect(metadata.quality).toBe(getAuthoringDoc(page.id)?.quality);
			expect(metadata.provenance).toMatchObject({ package: expect.any(String), version: expect.any(String), path: expect.any(String) });
			expect(metadata.provenance?.version).not.toBe("unknown");
			expect(metadata.provenance?.path).not.toMatch(/^\/|^packages\//);
			if (page.source === "sdk") {
				const expected = dates.get(page.source_path);
				expect(page.updated).toBe(expected);
				expect(metadata.updated).toBe(expected);
			} else if (page.meta.updated) expect(metadata.updated).toBe(page.meta.updated);
			else expect(metadata.updated).toBeUndefined();
		}
		expect(listAuthoringDocs().length).toBe(DOCS_PAGES.length);
	});
	it("labels only unverified, historical and planned list entries with one word", () => {
		const page = { id: "probe", title: "Probe", kind: "guide", summary: "Summary" };
		for (const quality of ["tested", "origin", "unverified", "historical", "planned"] as const) {
			const row = docsLine({ ...page, quality });
			const suffix = ["tested", "origin"].includes(quality) ? "" : ` | ${quality}`;
			expect(row).toBe(`probe | Probe | guide | Summary${suffix}`);
			expect(docsIndexAnswer([{ ...page, quality }], { listMembers: true }).text).toContain(row);
		}
	});
});

it("finds the door pattern and labels hits with the metadata quality word", () => {
	const hits = answerDocs({ query: "door" });
	expect(hits.details).toMatchObject({ ids: expect.arrayContaining(["patterns/operable-door"]) });
	for (const id of (hits.details as { ids: string[] }).ids) {
		const quality = authoringDocMetadata(id)!.quality;
		if (quality !== "tested" && quality !== "origin")
			expect(hits.text.split("\n").find((line) => line.startsWith(`${id} | `))).toEqual(expect.stringContaining(` | ${quality}`));
	}
});

it("orders equal-score hits with verified pages first", () => {
	const hits = queryAuthoringDocs("world place action", 10000);
	const tied = hits.filter((hit) => hits.some((other) => other.score === hit.score && other.item.quality !== hit.item.quality));
	expect(tied.some((hit) => hit.item.quality === "unverified")).toBe(true);
	for (let i = 1; i < hits.length; i++) {
		const previous = hits[i - 1]!;
		const current = hits[i]!;
		if (previous.score === current.score && previous.item.quality === "unverified")
			expect(current.item.quality).toBe("unverified");
	}
});

it("groups non-verified pages by directory and quality and lists members with existing selectors", () => {
	const index = answerDocs({});
	const patterns = listAuthoringDocs().filter((doc) => doc.id.startsWith("patterns/") && doc.quality === "unverified");
	expect(patterns.length).toBeGreaterThan(0);
	expect(index.text).toContain(`patterns/ | ${patterns.length} | unverified`);
	expect(index.text).toContain("List group members with doc_paths");
	expect(docsEnvelopeChars(index)).toBeLessThanOrEqual(DOCS_LIST_ENVELOPE_CHARS);
	const details = index.details as { ids: string[]; groups?: string[] };
	const named = new Set([...details.ids, ...selectDocsPages(listAuthoringDocs(), details.groups ?? []).map((doc) => doc.id)]);
	for (const doc of listAuthoringDocs().filter((doc) => ["tested", "origin"].includes(doc.quality ?? ""))) {
		expect(named.has(doc.id), doc.id).toBe(true);
		if (details.ids.includes(doc.id)) expect(index.text.split("\n").some((line) => line.startsWith(`${doc.id} | `))).toBe(true);
	}
	const selected = answerDocs({ doc_paths: ["patterns/"] });
	expect((selected.details as { ids: string[] }).ids).toEqual(expect.arrayContaining(patterns.map((doc) => doc.id)));
});

it("serves no scheduled removal warning on unverified pages", () => {
	for (const doc of listAuthoringDocs().filter((doc) => doc.quality === "unverified")) {
		const answer = answerDocs({ doc: doc.id });
		expect(answer.text).not.toMatch(/(?:delet|remov)\w* (?:by|after|on) \d{4}-\d{2}-\d{2}/i);
	}
});

it("groups distinct quality words separately in the same directory", () => {
	const page = { title: "Probe", kind: "guide", summary: "Summary" };
	const answer = docsIndexAnswer([
		{ ...page, id: "patterns/a", quality: "unverified" },
		{ ...page, id: "patterns/b", quality: "planned" },
		{ ...page, id: "patterns/c", quality: "unverified" },
	]);
	expect(answer.text).toContain("patterns/ | 2 | unverified");
	expect(answer.text).toContain("patterns/ | 1 | planned");
});

it("keeps excessive directory/quality groups inside the envelope", () => {
	const pages = Array.from({ length: 5000 }, (_, n) => ({
		id: `area-${n}/probe`, title: "Probe", kind: "guide", summary: "Summary", quality: "unverified" as const,
	}));
	const answer = docsIndexAnswer(pages);
	expect(docsEnvelopeChars(answer)).toBeLessThanOrEqual(DOCS_LIST_ENVELOPE_CHARS);
	expect(answer.details.total).toBe(5000);
});
