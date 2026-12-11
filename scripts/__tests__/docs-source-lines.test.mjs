import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { createMarkdownRenderer, disposeMdItInstance } from "vitepress";
import { modelViewPages } from "../lib/docs-model-view.mjs";
import {
  createDeclarationLineLookup, sourceLineLinks, toolDeclarationLines, toolSourceFiles,
} from "../lib/docs-source-lines.mjs";

// VitePress keeps one renderer per process; each test needs its own lookup.
function renderer(resolveFile, lookup) {
  disposeMdItInstance();
  return createMarkdownRenderer(process.cwd(), {
    highlight: () => "",
    config(md) { sourceLineLinks(md, resolveFile, lookup); },
  });
}

test("declaration lookup caches source and ignores nested names and prose", () => {
  let reads = 0;
  const lookup = createDeclarationLineLookup(() => {
    reads++;
    return [
      '// export const value = "not a declaration";',
      'function outer() { const value = "nested"; }',
      'export const value = "from the captured revision";',
      'export function overloaded(value: string): void;',
      'export function overloaded(value: unknown) {}',
    ].join("\n");
  });
  assert.equal(lookup("source.ts", "value"), 3);
  assert.equal(lookup("source.ts", "overloaded"), 4);
  assert.equal(lookup("source.ts", "renamedExport"), undefined);
  assert.equal(reads, 1);
});

test("missing sources keep their file link without an invented line", () => {
  const lookup = createDeclarationLineLookup(() => undefined);
  assert.equal(lookup("uncommitted.ts", "value"), undefined);
});

test("only reference declaration Source links receive render-time fragments", async () => {
  const lookup = createDeclarationLineLookup(() => "// previous line\nexport const value = 1;\n");
  const markdown = await renderer((_from, href) => href === "source.ts" ? href : undefined, lookup);
  const text = "### `value`\n\n[Source](source.ts)\n\n[Other](source.ts)\n\n```ts\nconst value = 1;\n```\n\n### `renamedExport`\n\n[Source](source.ts)\n\n```ts\nconst original = 1;\n```\n";
  const html = markdown.render(text, { relativePath: "docs/reference/example/index.md" });
  assert.match(html, /href="source.ts#L2">Source/);
  assert.match(html, /href="source.ts">Other/);
  assert.match(html, /href="source.ts">Source/);
  assert(!markdown.render(text, { relativePath: "docs/guide.md" }).includes("source.ts#L"));
});

test("a renamed export cannot borrow an unrelated same-named source declaration", async () => {
  const lookup = createDeclarationLineLookup(() => "export const original = 1;\nexport const renamedExport = 2;\n");
  const markdown = await renderer(() => "source.ts", lookup);
  const html = markdown.render("### `renamedExport`\n\n[Source](source.ts)\n\n```ts\nconst original = 1;\n```\n",
    { relativePath: "docs/reference/example/index.md" });
  assert.match(html, /href="source.ts">Source/);
  assert(!html.includes("source.ts#L"));
});

const repository = fileURLToPath(new URL("../../", import.meta.url));

test("tool declarations are found by name at their declareTool call", () => {
  const lines = toolDeclarationLines("schemas.ts", [
    'const PARAMS = Type.Object({ name: Type.String() });',
    '// declareTool({ name: "spellkave_comment" });',
    'declareTool({',
    '\tname: "spellkave_example",',
    '\tdescription: "Example.",',
    '});',
    'function nested() { declareTool({ name: "spellkave_nested" }); }',
  ].join("\n"));
  assert.deepEqual([...lines], [["spellkave_example", 3]]);
});

test("each tool's source file is found, and an unknown tool fails", () => {
  const files = toolSourceFiles(repository, ["spellkave_orient", "spellkave_define_action"]);
  assert.equal(files.get("spellkave_orient"), "packages/spellkave-tool-contracts/src/schemas.ts");
  assert.equal(files.get("spellkave_define_action"), "packages/spellkave-tool-contracts/src/authoring-schemas.ts");
  assert.throws(() => toolSourceFiles(repository, ["spellkave_orient", "spellkave_no_such_tool"]),
    /declares: spellkave_no_such_tool\./);
});

test("every model-view tool section links its source file without a line number", () => {
  const pages = modelViewPages();
  for (const page of ["player.md", "dm.md", "author.md"]) {
    const text = pages.get(`docs/reference/model-view/${page}`);
    const sections = text.split(/^## /m).slice(1);
    assert(sections.length > 0);
    for (const section of sections) {
      assert.match(section, /^\S+\n\n\[Source\]\(\.\.\/\.\.\/\.\.\/packages\/spellkave-tool-contracts\/src\/[\w-]+\.ts\)\n/);
    }
    assert(!/\.ts#L\d/.test(text));
  }
});

test("the preview anchors a tool's Source link at its declareTool call", async () => {
  const file = "packages/spellkave-tool-contracts/src/schemas.ts";
  const text = readFileSync(join(repository, file), "utf8");
  const lookup = createDeclarationLineLookup((path) => path === file ? text : undefined);
  const markdown = await renderer(() => file, lookup);
  const html = markdown.render(`## spellkave_orient\n\n[Source](../../../${file})\n`,
    { relativePath: "docs/reference/model-view/player.md" });
  const line = Number(/#L(\d+)">Source/.exec(html)?.[1]);
  const lines = text.split("\n");
  assert.equal(lines[line - 1], "declareTool({");
  assert.equal(lines[line].trim(), 'name: "spellkave_orient",');
  // Outside the model-view pages an h2 tool name is not a source anchor.
  assert(!markdown.render(`## spellkave_orient\n\n[Source](${file})\n`,
    { relativePath: "docs/reference/other.md" }).includes("#L"));
});
