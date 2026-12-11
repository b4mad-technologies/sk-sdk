import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { TUTORIAL_IDS } from "../../packages/spellkave-cli/src/tutorial-operations.ts";
import { markdownPages } from "../lib/docs-links.mjs";
import { checkTutorials } from "../lib/docs-tutorials.mjs";

const header = {
  title: "Sample",
  summary: "A sample tutorial.",
  kind: "tutorial",
  tags: "[sample]",
  audience: "author",
  tutorial_id: "sample",
  tutorial_requires: "[sk]",
  tutorial_check: "sk tutorial check sample <author-profile>",
};
const page = (fields) => "---\n" + Object.entries(fields)
  .filter(([, value]) => value !== undefined)
  .map(([key, value]) => `${key}: ${value}\n`).join("") + "---\n\n# Sample\n";

function problems(t, files, knownIds = ["sample"]) {
  const root = mkdtempSync(join(tmpdir(), "sk-tutorials-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [file, content] of Object.entries(files)) writeFileSync(join(root, file), content);
  return checkTutorials(root, new Set(Object.keys(files)), knownIds).join("\n");
}

test("the repository's tutorial pages satisfy the contract", () => {
  assert.deepEqual(checkTutorials(process.cwd(), markdownPages(process.cwd()), TUTORIAL_IDS), []);
});

for (const id of ["first-world", "first-place"]) {
  test(`${id} stays a tutorial`, () => {
    const pages = [...markdownPages(process.cwd())].map(file => readFileSync(file, "utf8"));
    const matches = pages.filter(text => new RegExp(`^---\\n(?:.*\\n)*?tutorial_id: ${id}\\n`).test(text));
    assert.equal(matches.length, 1);
    assert.match(matches[0], /^---\n(?:.*\n)*?kind: tutorial\n/);
  });
}

test("a complete header passes, and other front matter is ignored", (t) => {
  assert.equal(problems(t, { "a.md": page(header), "b.md": "---\nhero:\n  name: x\n---\n", "c.md": "# Plain\n" }), "");
});

test("a tutorial page without its header fails", (t) => {
  assert.match(problems(t, { "a.md": "# Sample\n" }), /no page declares tutorial_id sample/);
  const bare = problems(t, { "a.md": page({ kind: "tutorial" }) });
  for (const key of ["title", "summary", "audience", "tags", "tutorial_id", "tutorial_requires", "tutorial_check"]) {
    assert.match(bare, new RegExp(`a\\.md: .*${key}`));
  }
});

for (const [name, change, expected] of [
  ["an id that is not kebab-case", { tutorial_id: "Sample_1" }, /kebab-case/],
  ["no requirements", { tutorial_requires: "[]" }, /non-empty list/],
  ["an unknown requirement", { tutorial_requires: "[docker]" }, /unknown tutorial_requires token docker/],
  ["a check for another tutorial", { tutorial_check: "sk tutorial check other" }, /names other/],
  ["a check that is not the sk operation", { tutorial_check: "true" }, /tutorial_check must be/],
  ["tutorial keys without the kind", { kind: "guide" }, /need kind: tutorial/],
]) {
  test(`rejects ${name}`, (t) => {
    assert.match(problems(t, { "a.md": page({ ...header, ...change }) }), expected);
  });
}

test("rejects a check sk does not have", (t) => {
  assert.match(problems(t, { "a.md": page(header) }, []), /sk tutorial check has no tutorial sample/);
});

test("rejects a reused id", (t) => {
  assert.match(problems(t, { "a.md": page(header), "b.md": page(header) }), /b\.md: tutorial_id sample is already used by a\.md/);
});

test("rejects a nested tutorial map", (t) => {
  assert.match(problems(t, { "a.md": "---\nkind: tutorial\ntutorial:\n  id: sample\n---\n" }), /not a flat/);
});
