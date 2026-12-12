import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { publishedMarkdown, pinnedMarkdown, unpublishedMarkdown, assertPublishedPage } from "../lib/docs-site-inventory.mjs";
import { beginDocsCheck } from "../lib/docs-check-evidence.mjs";
import { createCorpus } from "@spellkave/docs-theme/build";

test("corpus and HTML inventory admit tracked and pinned pages, excluding local Markdown", (t) => {
  const root = mkdtempSync(join(tmpdir(), "docs-inventory-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  execFileSync("git", ["init", "-q", root]);
  writeFileSync(join(root, ".gitignore"), "docs/server/\nallure-results/\nallure-report/\n");
  const files = ["index.md", "allure-results/tracked.md", "docs/server/pinned.md", "local.md", ".notes/local.md", "allure-results/local.md", "allure-report/local.md"];
  for (const source of files) {
    mkdirSync(join(root, source, ".."), { recursive: true });
    writeFileSync(join(root, source), "# Page\n");
  }
  execFileSync("git", ["-C", root, "add", ".gitignore", "index.md"]);
  execFileSync("git", ["-C", root, "add", "-f", "allure-results/tracked.md"]);
  const pages = publishedMarkdown(root);
  assert.deepEqual([...pages], ["allure-results/tracked.md", "docs/server/pinned.md", "index.md"]);
  assert.deepEqual(unpublishedMarkdown(root, pages), [".notes/local.md", "allure-report/local.md", "allure-results/local.md", "local.md"]);
  const corpus = createCorpus({ root, site: "sdk", repository: "https://example.com", build: { revision: "a".repeat(40), dateTime: new Date().toISOString() }, additional: pinnedMarkdown(root) });
  assert.deepEqual(corpus.pages.map((page) => page.source), [...pages]);
  assert.doesNotThrow(() => assertPublishedPage("allure-results/tracked.md", pages));
  assert.throws(() => assertPublishedPage("late-untracked.md", pages), /Unpublished/);
});

test("starting a check invalidates passing evidence before a failure or interruption", (t) => {
  const root = mkdtempSync(join(tmpdir(), "docs-evidence-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const file = join(root, ".vitepress/cache/docs-check.json");
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, '{"Result":"passed"}');
  beginDocsCheck(root);
  assert.throws(() => { throw new Error("check failed"); }, /check failed/);
  assert.equal(existsSync(file), false);
});
