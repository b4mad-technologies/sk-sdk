import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { documentationSidebars } from "../lib/docs-sidebar.mjs";

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "sk-sidebar-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const pages = new Set();
  const write = (file, content) => {
    mkdirSync(join(root, file, ".."), { recursive: true });
    writeFileSync(join(root, file), content);
    pages.add(file);
  };
  write("docs/README.md", "# Docs\n\n## Products\n\n- [SDK](sdk/README.md)\n\n## Reference\n\n- [Reference](reference/index.md)\n- [Terms](reference/terms.md)\n");
  write("docs/sdk/README.md", "# SDK\n\n## Guides\n\n- [Guide](guide.md)\n\n## Reference\n\n- [Sample API](../reference/sample.md)\n");
  write("docs/sdk/guide.md", "# Guide\n");
  write("docs/reference/index.md", "# Reference\n\n## Packages on npm\n\n- [Sample](sample.md)\n");
  write("docs/reference/sample.md", "# Sample\n\n## Entry points\n\n- [Entry](sample/index.md)\n");
  write("docs/reference/sample/index.md", "# Entry\n");
  write("docs/reference/terms.md", "# Terms\n");
  const route = (file) => "/" + file.replace(/README\.md$/, "index.md")
    .replace(/\.md$/, "").replace(/(^|\/)index$/, "$1");
  return { root, pages, write, route };
}

test("product indexes own section order while the reference keeps its package hierarchy", (t) => {
  const { root, pages, route } = fixture(t);
  const sidebars = documentationSidebars(root, pages, route);
  const product = sidebars["/docs/sdk/"];
  assert.equal(product[0].link, "/docs/sdk/");
  assert.deepEqual(product.slice(1).map(({ text }) => text), ["Guides", "Reference"]);
  assert.equal(product[1].items[0].link, "/docs/sdk/guide");
  assert.strictEqual(sidebars["/docs/guides/player-and-npc/"], product);
  const reference = sidebars["/docs/reference/"][0];
  const index = reference.items.find(({ link }) => link === "/docs/reference/");
  assert.equal(index.items[0].link, "/docs/reference/sample");
  assert.equal(index.items[0].items[0].link, "/docs/reference/sample/");
});

test("an index must link every page physically under its product directory", (t) => {
  const { root, pages, write, route } = fixture(t);
  write("docs/sdk/orphan.md", "# Orphan\n");
  assert.throws(() => documentationSidebars(root, pages, route), /docs\/sdk\/README.md: no sidebar link for docs\/sdk\/orphan.md/);
});

test("a product reference link cannot hide missing generated reference coverage", (t) => {
  const { root, pages, write, route } = fixture(t);
  write("docs/reference/orphan.md", "# Orphan\n");
  write("docs/sdk/README.md", "# SDK\n\n## Guides\n\n- [Guide](guide.md)\n\n## Reference\n\n- [Orphan](../reference/orphan.md)\n");
  assert.throws(() => documentationSidebars(root, pages, route), /docs\/reference\/orphan.md: reference sidebar has 0 entries/);
});

test("a multi-page generated reference nests the pages its index lists under Pages", (t) => {
  const { root, pages, write, route } = fixture(t);
  write("docs/README.md", "# Docs\n\n## Products\n\n- [SDK](sdk/README.md)\n\n## Reference\n\n- [Reference](reference/index.md)\n- [Terms](reference/terms.md)\n- [View](reference/view/index.md)\n");
  write("docs/reference/view/index.md", "# View\n\n## Pages\n\n- [One](one.md)\n\n## Other\n\n- [Terms](../terms.md)\n");
  write("docs/reference/view/one.md", "# One\n");
  const view = documentationSidebars(root, pages, route)["/docs/reference/"][0].items
    .find(({ link }) => link === "/docs/reference/view/");
  assert.deepEqual(view.items, [{ text: "One", link: "/docs/reference/view/one" }]);
});

test("program navigation uses commands without inventing API entry points", (t) => {
  const { root, pages, write, route } = fixture(t);
  write("docs/reference/index.md", "# Reference\n\n## Programs\n\n- [CLI](cli.md)\n- [MCP](player-mcp.md)\n\n## Packages on npm\n\n- [Sample](sample.md)\n");
  write("docs/reference/cli.md", "# CLI\n\n## Commands\n\n- [Commands](cli/commands.md)\n");
  write("docs/reference/cli/commands.md", "# Commands\n");
  write("docs/reference/player-mcp.md", "# MCP\n\n## Binaries\n\nConfiguration and routes.\n");
  const index = documentationSidebars(root, pages, route)["/docs/reference/"][0].items
    .find(({ link }) => link === "/docs/reference/");
  assert.deepEqual(index.items[0].items.map(({ link }) => link), ["/docs/reference/cli/commands"]);
  assert.deepEqual(index.items[1], { text: "MCP", link: "/docs/reference/player-mcp" });
});
