import assert from "node:assert/strict";
import { test } from "node:test";
import { createMarkdownRenderer } from "vitepress";
import { createDeclarationLineLookup, sourceLineLinks } from "../lib/docs-source-lines.mjs";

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
  const markdown = await createMarkdownRenderer(process.cwd(), {
    highlight: () => "",
    config(md) { sourceLineLinks(md, (_from, href) => href === "source.ts" ? href : undefined, lookup); },
  });
  const text = "### `value`\n\n[Source](source.ts)\n\n[Other](source.ts)\n\n```ts\nconst value = 1;\n```\n\n### `renamedExport`\n\n[Source](source.ts)\n\n```ts\nconst original = 1;\n```\n";
  const html = markdown.render(text, { relativePath: "docs/reference/example/index.md" });
  assert.match(html, /href="source.ts#L2">Source/);
  assert.match(html, /href="source.ts">Other/);
  assert.match(html, /href="source.ts">Source/);
  assert(!markdown.render(text, { relativePath: "docs/guide.md" }).includes("source.ts#L"));
});


test("a renamed export cannot borrow an unrelated same-named source declaration", async () => {
  const lookup = createDeclarationLineLookup(() => "export const original = 1;\nexport const renamedExport = 2;\n");
  const markdown = await createMarkdownRenderer(process.cwd(), {
    highlight: () => "",
    config(md) { sourceLineLinks(md, () => "source.ts", lookup); },
  });
  const html = markdown.render("### `renamedExport`\n\n[Source](source.ts)\n\n```ts\nconst original = 1;\n```\n",
    { relativePath: "docs/reference/example/index.md" });
  assert.match(html, /href="source.ts">Source/);
  assert(!html.includes("source.ts#L"));
});
