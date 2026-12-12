import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import ts from "typescript";
import { createMarkdownRenderer } from "vitepress";
import { checkAdjacentDocBlocks, checkExportCoverage } from "../lib/docs-coverage.mjs";
import { contractDescription } from "../lib/docs-contract-descriptions.mjs";
import { checkLinks, githubSlug } from "../lib/docs-links.mjs";
import { exportCoverage, workspaceAnalysis } from "../lib/docs-reference.mjs";
import { TOOL_CONTRACTS } from "../../packages/spellkave-tool-contracts/src/metadata.ts";

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "sk-docs-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const write = (file, content) => {
    mkdirSync(join(root, file, ".."), { recursive: true });
    writeFileSync(join(root, file), content);
  };
  return { root, write };
}

test("umbrella reachability rejects disconnected cycles, then accepts a transitive link", async (t) => {
  const { root, write } = fixture(t);
  const pages = new Set(["docs/README.md", "docs/a.md", "docs/b.md"]);
  write("docs/README.md", "# Docs\n");
  write("docs/a.md", "# A\n\n[B](b.md)\n");
  write("docs/b.md", "# B\n\n[A](a.md)\n");
  const markdown = await createMarkdownRenderer(root, { anchor: { slugify: githubSlug }, highlight: () => "" });
  assert.deepEqual(checkLinks(root, pages, markdown), [
    "docs/a.md: unreachable from docs/README.md",
    "docs/b.md: unreachable from docs/README.md",
  ]);
  write("docs/README.md", "# Docs\n\n[A](a.md)\n");
  assert.deepEqual(checkLinks(root, pages, markdown), []);
});

test("a page another index lists starts the reachability walk too", async (t) => {
  const { root, write } = fixture(t);
  const pages = new Set(["docs/README.md", "docs/a.md", "docs/b.md"]);
  write("docs/README.md", "# Docs\n");
  write("docs/a.md", "# A\n\n[B](b.md)\n");
  write("docs/b.md", "# B\n");
  const markdown = await createMarkdownRenderer(root, { anchor: { slugify: githubSlug }, highlight: () => "" });
  assert.deepEqual(checkLinks(root, pages, markdown, ["docs/a.md"]), []);
  assert.deepEqual(checkLinks(root, pages, markdown, ["docs/b.md"]), ["docs/a.md: unreachable from docs/README.md"]);
});

test("adjacent TSDoc is rejected while context comments and declarations separate blocks", (t) => {
  const { root, write } = fixture(t);
  write("packages/example/src/index.ts", "/** File context. */\n\n/** Export description. */\nexport const value = 1;\n");
  assert.equal(checkAdjacentDocBlocks(root).length, 1);
  write("packages/example/src/index.ts", "/* File context. */\n/** Export description. */\nexport const value = 1;\n/** Another description. */\nexport const other = 2;\n");
  write("packages/example/dist/index.ts", "/** Ignored. */\n/** Output. */\n");
  write("packages/example/src/example.ts", "const example = `\n/** Example context. */\n/** Example description. */\n`;\n");
  assert.deepEqual(checkAdjacentDocBlocks(root), []);
});

test("coverage counts unique owned symbols across aliases and ratchets without raising limits", (t) => {
  const { root, write } = fixture(t);
  write("packages/example/package.json", JSON.stringify({
    name: "@spellkave/cli-plugin",
    exports: { ".": "./src/index.ts", "./alias": "./src/alias.ts" },
  }));
  write("packages/example/src/index.ts", "/** Described. */\nexport const value = 1;\nexport const missing = 2;\n");
  write("packages/example/src/alias.ts", 'export { value as renamed, missing } from "./index";\n');
  write("packages/program/package.json", JSON.stringify({
    name: "@spellkave/player-mcp", exports: { ".": "./src/index.ts" },
  }));
  write("packages/program/src/index.ts", "export const internal = 1;\n");
  assert.equal(exportCoverage(root).has("@spellkave/player-mcp"), false);
  mkdirSync(join(root, "scripts/lib"), { recursive: true });
  assert.deepEqual(exportCoverage(root).get("@spellkave/cli-plugin"), { documented: 1, total: 2 });
  assert.match(checkExportCoverage(root, false)[0], /missing export coverage baseline/);
  assert.deepEqual(checkExportCoverage(root, true), []);
  const baseline = join(root, "scripts/lib/docs-coverage-baseline.json");
  assert.equal(JSON.parse(readFileSync(baseline, "utf8"))["@spellkave/cli-plugin"], 1);
  // A stricter accepted baseline must reject a regression even during generation.
  writeFileSync(baseline, '{"@spellkave/cli-plugin":0}\n');
  assert.match(checkExportCoverage(root, true)[0], /undocumented exports increased by 1/);
  assert.equal(JSON.parse(readFileSync(baseline, "utf8"))["@spellkave/cli-plugin"], 0);
  // An older loose baseline tightens to the actual count on generation.
  writeFileSync(baseline, '{"@spellkave/cli-plugin":5}\n');
  assert.deepEqual(checkExportCoverage(root, true), []);
  assert.equal(JSON.parse(readFileSync(baseline, "utf8"))["@spellkave/cli-plugin"], 1);
});

