import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { createCorpus } from "@spellkave/docs-theme/build";
import { siteFrontMatter, siteMetadata } from "../../.vitepress/site-metadata.mjs";
import { sdkCorpusMetadata } from "../../.vitepress/corpus-metadata.mjs";
import { pinnedMarkdown } from "../lib/docs-site-inventory.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));

test("site contract accepts its full vocabulary and normalizes scalar audiences", () => {
  const page = (kind, audience, quality) => `---\ntitle: T\nsummary: S\nkind: ${kind}\naudience: ${audience}\nquality: ${quality}\ntags: []\n---\n# T\n`;
  assert.deepEqual(siteFrontMatter(page("decision", "maintainer", "historical"), "adr.md"), {
    title: "T", summary: "S", kind: "decision", audience: ["maintainer"], quality: "historical", tags: [],
  });
  assert.deepEqual(siteFrontMatter(page("guide", "[operator, agent]", "unverified"), "guide.md").audience, ["operator", "agent"]);
  assert.throws(() => siteFrontMatter(page("invented", "author", "origin"), "bad.md"), /invalid site kind/);
  assert.throws(() => siteFrontMatter(page("guide", "everybody", "origin"), "bad.md"), /invalid site audience/);
  assert.throws(() => siteFrontMatter(page("guide", "author", "verified"), "bad.md"), /invalid site quality/);
});

test("site core covers SDK pages, preserves served verdicts and only shrinks undeclared coverage", () => {
  const served = sdkCorpusMetadata(root);
  const additional = pinnedMarkdown(root);
  const metadata = siteMetadata(root, served, additional);
  const { pages } = createCorpus({ root, site: "sdk", additional, metadata });
  for (const doc of served) {
    const page = pages.find((page) => page.source === doc.source_path);
    assert.equal(page.quality, doc.quality, doc.source_path);
    for (const key of ["title", "summary", "kind", "audience", "tags"]) assert.deepEqual(page[key], doc[key], `${doc.source_path}: ${key}`);
  }
  const remaining = pages.filter((page) => page.quality === "undeclared").map((page) => page.source);
  const baseline = JSON.parse(readFileSync(join(root, ".vitepress/undeclared-baseline.json"), "utf8"));
  assert.equal(baseline.count, baseline.pages.length);
  assert.ok(remaining.length <= baseline.count, `${remaining.length} undeclared pages exceeds ${baseline.count}`);
  assert.deepEqual(remaining.filter((source) => !baseline.pages.includes(source)), [], "new undeclared sources need core metadata");
  for (const source of remaining) {
    assert.ok(source.startsWith("docs/server/client/"), source);
    assert.doesNotMatch(readFileSync(join(root, source), "utf8"), /^---\r?\n/, `${source}: upstream now ships metadata; read it`);
  }
  for (const source of ["AGENTS.md", "packages/spellkave-cli/skill/SKILL.md", "packages/spellkave-world-client/README.md"]) assert.equal(metadata[source].quality, "unverified");
  for (const source of ["docs/reference/world-client.md", "packages/spellkave-player-mcp/docs/guide.md", "packages/spellkave-author-tools/docs/authority-surface-matrix.md"]) assert.equal(metadata[source].quality, "origin");
  assert.equal(metadata["packages/spellkave-cli/docs/doors-guide.md"].quality, "historical");
  assert.equal(metadata["docs/server/client/manifests.md"].quality, "origin");
});
