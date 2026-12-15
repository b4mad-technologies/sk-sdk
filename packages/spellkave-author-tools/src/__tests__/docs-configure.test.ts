import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { resolveDocsResult } from "../authoring";
import { getAuthoringDoc, queryAuthoringDocs } from "../docs-corpus";
import { splitFrontMatter } from "../docs-front-matter";

it("ships the configuration page unchanged from the website source with scoped offline execution evidence", () => {
	const path = "docs/cli/configure.md";
	const text = readFileSync(new URL(`../../../../${path}`, import.meta.url), "utf8");
	const page = splitFrontMatter(text, path)!;
	const doc = getAuthoringDoc("cli/configure")!;
	expect(doc).toMatchObject({ source_path: path, quality: "tested", quality_evidence: ["spellkave-cli/src/__tests__/configure-walkthrough.test.ts"] });
	expect(doc.body).toBe(page.body);
	for (const audience of ["author", "player"] as const) {
		expect(resolveDocsResult({ doc: doc.id, full: true }, undefined, audience)).toMatchObject({ shape: "doc", metadata: { document_id: doc.id } });
	}
});

it.each(["multiple accounts", "switch profiles", "login expired"])("finds the complete account guide in the first five for %s", query => {
	expect(queryAuthoringDocs(query).map(hit => hit.item.id)).toContain("cli/configure");
	for (const audience of ["author", "player"] as const) {
		const answer = resolveDocsResult({ query }, undefined, audience);
		expect(answer).toMatchObject({ shape: "hits" });
		if (answer.shape === "hits") expect(answer.ids.slice(0, 5)).toContain("cli/configure");
	}
});
