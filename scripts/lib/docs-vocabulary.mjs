import { readFileSync } from "node:fs";
import { join } from "node:path";

// The server requires this exact tag for seat offers and r_claim_actor.
// All other example vocabulary belongs to the example's own bundle.
const SERVER_CLAIM_TAG = "srd.player_character";

export function checkPageVocabulary(file, text) {
  const problems = [];
  for (const [index, line] of text.split("\n").entries()) {
    for (const [id] of line.matchAll(/(?<![\w-])srd\.[\w.*-]*/g)) {
      if (id !== SERVER_CLAIM_TAG)
        problems.push(`${file}:${index + 1}: ${id}: define example vocabulary in the example's own bundle`);
    }
  }
  return problems;
}

/** SDK-owned viewer pages, including generated references; upstream copies stay upstream. */
export function checkDocsVocabulary(root, pages, records = []) {
  const problems = [...pages].filter((file) => !file.startsWith("docs/server/"))
    .flatMap((file) => checkPageVocabulary(file, readFileSync(join(root, file), "utf8")));
  for (const page of records) {
    if (page.source === "sdk" && page.toml !== undefined)
      problems.push(...checkPageVocabulary(`${page.source_path} (example manifest)`, page.toml));
  }
  return problems;
}
