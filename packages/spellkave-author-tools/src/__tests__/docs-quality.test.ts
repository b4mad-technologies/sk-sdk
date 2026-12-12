import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { DOCS_PAGES } from "../docs-pages.generated";
import { authoringDocMetadata, getAuthoringDoc, listAuthoringDocs } from "../docs-corpus";
import { docsIndexAnswer, docsLine } from "../docs-answer";
import { servedDoc } from "../docs-served";
import type { DocsPageRecord } from "../docs-front-matter";

const record: DocsPageRecord = {
	id: "probe", source: "sdk", source_path: "docs/probe.md", body: "# Probe",
	meta: { title: "Probe", summary: "Summary", kind: "guide", tags: [], audience: ["author"] },
};

describe("one quality verdict and its evidence", () => {
	it("honors every server verdict even when the SDK has manifest evidence", () => {
		for (const quality of ["tested", "origin", "unverified", "historical", "planned"] as const) {
			const doc = servedDoc({ ...record, source: "server", toml: "", meta: { ...record.meta, quality } }, new Set(["probe"]));
			expect(doc.quality).toBe(quality);
			expect(doc.quality_evidence).toEqual(["package front matter"]);
			expect(doc.publication?.content_status ?? "implemented").toBe(["tested", "origin"].includes(quality) ? "implemented" : quality);
		}
	});
	it("derives SDK quality from test evidence, origin and publication facts", () => {
		expect(servedDoc(record, new Set()).quality).toBe("unverified");
		expect(servedDoc(record, new Set(["probe"])).quality).toBe("origin");
		expect(servedDoc({ ...record, id: "first-world" }, new Set())).toMatchObject({ quality: "tested", quality_evidence: [expect.stringContaining("tutorial-check.test.ts")] });
		expect(servedDoc({ ...record, expectedDiagnostics: [] }, new Set()).quality).toBe("tested");
		for (const content_status of ["planned", "historical"] as const)
			expect(servedDoc({ ...record, expectedDiagnostics: [], meta: { ...record.meta, content_status } }, new Set()).quality).toBe(content_status);
	});
	it("ships derived facts on every opened page and stores SDK commit dates in the prepared corpus", () => {
		for (const page of DOCS_PAGES) {
			const metadata = authoringDocMetadata(page.id)!;
			expect(metadata.quality).toBe(getAuthoringDoc(page.id)?.quality);
			expect(metadata.provenance).toMatchObject({ package: expect.any(String), version: expect.any(String), path: expect.any(String) });
			expect(metadata.provenance?.version).not.toBe("unknown");
			expect(metadata.provenance?.path).not.toMatch(/^\/|^packages\//);
			if (page.source === "sdk") {
				const expected = execFileSync("git", ["log", "-1", "--format=%cI", "--", page.source_path], { cwd: new URL("../../../..", import.meta.url), encoding: "utf8" }).trim();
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
			expect(docsIndexAnswer([{ ...page, quality }]).text).toContain(row);
		}
	});
});
