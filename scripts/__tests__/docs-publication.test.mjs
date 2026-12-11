import assert from "node:assert/strict";
import { test } from "node:test";
import { createMarkdownRenderer } from "vitepress";
import { listAuthoringDocs, authoringDocSourcePath } from "../../packages/spellkave-world-manifest/src/corpus.ts";
import { publicationBanners } from "../lib/docs-publication.mjs";

test("viewer warns on every unverified source and retains its content", async () => {
  const sources = new Set(listAuthoringDocs().filter((doc) => doc.publication?.content_status === "unverified")
    .map((doc) => doc.source_path ?? `packages/spellkave-world-manifest/docs/${authoringDocSourcePath(doc.id)}`));
  const markdown = await createMarkdownRenderer(process.cwd(), { config: (md) => publicationBanners(md, sources) });
  const warning = "Not yet verified against the current world; may be wrong.";
  for (const relativePath of sources) {
    const html = markdown.render("# Retained page\n\nOriginal text.\n", { relativePath });
    assert.ok(html.includes(warning), relativePath);
    assert.ok(html.includes("Original text."));
    assert.equal(html.split(warning).length - 1, 1);
  }
  for (const relativePath of ["packages/spellkave-world-manifest/docs/first-place.md", "packages/spellkave-world-manifest/docs/tool-reference.md", "packages/spellkave-world-manifest/docs/hosted-authoring-guidance.md", "packages/spellkave-world-manifest/docs/evidence/auth-56-hosted-mcp.md", "packages/spellkave-world-manifest/docs/evidence/auth-56-hosted-mcp-transcript.md", "docs/README.md"]) {
    assert.ok(!markdown.render("# Verified\n", { relativePath }).includes(warning));
  }
});
