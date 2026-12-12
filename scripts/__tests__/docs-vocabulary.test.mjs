import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { checkDocsVocabulary, checkPageVocabulary } from "../lib/docs-vocabulary.mjs";

test("served prose and code reject foreign vocabulary with a source line", () => {
  for (const id of ["srd.weapon", "/srd.weapon", "srd.ability.wis", "srd.*", "srd.", "srd.player_characters", "srd.player_character.extra", "srd.player_character-other"]) {
    const problems = checkPageVocabulary("docs/example.md", `# Example\n\ntag = "${id}"`);
    assert.equal(problems.length, 1, id);
    assert.match(problems[0], /docs\/example.md:3:/);
  }
});

test("only the exact server claim tag is exempt", () => {
  assert.deepEqual(checkPageVocabulary("docs/example.md", "`srd.player_character` is the server's claim tag. `garden.creature` is authored here. Source: npc-dm-srd.ts; see npc-dm-srd.md."), []);
});

test("docs check gates SDK pages and generated references, leaving server copies upstream", (t) => {
  const root = mkdtempSync(join(tmpdir(), "sk-vocabulary-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const pages = ["packages/example/docs/pattern.md", "docs/reference/api.md", "docs/server/client/reference/seat.md"];
  for (const file of pages) {
    mkdirSync(join(root, file, ".."), { recursive: true });
    writeFileSync(join(root, file), "srd.weapon");
  }
  assert.equal(checkDocsVocabulary(root, pages).length, 2);
});

test("attached example manifests are served content too", () => {
  const records = [
    { source: "sdk", source_path: "packages/example/docs/page.md", toml: 'tag = "srd.weapon"' },
    { source: "server", source_path: "docs/server/client/page.md", toml: 'tag = "srd.weapon"' },
  ];
  assert.equal(checkDocsVocabulary("/unused", [], records).length, 1);
});
