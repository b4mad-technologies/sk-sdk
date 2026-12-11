import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { listAuthoringDocs } from "../corpus";

it("keeps unverified pages within the shrink-only baseline and removes stale entries", () => {
	const baseline = readFileSync(new URL("./unverified-pages.txt", import.meta.url), "utf8")
		.split("\n").filter((line) => line && !line.startsWith("#"));
	const actual = listAuthoringDocs().filter((doc) => doc.publication?.content_status === "unverified")
		.map((doc) => doc.id).sort();
	expect(baseline).toEqual([...new Set(baseline)].sort());
	expect(actual.filter((id) => !baseline.includes(id)), "new unverified pages; add executable evidence instead").toEqual([]);
	expect(baseline.filter((id) => !actual.includes(id)), "remove verified pages from the baseline").toEqual([]);
});
