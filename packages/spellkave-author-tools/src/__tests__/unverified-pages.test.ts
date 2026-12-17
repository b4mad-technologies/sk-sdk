import { statSync } from "node:fs";
import { expect, it } from "vitest";
import { isServerAuthoringDoc, listAuthoringDocs } from "../docs-corpus";
import { TEST_BACKED_DOCS } from "../docs-verification";

// SDK pages; package-owned server pages have independent evidence.
// Shrink-only count: lower this ceiling whenever pages gain verification evidence.
const UNVERIFIED_PAGE_CEILING = 91;
it("keeps the unverified page count within the shrink-only ceiling", () => {
	const count = listAuthoringDocs().filter((doc) => !isServerAuthoringDoc(doc.id) && doc.quality === "unverified").length;
	expect(count, "add executable evidence; never raise this ceiling").toBeLessThanOrEqual(UNVERIFIED_PAGE_CEILING);
});

it("anchors every prose verification entry to a corpus id and an existing test file", () => {
	const ids = new Set(listAuthoringDocs().map((doc) => doc.id));
	for (const [id, evidence] of Object.entries(TEST_BACKED_DOCS)) {
		expect(ids.has(id), id).toBe(true);
		// Prose examples also run in the repository docs:check test suite.
		expect(evidence, id).toMatch(/^(?:[^/]+\/src\/.*\.test\.ts|\.\.\/scripts\/__tests__\/docs-[^/]+\.test\.mjs)$/);
		expect(statSync(new URL(`../../../${evidence}`, import.meta.url)).isFile(), `${id}: ${evidence}`).toBe(true);
	}
});
