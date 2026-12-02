#!/usr/bin/env node
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createMarkdownRenderer } from "vitepress";
import { checkLinks, githubSlug, markdownPages } from "./lib/docs-links.mjs";
import { cliReferencePage } from "./lib/docs-cli-reference.mjs";
import { contractReferencePages } from "./lib/docs-contract-reference.mjs";
import { checkAdjacentDocBlocks, checkExportCoverage } from "./lib/docs-coverage.mjs";
import { checkHandwritten } from "./lib/docs-handwritten.mjs";
import { bindingsPage, packagesPage, referencePages } from "./lib/docs-reference.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const args = process.argv.slice(2);
const update = args.length === 1 && args[0] === "--update";
if (!update && args.length) throw new Error("Usage: node scripts/docs-check.mjs [--update]");

const problems = checkAdjacentDocBlocks(root);
const expected = new Map([...referencePages(root), ...contractReferencePages()]);
expected.set("docs/reference/cli/commands.md", cliReferencePage());
const pages = markdownPages(root);
expected.set("docs/reference/bindings.md", bindingsPage(root));
expected.set("docs/reference/packages.md", packagesPage(root, pages));
const retired = new Set([
  "docs/bindings.md",
  "docs/packages.md",
  "packages/spellkave-world-events/docs/contract-fields.md",
  "packages/spellkave-session/docs/player/tool-reference.md",
]);
problems.push(...checkExportCoverage(root, update));
if (update && problems.length) throw new Error(problems.join("\n"));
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
  if (expected.has(file) || (!file.startsWith("docs/reference/") && !retired.has(file))) continue;
  if (update) {
    rmSync(join(root, file));
    pages.delete(file);
  } else {
    problems.push(`${file}: obsolete generated documentation; run pnpm docs:generate`);
  }
}

const markdown = await createMarkdownRenderer(root, {
  anchor: { slugify: githubSlug },
  highlight: () => "",
});
problems.push(...checkLinks(root, pages, markdown));
if (!update) problems.push(...checkHandwritten(root, pages, markdown));

if (problems.length) {
  console.error(problems.join("\n"));
  process.exitCode = 1;
} else {
  console.log(update
    ? `Generated reference updated and links checked across ${pages.size} pages.`
    : `Generated docs, links, and hand-written names and TypeScript examples passed checks across ${pages.size} pages.`);
}
