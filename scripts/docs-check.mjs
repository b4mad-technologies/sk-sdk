#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createMarkdownRenderer } from "vitepress";
import { beginDocsCheck } from "./lib/docs-check-evidence.mjs";
import { referenceComparisons, revisionSnapshot } from "./lib/docs-generated-evidence.mjs";
import { documentationSidebars, kindListedPages } from "./lib/docs-sidebar.mjs";
import { checkLinks, githubSlug, markdownPages } from "./lib/docs-links.mjs";
import { contractReferencePages } from "./lib/docs-contract-reference.mjs";
import { cliReferencePage } from "./lib/docs-cli-reference.mjs";
import { historicalWalkthroughPages } from "./lib/docs-historical.mjs";
import { modelViewPages } from "./lib/docs-model-view.mjs";
import { checkAdjacentDocBlocks, checkExportCoverage } from "./lib/docs-coverage.mjs";
import { checkHandwritten } from "./lib/docs-handwritten.mjs";
import { bindingsPage, packagesPage, referencePages } from "./lib/docs-reference.mjs";
import { checkDocsVocabulary } from "./lib/docs-vocabulary.mjs";
import { privateLinkDefects } from "./lib/docs-private-links.mjs";
import { checkTutorials } from "./lib/docs-tutorials.mjs";
import { TUTORIAL_IDS } from "../packages/spellkave-cli/src/tutorial-operations.ts";
import { DOCS_PAGES } from "../packages/spellkave-author-tools/src/docs-pages.generated.ts";

const root = fileURLToPath(new URL("../", import.meta.url));
// Invalidate evidence before any check can fail, including generator failures.
beginDocsCheck(root);
const snapshot = revisionSnapshot(root);
const args = process.argv.slice(2);
const update = args.length === 1 && args[0] === "--update";
if (!update && args.length) throw new Error("Usage: node scripts/docs-check.mjs [--update]");

// The authoring reference executes tool examples, so use its dedicated generator.
// This also makes the existing CI docs:check step gate authoring reference drift.
const authoringReference = spawnSync(process.execPath, [
  "--import", "tsx", "scripts/generate-authoring-tool-reference.ts",
  ...(update ? [] : ["--check", "--evidence-fd=3"]),
], { cwd: root, stdio: ["inherit", "inherit", "inherit", "pipe"] });
if (authoringReference.error) throw authoringReference.error;
if (authoringReference.status !== 0) process.exit(authoringReference.status ?? 1);
const authorExample = !update && authoringReference.output[3]?.length
  ? JSON.parse(authoringReference.output[3].toString("utf8")) : undefined;
if (update) {
  // tool-reference.md is a corpus input. Refresh its digest before rendering
  // API pages that expose authoringCorpusRevision, so one generation is enough.
  const corpus = spawnSync(process.execPath, ["scripts/generate-authoring-corpus.ts", "--prepare"], {
    cwd: root, stdio: "inherit",
  });
  if (corpus.error) throw corpus.error;
  if (corpus.status !== 0) process.exit(corpus.status ?? 1);
}

const expected = new Map([...referencePages(root), ...contractReferencePages(), ...historicalWalkthroughPages(root), ...modelViewPages()]);
expected.set("docs/reference/cli/commands.md", cliReferencePage());
const pages = markdownPages(root);
expected.set("docs/reference/bindings.md", bindingsPage(root));
expected.set("docs/reference/packages.md", packagesPage(root, new Set([...pages, ...expected.keys()])));
const retired = new Set([
  "docs/bindings.md",
  "docs/packages.md",
  "packages/spellkave-world-model/docs/contract-fields.md",
  "packages/spellkave-host/docs/player/tool-reference.md",
]);
const problems = [...checkAdjacentDocBlocks(root), ...checkExportCoverage(root, update)];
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

// All generated reference routes must participate in navigation exactly once.
// These files have no README rewrites; use the same canonical index routes as the viewer.
try {
  documentationSidebars(root, pages, (file) =>
    "/" + file.replace(/\.md$/, "").replace(/(^|\/)index$/, "$1"));
} catch (error) {
  problems.push(error.message);
}

const markdown = await createMarkdownRenderer(root, {
  anchor: { slugify: githubSlug },
  highlight: () => "",
});
const served = new Set(DOCS_PAGES.map((page) => page.source_path));
// Worked-example walkthroughs merge into concept pages in the corpus, but their
// links are still SDK-owned served prose and need the same check.
const owned = new Set([...pages].filter((file) =>
  served.has(file) ||
  file.startsWith("packages/spellkave-world-manifest/docs/examples/")));
problems.push(...privateLinkDefects(root, markdown));
problems.push(...checkLinks(root, pages, markdown, kindListedPages(pages), served, owned));
problems.push(...checkTutorials(root, pages, TUTORIAL_IDS));
problems.push(...checkDocsVocabulary(root, pages, DOCS_PAGES));
if (!update) problems.push(...checkHandwritten(root, pages, markdown));

if (problems.length) {
  console.error(problems.join("\n"));
  process.exitCode = 1;
} else {
  if (!update) {
    const directory = join(root, ".vitepress/cache");
    mkdirSync(directory, { recursive: true });
    writeFileSync(join(directory, "docs-check.json"), JSON.stringify({
      "Last recorded command": "node --import tsx scripts/docs-check.mjs",
      Result: "passed", Revision: snapshot === revisionSnapshot(root) ? snapshot : undefined,
      "Generated references": referenceComparisons(root, new Map([...expected,
        ["packages/spellkave-world-manifest/docs/tool-reference.md", readFileSync(join(root, "packages/spellkave-world-manifest/docs/tool-reference.md"), "utf8")],
      ]), authorExample),
      "Checked (UTC)": new Date().toISOString(),
      Checks: "generated reference, export coverage, links, sidebar, private repository links, tutorials, vocabulary, hand-written examples",
    }, null, 2) + "\n");
  }
  console.log(update
    ? `Generated reference updated and links checked across ${pages.size} pages.`
    : `Generated docs, links, and hand-written names and TypeScript examples passed checks across ${pages.size} pages.`);
}
