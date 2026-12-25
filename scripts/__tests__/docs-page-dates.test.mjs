// A page committed just after local midnight must carry the same day in the
// SDK corpus as in the page-history check: both read the commit time in UTC.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { sdkPageUpdated } from "../../packages/spellkave-author-tools/scripts/docs-pages.ts";
import { sourceDates } from "../lib/docs-generated-evidence.mjs";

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
    const check = sourceDates(root).get("page.md");
    assert.equal(corpus, "2026-12-24T23:33:56.000Z");
    assert.equal(check, corpus);
    assert.equal(corpus?.slice(0, 10), "2026-12-24");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
