import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { markdownPages } from "../lib/docs-links.mjs";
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

test("one sidebar holds the guides of each index and the reference by package", (t) => {
  const { root, pages, write, route } = fixture(t);
  write("packages/spellkave-sample/README.md", "# Sample package\n");
  write("docs/sdk/README.md", "# SDK\n\n## Guides\n\n- [Guide](guide.md)\n\n## Reference\n\n- [Sample API](../reference/sample.md)\n- [Sample README](../../packages/spellkave-sample/README.md)\n\n## More\n\n- [Guide again](guide.md)\n\n## Background\n\n- [Terms](../reference/terms.md)\n");
  const sidebars = documentationSidebars(root, pages, route);
  assert.deepEqual(Object.keys(sidebars), ["/"]);
  const [guides, reference] = sidebars["/"];
  // Reference pages and the package README have their one place under the package.
  assert.deepEqual(guides.items, [{
    text: "SDK", link: "/docs/sdk/", collapsed: true, items: [{ text: "Guide", link: "/docs/sdk/guide" }],
  }]);
  const index = reference.items.find(({ link }) => link === "/docs/reference/");
  assert.deepEqual(index.items[0].items, [
    { text: "Package README", link: "/packages/spellkave-sample/" },
    { text: "Entry", link: "/docs/reference/sample/" },
  ]);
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
  const view = documentationSidebars(root, pages, route)["/"][1].items
    .find(({ link }) => link === "/docs/reference/view/");
  assert.deepEqual(view.items, [{ text: "One", link: "/docs/reference/view/one" }]);
});

test("program navigation uses commands without inventing API entry points", (t) => {
  const { root, pages, write, route } = fixture(t);
  write("docs/reference/index.md", "# Reference\n\n## Programs\n\n- [CLI](cli.md)\n- [MCP](player-mcp.md)\n\n## Packages on npm\n\n- [Sample](sample.md)\n");
  write("docs/reference/cli.md", "# CLI\n\n## Commands\n\n- [Commands](cli/commands.md)\n");
  write("docs/reference/cli/commands.md", "# Commands\n");
  write("docs/reference/player-mcp.md", "# MCP\n\n## Binaries\n\nConfiguration and routes.\n");
  const index = documentationSidebars(root, pages, route)["/"][1].items
    .find(({ link }) => link === "/docs/reference/");
  assert.deepEqual(index.items[0].items.map(({ link }) => link), ["/docs/reference/cli/commands"]);
  assert.deepEqual(index.items[1], { text: "MCP", link: "/docs/reference/player-mcp" });
});

test("pages outside the indexes are placed by their path, before the named group", (t) => {
  const { root, pages, write, route } = fixture(t);
  write("docs/README.md", "# Docs\n\n## Products\n\n- [SDK](sdk/README.md)\n\n## Reference\n\n- [Reference](reference/index.md)\n- [Terms](reference/terms.md)\n\n## Maintainers\n\n- [Guide](sdk/guide.md)\n");
  write("adr/0002-second.md", "# Second `choice` (superseded)\n");
  write("adr/README.md", "# Decision records\n");
  write("adr/0001-first.md", "No heading here.\n");
  write("packages/spellkave-world-manifest/docs/zeta.md", "# Zeta\n");
  write("packages/spellkave-world-manifest/docs/patterns/one.md", "# One\n");
  const groups = documentationSidebars(root, pages, route)["/"];
  assert.deepEqual(groups.map(({ text }) => text),
    ["Products", "Reference", "Language", "Decisions", "Maintainers"]);
  assert.deepEqual(groups[3].items, [
    { text: "Decision records", link: "/adr/" },
    { text: "0001-first", link: "/adr/0001-first" },
    { text: "Second choice", link: "/adr/0002-second" },
  ]);
  assert.deepEqual(groups[2].items, [
    { text: "Zeta", link: "/packages/spellkave-world-manifest/docs/zeta" },
    { text: "Patterns", collapsed: true, items: [{ text: "One", link: "/packages/spellkave-world-manifest/docs/patterns/one" }] },
  ]);
});

test("a path section with its own index takes the groups and order of that index", (t) => {
  const { root, pages, write, route } = fixture(t);
  const corpus = "packages/spellkave-world-manifest/docs/";
  write(corpus + "index.md", "# Corpus index\n\n### Guides — read first\n\n| Doc | Summary |\n|---|---|\n| [`b`](./b.md) | B. |\n| [`a`](./patterns/a.md) | A. |\n\n### Empty (`none`)\n\n### Reference\n\n| Doc | Summary |\n|---|---|\n| [`b`](./b.md) | Again. |\n| [`gone`](./gone.md) | Not a page. |\n");
  write(corpus + "b.md", "# Bee\n");
  write(corpus + "patterns/a.md", "# Ay\n");
  write(corpus + "stray.md", "# Stray\n");
  const group = documentationSidebars(root, pages, route)["/"].find(({ text }) => text === "Language");
  assert.deepEqual(group.items, [
    { text: "Corpus index", link: "/" + corpus },
    { text: "Guides", collapsed: true, items: [
      { text: "b", link: "/" + corpus + "b" },
      { text: "a", link: "/" + corpus + "patterns/a" },
    ] },
    { text: "Not in the index", collapsed: true, items: [{ text: "Stray", link: "/" + corpus + "stray" }] },
  ]);
});

test("an entry point is named by its subpath under its package", (t) => {
  const { root, pages, write, route } = fixture(t);
  write("docs/reference/index.md", "# Reference\n\n## Packages on npm\n\n- [`@spellkave/sample`](sample.md)\n");
  write("docs/reference/sample.md", "# Sample\n\n## Entry points\n\n- [`@spellkave/sample`](sample/index.md)\n- [`@spellkave/sample/node`](sample/node.md)\n");
  write("docs/reference/sample/node.md", "# Node\n");
  const sample = documentationSidebars(root, pages, route)["/"][1].items
    .find(({ link }) => link === "/docs/reference/").items[0];
  assert.equal(sample.text, "sample");
  assert.deepEqual(sample.items.map(({ text }) => text), ["main entry", "/node"]);
});

test("a hand-written sidebar label that does not fit one line is refused", (t) => {
  const { root, pages, write, route } = fixture(t);
  write("docs/sdk/README.md", "# SDK\n\n## Guides\n\n- [A guide whose link text runs on](guide.md)\n");
  assert.throws(() => documentationSidebars(root, pages, route),
    /docs\/sdk\/README.md: link text "A guide whose link text runs on" has 31 characters; the sidebar shows at most 26/);
});

test("a page that no index links and no path section places stops the viewer", (t) => {
  const { root, pages, write, route } = fixture(t);
  write("packages/elsewhere/notes.md", "# Notes\n");
  assert.throws(() => documentationSidebars(root, pages, route),
    /packages\/elsewhere\/notes.md: no place in the sidebar/);
});

test("every page of this repository has a place in the sidebar", () => {
  const root = fileURLToPath(new URL("../../", import.meta.url));
  assert.doesNotThrow(() => documentationSidebars(root, markdownPages(root), (file) => "/" + file));
});
