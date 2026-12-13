#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { compareCorpora, formatReport, readCorpus } from "./lib/docs-release-corpus.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const registry = "https://registry.npmjs.org/";
async function get(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`npm download failed: HTTP ${response.status}`);
  return response;
}

// Latest means npm's stable `latest` tag, matching a fresh unpinned CLI install.
// Read the CLI manifest first so an independently published author-tools version
// cannot be mistaken for the corpus a released CLI actually uses.
async function report() {
  if (process.argv.length !== 2) throw new Error("Usage: pnpm docs:release-corpus");
  // The scheduled job checks out main; local runs compare the current checkout.
  const mainRevision = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  const main = readCorpus(readFileSync(join(root, "packages/spellkave-author-tools/src/docs-pages.generated.ts"), "utf8"));
  const cli = await (await get(`${registry}@spellkave%2fcli/latest`)).json();
  if (cli.name !== "@spellkave/cli" || typeof cli.version !== "string") throw new Error("Unexpected CLI package manifest");
  const version = cli.dependencies?.["@spellkave/author-tools"];
  if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version ?? "")) {
    throw new Error("Released CLI must pin an exact author-tools version");
  }
  const manifest = await (await get(`${registry}@spellkave%2fauthor-tools/${version}`)).json();
  if (manifest.name !== "@spellkave/author-tools" || manifest.version !== version) throw new Error("Unexpected corpus package manifest");
  const url = new URL(manifest.dist?.tarball);
  if (url.origin !== new URL(registry).origin) throw new Error("Corpus tarball must come from the public npm registry");
  const bytes = Buffer.from(await (await get(url)).arrayBuffer());
  const integrity = manifest.dist?.integrity;
  if (typeof integrity !== "string" || !integrity.startsWith("sha512-") ||
      `sha512-${createHash("sha512").update(bytes).digest("base64")}` !== integrity) {
    throw new Error("Corpus tarball integrity check failed");
  }
  // No install, extraction to disk, lifecycle scripts, eval or module imports.
  const temporary = mkdtempSync(join(tmpdir(), "sk-docs-release-"));
  try {
    const archive = join(temporary, "corpus.tgz");
    writeFileSync(archive, bytes);
    const text = execFileSync("tar", ["-xOzf", archive, "--", "package/dist/docs-pages.generated.js"], {
      encoding: "utf8", maxBuffer: 64 * 1024 * 1024,
    });
    const difference = compareCorpora(main, readCorpus(text));
    process.stdout.write(formatReport({ cliVersion: cli.version, corpusVersion: version, mainRevision, difference }));
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}

try {
  await report();
} catch (error) {
  console.error(`Released docs corpus check failed: ${error.message}`);
  process.exitCode = 1;
}
