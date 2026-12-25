// The SDK corpus and the page-history check must give a page the same source
// day: for a commit just after local midnight, and for a merge commit whose
// page differs from both parents.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { sdkPageUpdated } from "../../packages/spellkave-author-tools/scripts/docs-pages.ts";
import { sourceDate } from "../lib/docs-source-date.mjs";

test("a commit across midnight UTC gets the same UTC day in the corpus and the page-history check", () => {
  const root = mkdtempSync(join(tmpdir(), "sk-docs-page-dates-"));
  try {
    const git = (...args) => execFileSync("git", args, {
      cwd: root, encoding: "utf8",
      env: { ...process.env, GIT_AUTHOR_DATE: "2026-12-25T00:33:56+01:00", GIT_COMMITTER_DATE: "2026-12-25T00:33:56+01:00",
        GIT_AUTHOR_NAME: "docs", GIT_AUTHOR_EMAIL: "docs@example.invalid", GIT_COMMITTER_NAME: "docs", GIT_COMMITTER_EMAIL: "docs@example.invalid" },
    });
    git("init", "-q");
    writeFileSync(join(root, "page.md"), "# Page\n");
    git("add", "page.md");
    git("-c", "commit.gpgsign=false", "commit", "-q", "-m", "page");
    assert.equal(git("log", "-1", "--format=%cI").trim(), "2026-12-25T00:33:56+01:00");

    const corpus = sdkPageUpdated("page.md", root);
    const check = sourceDate(root, "page.md");
    assert.equal(corpus, "2026-12-24T23:33:56.000Z");
    assert.equal(check, corpus);
    assert.equal(corpus?.slice(0, 10), "2026-12-24");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a merge that changed a page on both sides gets the same day in the corpus and the page-history check", () => {
  const root = mkdtempSync(join(tmpdir(), "sk-docs-page-dates-"));
  try {
    const at = (date) => ({ ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date,
      GIT_AUTHOR_NAME: "docs", GIT_AUTHOR_EMAIL: "docs@example.invalid", GIT_COMMITTER_NAME: "docs", GIT_COMMITTER_EMAIL: "docs@example.invalid" });
    const git = (date, ...args) => execFileSync("git", ["-c", "commit.gpgsign=false", ...args], { cwd: root, encoding: "utf8", env: at(date) });
    const commit = (date, text, message) => {
      writeFileSync(join(root, "page.md"), text);
      git(date, "add", "page.md");
      git(date, "commit", "-q", "-m", message);
    };
    git("2026-12-20T12:00:00Z", "init", "-q", "-b", "main");
    commit("2026-12-20T12:00:00Z", "# Page\n", "base");
    git("2026-12-20T12:00:00Z", "checkout", "-q", "-b", "topic");
    commit("2026-12-25T00:33:56+01:00", "# Page\n\ntopic\n", "topic edit");
    git("2026-12-24T10:00:00Z", "checkout", "-q", "main");
    commit("2026-12-24T10:00:00Z", "# Page\n\nmain\n", "main edit");
    git("2026-12-25T01:24:17+01:00", "checkout", "-q", "topic");
    try { git("2026-12-25T01:24:17+01:00", "merge", "-q", "--no-ff", "main", "-m", "Merge main"); } catch { /* conflict, resolved below */ }
    writeFileSync(join(root, "page.md"), "# Page\n\ntopic\n\nmain\n");
    git("2026-12-25T01:24:17+01:00", "add", "page.md");
    git("2026-12-25T01:24:17+01:00", "commit", "-q", "--no-edit");
    assert.match(git("2026-12-25T01:24:17+01:00", "log", "-1", "--format=%P").trim(), /^\S+ \S+$/, "head is a merge");

    const corpus = sdkPageUpdated("page.md", root);
    const check = sourceDate(root, "page.md");
    // The merge produced the page's current text, so it is the source date.
    assert.equal(corpus, "2026-12-25T00:24:17.000Z");
    assert.equal(check, corpus);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("only docs-source-date.mjs reads a page's commit time", () => {
  // The corpus, the site config and the page-history check must not drift
  // apart again: any other reader of commit dates would be a fourth source.
  const repo = fileURLToPath(new URL("../..", import.meta.url));
  const files = execFileSync("git", ["ls-files", "--", "scripts", ".vitepress", "packages/*/scripts", "packages/*/src"], { cwd: repo, encoding: "utf8" })
    .split("\n").filter((file) => /\.(mjs|js|ts)$/.test(file) && !file.includes("__tests__/"));
  const readers = files.filter((file) => /%c[Ii]|%a[Ii]|committerDate|--date=/.test(readFileSync(join(repo, file), "utf8")));
  assert.deepEqual(readers, ["scripts/lib/docs-source-date.mjs"]);
});
