#!/usr/bin/env node
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createMarkdownRenderer } from "vitepress";
import { checkLinks, githubSlug, markdownPages } from "./lib/docs-links.mjs";
import { bindingsPage, packagesPage, referencePages } from "./lib/docs-reference.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const args = process.argv.slice(2);
const update = args.length === 1 && args[0] === "--update";
if (!update && args.length) throw new Error("Usage: node scripts/docs-check.mjs [--update]");

const expected = referencePages(root);
expected.set("docs/bindings.md", bindingsPage(root));
const pages = markdownPages(root);
for (const file of expected.keys()) pages.add(file);
pages.add("docs/packages.md");
expected.set("docs/packages.md", packagesPage(root, pages));
const problems = [];
for (const [file, content] of expected) {
  const path = join(root, file);
  if (update) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
    pages.add(file);
  } else if (!existsSync(path) || readFileSync(path, "utf8") !== content) {
    problems.push(`${file}: out of date; run pnpm docs:generate`);
  }
}
for (const file of pages) {
  if (!file.startsWith("docs/reference/") || expected.has(file)) continue;
  if (update) {
    rmSync(join(root, file));
    pages.delete(file);
  } else {
    problems.push(`${file}: obsolete API reference; run pnpm docs:generate`);
  }
}

const markdown = await createMarkdownRenderer(root, {
  anchor: { slugify: githubSlug },
  highlight: () => "",
});
problems.push(...checkLinks(root, pages, markdown));

if (problems.length) {
  console.error(problems.join("\n"));
  process.exitCode = 1;
} else {
  console.log(`Generated documentation and local links are consistent across ${pages.size} pages.`);
}
