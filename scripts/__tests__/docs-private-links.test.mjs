import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { createMarkdownRenderer } from "vitepress";
import { frozenPrivateLinkRecords, privateLinkDefects } from "../lib/docs-private-links.mjs";

const markdown = await createMarkdownRenderer(process.cwd());

function fixture(t, files, untracked = []) {
  const root = mkdtempSync(join(tmpdir(), "docs-private-links-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  execFileSync("git", ["init", "-q", root]);
  writeFileSync(join(root, ".gitignore"), "docs/server/\n");
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(join(root, file, ".."), { recursive: true });
    writeFileSync(join(root, file), text);
    if (!untracked.includes(file) && !file.startsWith("docs/server/")) execFileSync("git", ["add", "--", file], { cwd: root });
  }
  return root;
}

test("tracked Markdown rejects links to each of the five private repositories", (t) => {
  const repositories = ["b4mad-technologies/sk-server", "b4mad-technologies/sk-meta", "b4mad-technologies/sk-npc-host", "b4mad-technologies/sk-operations", "b4arena/spellkave"];
  const root = fixture(t, Object.fromEntries(repositories.map((repo, index) => [`guide-${index}.md`, `[Private](https://github.com/${repo}/blob/main/README.md)\n`])));
  const defects = privateLinkDefects(root, markdown);
  assert.equal(defects.length, repositories.length);
  for (const [index, repo] of repositories.entries()) assert.ok(defects.some((defect) => defect.startsWith(`guide-${index}.md:1: link to private repository ${repo}:`)), repo);
});

test("checks Markdown, HTML, raw/API and encoded links without treating code or examples as links", (t) => {
  const root = fixture(t, { "guide.md": [
    "[Inline](https://github.com/b4mad-technologies/sk-server/blob/main/a.md)",
    "[Reference][private]", "", "[private]: https://github.com/b4mad-technologies/sk-meta/", "",
    "<https://github.com/b4mad-technologies/sk-operations>",
    "https://github.com/b4mad-technologies/sk-server",
    "<a href='https://github.com/b4mad-technologies/sk-npc-host'>Private</a>",
    "![Asset](https://raw.githubusercontent.com/b4arena/spellkave/main/a.png)",
    '<a href="https://github.com/b4mad-technologies/sk&#45;server">Encoded</a>',
    "[API](https://api.github.com/repos/b4arena/spellkave/contents)",
    "[Encoded path](https://github.com/B4MAD-Technologies/sk%2Dserver.git)",
    "[Relative protocol](//github.com/b4arena/spellkave)", "",
    "`[Inline code](https://github.com/b4mad-technologies/sk-server)`", "",
    "```md", "[Fenced example](https://github.com/b4mad-technologies/sk-meta)", "```", "",
    '<!-- <a href="https://github.com/b4arena/spellkave">comment</a> -->',
    '<div data-href="https://github.com/b4arena/spellkave">Data</div>',
    "[Different repo](https://github.com/b4mad-technologies/sk-server-public)",
    "[Different host](https://example.com/b4arena/spellkave)",
    "<https://docs.example.com/>", "",
  ].join("\n") });
  const defects = privateLinkDefects(root, markdown);
  assert.equal(defects.length, 10, defects.join("\n"));
});

test("only the named frozen records are exempt; untracked and pinned pages are outside the gate", (t) => {
  const link = "[Private](https://github.com/b4arena/spellkave)\n";
  const root = fixture(t, {
    ...Object.fromEntries([...frozenPrivateLinkRecords].map((file) => [file, link])),
    "adr/new-decision.md": link,
    "local.md": link,
    "docs/server/client/package.md": link,
  }, ["local.md"]);
  const defects = privateLinkDefects(root, markdown);
  assert.equal(defects.length, 1);
  assert.match(defects[0], /^adr\/new-decision\.md:1:/);
  execFileSync("git", ["add", "-f", "--", "docs/server/client/package.md"], { cwd: root });
  assert.equal(privateLinkDefects(root, markdown).length, 2, "tracked files cannot bypass the gate by using the pinned directory");
});

test("the repository has no private repository links outside its frozen records", () => {
  const root = fileURLToPath(new URL("../../", import.meta.url));
  assert.deepEqual(privateLinkDefects(root, markdown), []);
});
