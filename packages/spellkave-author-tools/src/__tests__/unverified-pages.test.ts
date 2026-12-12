import { readFileSync, statSync } from "node:fs";
import { expect, it } from "vitest";
import { isServerAuthoringDoc, listAuthoringDocs } from "../docs-corpus";
import { TEST_BACKED_DOCS } from "../docs-verification";

// One baseline for every SDK page folder: a new unverified page in either
// packages/spellkave-world-manifest/docs or packages/spellkave-author-tools/docs fails here.
it("keeps unverified pages within the shrink-only baseline and removes stale entries", () => {
	const baseline = readFileSync(new URL("./unverified-pages.txt", import.meta.url), "utf8")
		.split("\n").filter((line) => line && !line.startsWith("#"));
	const actual = listAuthoringDocs().filter((doc) => !isServerAuthoringDoc(doc.id) && doc.publication?.content_status === "unverified")
		.map((doc) => doc.id).sort();
	expect(baseline).toEqual([...new Set(baseline)].sort());
	expect(actual.filter((id) => !baseline.includes(id)), "new unverified pages; add executable evidence instead").toEqual([]);
	expect(baseline.filter((id) => !actual.includes(id)), "remove verified pages from the baseline").toEqual([]);
});

it("anchors every prose verification entry to a corpus id and an existing test file", () => {
	const ids = new Set(listAuthoringDocs().map((doc) => doc.id));
	for (const [id, evidence] of Object.entries(TEST_BACKED_DOCS)) {
		expect(ids.has(id), id).toBe(true);
		expect(evidence, id).toMatch(/^[^/]+\/src\/.*\.test\.ts$/);
		expect(statSync(new URL(`../../../${evidence}`, import.meta.url)).isFile(), `${id}: ${evidence}`).toBe(true);
	}
});
