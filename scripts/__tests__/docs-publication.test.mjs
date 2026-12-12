import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { maintainerRecordPages } from "../lib/docs-maintainer-records.ts";
import { markdownPages } from "../lib/docs-links.mjs";
import { documentationSidebars } from "../lib/docs-sidebar.mjs";
import { trackedPages } from "@spellkave/docs-theme/build";
import { test } from "node:test";
import { createMarkdownRenderer } from "vitepress";
import { listAuthoringDocs } from "../../packages/spellkave-author-tools/src/docs-corpus.ts";
import { publicationBanners } from "../lib/docs-publication.mjs";

test("viewer warns on every unverified source and retains its content", async () => {
  const sources = new Set(listAuthoringDocs().filter((doc) => doc.publication?.content_status === "unverified")
    .map((doc) => doc.source_path));
  const markdown = await createMarkdownRenderer(process.cwd(), { config: (md) => publicationBanners(md, sources) });
  const warning = "Not yet verified against the current world; may be wrong.";
  for (const relativePath of sources) {
    const html = markdown.render("# Retained page\n\nOriginal text.\n", { relativePath });
    assert.ok(html.includes(warning), relativePath);
    assert.ok(html.includes("Original text."));
    assert.equal(html.split(warning).length - 1, 1);
  }
  for (const relativePath of ["packages/spellkave-author-tools/docs/first-place.md", "packages/spellkave-world-manifest/docs/tool-reference.md", "packages/spellkave-world-manifest/docs/hosted-authoring-guidance.md", "docs/README.md"]) {
    assert.ok(!markdown.render("# Verified\n", { relativePath }).includes(warning));
  }
});

test("maintainer records stay outside the authoring corpus but appear in the complete site inventory", () => {
  const servedSources = new Set(listAuthoringDocs().map((doc) => doc.source_path));
  const sitePages = markdownPages(process.cwd());
  const groups = documentationSidebars(process.cwd(), sitePages, (file) => "/" + file)["/"];
  const records = groups.find(({ text }) => text === "Maintainer records");
  assert.ok(records);
  assert.deepEqual(records.items.map(({ link }) => link).sort(), maintainerRecordPages.map((file) => "/" + file).sort());
  assert.equal(maintainerRecordPages.length, 3);
  for (const path of maintainerRecordPages) {
    assert.ok(existsSync(path), path);
    assert.ok(!servedSources.has(path), path);
    assert.ok(sitePages.has(path), path);
    assert.ok(trackedPages(process.cwd()).includes(path), path);
  }
});