test("contract descriptions follow schema identity and Static<typeof schema>, not guessed names", () => {
  const root = process.cwd();
  const { program } = workspaceAnalysis(root);
  const checker = program.getTypeChecker();
  const file = program.getSourceFile(join(root, "packages/spellkave-tool-contracts/src/schemas.ts"));
  const symbols = new Map(checker.getExportsOfModule(checker.getSymbolAtLocation(file)).map((alias) => {
    const symbol = alias.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(alias) : alias;
    return [alias.name, symbol];
  }));
  const description = TOOL_CONTRACTS.find(({ name }) => name === "spellkave_offer_control").description;
  assert.equal(contractDescription(symbols.get("OFFER_CONTROL_PARAMS"), checker), description);
  assert.equal(contractDescription(symbols.get("SPELLKAVE_OFFER_CONTROL_TOOL"), checker), description);
  assert.equal(contractDescription(symbols.get("CONTROL_TOKEN_PARAMS"), checker), "");
  const aliases = [...symbols.values()].filter((symbol) => symbol.declarations?.some((node) =>
    ts.isTypeAliasDeclaration(node) && ts.isTypeReferenceNode(node.type)
    && node.type.typeName.getText() === "Static"));
  assert(aliases.some((symbol) => contractDescription(symbol, checker)), "a Static<typeof schema> alias inherits its contract");
});

test("served pages reject existing unserved files and accept served pages and public URLs", async (t) => {
  const { root, write } = fixture(t);
  const pages = new Set(["docs/README.md", "docs/served.md", "docs/checkout.md"]);
  const served = new Set(["docs/README.md", "docs/served.md"]);
  write("docs/README.md", "# Docs\n\n[Checkout](checkout.md)\n\n[File](notes.txt)\n");
  write("docs/served.md", "# Served\n");
  write("docs/checkout.md", "# Checkout\n");
  write("docs/notes.txt", "Exists only in the checkout");
  const markdown = await createMarkdownRenderer(root, { anchor: { slugify: githubSlug }, highlight: () => "" });
  assert.deepEqual(checkLinks(root, pages, markdown, ["docs/served.md"], served), [
    "docs/README.md:3: unserved link target checkout.md; link a served page or a public URL",
    "docs/README.md:5: unserved link target notes.txt; link a served page or a public URL",
  ]);
  write("docs/README.md", "# Docs\n\n[Served](served.md#served)\n\n[Public](https://sdk-docs.spellkave.com/docs/checkout)\n");
  assert.deepEqual(checkLinks(root, pages, markdown, ["docs/checkout.md"], served), []);
  write("docs/README.md", "# Docs\n\n[Missing](served.md#missing)\n");
  assert.match(checkLinks(root, pages, markdown, ["docs/checkout.md"], served)[0], /missing anchor/);
  // Merged walkthroughs can link to their own headings even though only the
  // concept page has a distinct corpus route.
  write("docs/checkout.md", "# Checkout\n\n[Local](#checkout)\n");
  write("docs/README.md", "# Docs\n");
  assert.deepEqual(checkLinks(root, pages, markdown, ["docs/checkout.md", "docs/served.md"], served,
    new Set([...served, "docs/checkout.md"])), []);
});
