import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const page = (id) => readFileSync(fileURLToPath(import.meta.resolve(`@spellkave/validate-wasm/docs/${id}.md`)), "utf8");
const manifest = page("manifest-format");
const grammar = page("dsl-grammar");

test("the pinned language reference describes an empty world without SDK rewrites", () => {
  assert.match(manifest, /An empty world has no anchor-kind rows/);
  assert.match(manifest, /No channels are preloaded/);
  assert.match(manifest, /No scheduler is preloaded/);
  assert.match(grammar, /authored field id/);
  assert.doesNotMatch(grammar, /core\//);
  const generator = readFileSync(new URL("../generate-authoring-corpus.ts", import.meta.url), "utf8");
  assert.doesNotMatch(generator, /emptyWorldReference/);
});

test("the pinned language reference explains legacy condition defaults without implying preloaded rows", () => {
  for (const field of ["remove_time_policy", "stacking_rule"]) {
    const row = manifest.split("\n").find((line) => line.startsWith(`| \`${field}\` |`));
    assert.match(row ?? "", /Legacy default, .* is an identifier only\. No .* row is preloaded; the bundle must author the referenced row\./, field);
  }
});
