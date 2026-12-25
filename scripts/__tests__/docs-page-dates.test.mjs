// The SDK corpus and the page-history check must give a page the same source
// day: for a commit just after local midnight, and for a merge commit whose
// page differs from both parents.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { sdkPageUpdated } from "../../packages/spellkave-author-tools/scripts/docs-pages.ts";
import { collectPageEvidence } from "../../packages/spellkave-docs-theme/internal/collect-page-evidence.mjs";
import { pageEvidenceInventory } from "../../packages/spellkave-docs-theme/internal/page-evidence-inventory.mjs";
import { sourceCommits, sourceDate } from "../lib/docs-source-date.mjs";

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

// sk-6mkr: docs/reference/migration.md reached the same text on main and on a
// side branch a day later; the merge kept main's. The 'Source edited' list and
// the page date must both count main's commit only.
test("two branches that reach the same text: the edit list and the page date follow the commit the merge kept", () => {
  const root = mkdtempSync(join(tmpdir(), "sk-docs-same-text-"));
  try {
    const at = (date) => ({ ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date,
      GIT_AUTHOR_NAME: "docs", GIT_AUTHOR_EMAIL: "docs@example.invalid", GIT_COMMITTER_NAME: "docs", GIT_COMMITTER_EMAIL: "docs@example.invalid" });
    const git = (date, ...args) => execFileSync("git", ["-c", "commit.gpgsign=false", ...args], { cwd: root, encoding: "utf8", env: at(date) }).trim();
    const commit = (date, text, message) => {
      writeFileSync(join(root, "docs/page.md"), text);
      git(date, "add", "docs/page.md");
      git(date, "commit", "-q", "-m", message);
      return git(date, "rev-parse", "HEAD");
    };
    git("2026-12-10T12:00:00Z", "init", "-q", "-b", "main");
    execFileSync("mkdir", ["-p", join(root, "docs")]);
    const base = commit("2026-12-10T12:00:00Z", "# Page\n", "base");
    git("2026-12-10T12:00:00Z", "checkout", "-q", "-b", "topic");
    commit("2026-12-12T07:51:00Z", "# Page\n\nfirst step\n", "topic step");
    const side = commit("2026-12-12T07:51:04Z", "# Page\n\nsame text\n", "topic reaches the text");
    git("2026-12-11T12:45:30Z", "checkout", "-q", "main");
    const kept = commit("2026-12-11T12:45:30Z", "# Page\n\nsame text\n", "main reaches the text");
    git("2026-12-12T09:00:00Z", "merge", "-q", "--no-ff", "topic", "-m", "Merge topic");
    assert.equal(git("2026-12-12T09:00:00Z", "rev-parse", `HEAD:docs/page.md`), git("2026-12-12T09:00:00Z", "rev-parse", `${side}:docs/page.md`));

    assert.deepEqual(sourceCommits(root, "docs/page.md")?.map((item) => item.id), [kept, base]);
    assert.equal(sourceDate(root, "docs/page.md"), "2026-12-11T12:45:30.000Z");
    const options = { root, source: "docs/page.md", publicSources: ["docs/page.md"], versions: { sdk: "0.10.0" } };
    const reader = pageEvidenceInventory({ root, publicSources: ["docs/page.md"] });
    assert.equal(reader.sourceRevisions.get("docs/page.md"), kept);
    for (const evidence of [collectPageEvidence({ ...options, revision: kept }, reader), collectPageEvidence({ ...options, revision: kept })]) {
      const edits = evidence.history.filter((item) => item.method === "edit");
      assert.deepEqual(edits.map((item) => item.revision), [base, kept], "the side branch is no edit of this page");
      assert.equal(edits.at(-1).date, sourceDate(root, "docs/page.md"), "the newest edit is the page date");
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// The batch inventory rebuilds Git's simplification; its log must name the
// same commits as `git log -- path`, also for a merge that kept a non-first
// parent's text and for an octopus merge.
test("the inventory lists the commits git log -- path lists, for a second-parent and an octopus merge", () => {
  const root = mkdtempSync(join(tmpdir(), "sk-docs-merge-shapes-"));
  try {
    const at = (date) => ({ ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date,
      GIT_AUTHOR_NAME: "docs", GIT_AUTHOR_EMAIL: "docs@example.invalid", GIT_COMMITTER_NAME: "docs", GIT_COMMITTER_EMAIL: "docs@example.invalid" });
    let minute = 0;
    const git = (...args) => execFileSync("git", ["-c", "commit.gpgsign=false", ...args], { cwd: root, encoding: "utf8",
      env: at(`2026-12-20T12:${String(minute++).padStart(2, "0")}:00Z`) }).trim();
    const write = (file, text) => { writeFileSync(join(root, file), text); git("add", file); };
    execFileSync("mkdir", ["-p", join(root, "docs")]);
    git("init", "-q", "-b", "main");
    write("docs/page.md", "# Page\n"); git("commit", "-q", "-m", "base");
    // A merge that takes the second parent's page.
    git("checkout", "-q", "-b", "topic");
    write("docs/page.md", "# Page\n\ntopic\n"); git("commit", "-q", "-m", "topic edit");
    git("checkout", "-q", "main");
    write("docs/page.md", "# Page\n\nmain\n"); git("commit", "-q", "-m", "main edit");
    try { git("merge", "-q", "--no-ff", "topic", "-m", "take topic"); } catch { /* conflict */ }
    write("docs/page.md", "# Page\n\ntopic\n"); git("commit", "-q", "--no-edit");
    // An octopus merge whose page equals its third parent's.
    for (const name of ["a", "b"]) {
      git("checkout", "-q", "-b", name, "main");
      if (name === "a") write("other.md", "a\n"); else write("docs/page.md", "# Page\n\nb\n");
      git("commit", "-q", "-m", `${name} edit`);
    }
    git("checkout", "-q", "main");
    git("merge", "-q", "--no-ff", "a", "b", "-m", "octopus");
    assert.equal(git("log", "-1", "--format=%P").split(" ").length, 3, "head is an octopus");

    const expected = sourceCommits(root, "docs/page.md").map((item) => item.id).sort();
    const reader = pageEvidenceInventory({ root, publicSources: ["docs/page.md"] });
    const head = git("rev-parse", "HEAD");
    const listed = reader(root, ["log", "--topo-order", "--format=%H %cI", head, "--", "docs/page.md"])
      .split("\n").filter(Boolean).map((line) => line.split(" ")[0]).sort();
    assert.deepEqual(listed, expected);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// Every tracked script that reads a commit or file time, with the reason it may.
// A new reader of page dates must use scripts/lib/docs-source-date.mjs.
const TIME_READERS = new Map([
  ["scripts/lib/docs-source-date.mjs", "The one page-date function: corpus, site config and page-history check."],
  ["packages/spellkave-docs-theme/internal/collect-page-evidence.mjs", "Dates each 'Source edited' commit; the commits come from sourceCommits (sk-6mkr)."],
  ["packages/spellkave-docs-theme/internal/page-evidence-inventory.mjs", "Batch-reads commit dates for the same commits sourceCommits names, without one Git call per page (sk-6mkr)."],
  [".vitepress/config.mjs", "Reads the last tag's creatordate for the build-info panel; page dates come from sourceDate."],
  ["packages/spellkave-tool-contracts/scripts/git-baseline.ts", "cat-file --batch reads blob contents for the contract baseline; no date."],
  ["packages/spellkave-tool-contracts/src/git-batch.ts", "Frames git cat-file --batch output; no date."],
  ["packages/spellkave-agent-observability/src/node.ts", "File mtime orders rotated observability logs; no page date."],
  ["packages/spellkave-author-tools/src/node/authoring/local-target.ts", "File mtime detects a changed local target; no page date."],
  ["packages/spellkave-author-tools/src/node/workspace.ts", "File mtime ages a workspace lock; no page date."],
  ["packages/spellkave-cli/src/update-check.ts", "File mtime ages the update-check lock; no page date."],
  ["packages/spellkave-host/src/node/author-findings.ts", "File mtime ages the author-findings lock; no page date."],
  ["packages/spellkave-player-mcp/src/tiles.ts", "File mtime feeds a tile ETag; no page date."],
  ["packages/spellkave-world-client/src/core/oidc.ts", "File mtime ages the OIDC refresh locks; no page date."],
  ["packages/spellkave-world-client/src/core/private-file.ts", "File mtime ages an abandoned temp file; no page date."],
]);
// Best effort: this catches the known spellings, not every way to read a date
// (plain git log, --since, stat -c or a workflow file still slip past).
// Git date placeholders (%ad %aD %ar %at %ai %aI %as %ah and the %c forms),
// --date (not --date-order), ref date fields in any case (committerDate,
// creatordate, taggerdate), the CommitDate:/AuthorDate: lines of
// --pretty=fuller, the raw commit of --pretty=raw and cat-file, VitePress
// lastUpdated, and file times (mtime, ctime, birthtime, Python getmtime).
// Only the words ignore case: %Cred is a colour, not a date.
const TIME_READ = /%[ac][dDrtiIsh]|--date(?![-\w])|\b(?:[Cc]ommit(?:ter)?|[Aa]uthor|[Cc]reator|[Tt]agger)[Dd]ate\b|\bfuller\b|pretty=raw\b|\bcat-file\b|\blastUpdated\b|\b(?:[mc]|birth)time(?:Ms)?\b|\bgetmtime\b/;
const SCRIPT = /\.(?:mjs|cjs|js|ts|mts|cts|sh|bash|py)$/;
// Extensionless scripts under scripts/ count when they start with a shebang.
const scanned = (repo, file) => SCRIPT.test(file)
  || (/^scripts\/(?:[^/]+\/)*[^/.]+$/.test(file) && readFileSync(join(repo, file), "utf8").startsWith("#!"));

test("the best-effort time-read pattern sees each known spelling and leaves colours alone", () => {
  for (const reader of ["--format=%cI", "--format=%ad", "--date=iso", "--sort=-committerdate", "{ committerDate }",
    "--pretty=fuller", "/^CommitDate:/", "AuthorDate: x", "lastUpdated: true", "statSync(p).mtimeMs", "ctime",
    "os.path.getmtime(p)", "stat.birthtime", "--sort=-creatordate", "%(taggerdate)", "git log -1 --pretty=raw", "git cat-file -p HEAD"])
    assert.match(reader, TIME_READ, reader);
  for (const other of ["--format=%Cred%h%Creset", "--format=%H%x00%P", "commits", "author", "update", "fully", "--date-order"])
    assert.doesNotMatch(other, TIME_READ, other);
  for (const file of ["scripts/x.sh", "scripts/x.bash", "scripts/x.py", "scripts/x.mts"]) assert.match(file, SCRIPT, file);
});

test("only named files read a commit or file time in a known spelling, each with its reason", () => {
  const repo = fileURLToPath(new URL("../..", import.meta.url));
  const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], { cwd: repo, encoding: "utf8" }).split("\n")
    .filter((file) => !/(?:^|\/)(?:__tests__|test)\//.test(file) && existsSync(join(repo, file)) && scanned(repo, file));
  const readers = files.filter((file) => TIME_READ.test(readFileSync(join(repo, file), "utf8")));
  assert.deepEqual(readers.sort(), [...TIME_READERS.keys()].sort());
});
