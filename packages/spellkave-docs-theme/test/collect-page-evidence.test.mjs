import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, test } from "vitest";
import { collectPageEvidence } from "../internal/collect-page-evidence.mjs";

const roots = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { force: true, recursive: true }); });
const temporary = () => { const root = mkdtempSync(join(tmpdir(), "page-collector-")); roots.push(root); return root; };
const source = "docs/tutorial.md";
const versions = { cli: "1.2.3", server: "4.5.6" };
const digest = value => createHash("sha256").update(value).digest("hex");
const git = (root, ...args) => execFileSync("git", ["-c", "core.autocrlf=false", "-c", "core.attributesFile=/dev/null", "-c", "core.hooksPath=/dev/null", "-c", "commit.gpgsign=false", ...args], {
  cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
  env: { ...process.env, GIT_AUTHOR_DATE: "2026-01-01T00:00:00Z", GIT_COMMITTER_DATE: "2026-01-01T00:00:00Z",
    GIT_AUTHOR_NAME: "Fixture Author", GIT_AUTHOR_EMAIL: "fixture-author@example.invalid",
    GIT_COMMITTER_NAME: "Fixture Committer", GIT_COMMITTER_EMAIL: "fixture-committer@example.invalid" },
}).trim();
function fixture() {
  const root = temporary();
  git(root, "init", "--initial-branch=main");
  git(root, "config", "commit.gpgsign", "false");
  mkdirSync(join(root, "docs"));
  const write = bytes => writeFileSync(join(root, source), bytes);
  const commit = (bytes, message = "Change fixture page") => {
    write(bytes);
    git(root, "add", "--", source);
    git(root, "commit", "-m", message);
    return git(root, "rev-parse", "HEAD");
  };
  const initial = Buffer.from("# Tutorial\n");
  const revision = commit(initial, "Add fixture page\n\nAssisted-by: codex:fixture-model");
  const collect = (changes = {}, reader) => collectPageEvidence({ root, source, publicSources: [source], versions, ...changes }, reader);
  const record = (sequence, changes = {}) => ({
    schemaVersion: 1, kind: "run", id: `event-${sequence}`, sequence,
    source, revision, sha256: digest(initial), versions, method: "walkthrough", scope: "page", outcome: "pass", runId: `run-${sequence}`,
    walkthrough: { independent: true, contextId: `context-${sequence}`, text: "pass", endState: "pass", proofId: `proof-${sequence}` },
    ...changes,
  });
  return { root, initial, revision, write, commit, collect, record };
}

test("real Git edits expose exact blobs and safe assistance, never inferred reviews or tested versions", () => {
  const f = fixture();
  const second = f.commit("# Changed\r\n", "Edit page\n\nDiscussion of Assisted-by: claude in prose.\n\nOrdinary final paragraph.");
  const result = f.collect();
  assert.equal(result.target.revision, second);
  assert.equal(result.page, "revision-bound");
  assert.equal(result.target.sha256, digest("# Changed\r\n"));
  assert.deepEqual(result.git, { availability: "available", depth: "full", scope: "path" });
  assert.deepEqual(result.history.map(item => [item.method, item.revision, item.current]), [["edit", f.revision, false], ["edit", second, true]]);
  assert.equal(result.history[0].sha256, digest(f.initial));
  assert.equal(result.history[0].date, "2026-01-01T00:00:00.000Z");
  assert.ok(result.history.every(item => !Object.hasOwn(item, "actor") && !Object.hasOwn(item, "versions")));
  assert.deepEqual(result.attribution, [{ id: result.history[0].id, assistance: ["codex"] }]);
  assert.equal(result.status, "unverified");
  assert.doesNotMatch(JSON.stringify(result), /Fixture|example\.invalid|fixture-model|Discussion|Assisted-by/);
});

test("explicit reviews and scoped CI remain distinct from independent walkthrough execution", () => {
  const f = fixture();
  const records = [
    f.record(0, { kind: "review", explicit: true, method: "review", actor: "human", date: "2026-01-02T00:00:00.000Z" }),
    f.record(1, { kind: "ci", method: "build", scope: "page" }),
    f.record(2, { kind: "ci", method: "example", scope: "steps", outcome: "fail" }),
  ];
  const result = f.collect({ records });
  assert.deepEqual(result.history.map(item => item.method), ["edit", "review", "build", "example"]);
  assert.equal(result.status, "failed");
  assert.equal(result.streak, 0);
  assert.equal(result.history[1].actor, "human");
  assert.equal(result.history[1].runId, undefined);
  assert.equal(result.history[2].walkthrough, undefined);
  assert.equal(result.history[3].scope, "steps");
});

test("three independent passes verify, later failure stays visible and recovery needs three new passes", () => {
  const f = fixture();
  const records = [0, 1, 2].map(n => f.record(n));
  assert.equal(f.collect({ records }).status, "verified");
  const failure = f.record(3, { outcome: "fail", walkthrough: { ...f.record(3).walkthrough, endState: "fail" } });
  assert.equal(f.collect({ records: [...records, failure] }).status, "failed");
  const recovered = f.collect({ records: [...records, failure, ...[4, 5, 6].map(n => f.record(n))] });
  assert.equal(recovered.status, "verified");
  assert.equal(recovered.history.filter(item => item.outcome === "fail").length, 1);
});

test("reimports and shared independent contexts cannot manufacture three runs", () => {
  const f = fixture();
  const original = f.record(0);
  const result = f.collect({ records: [original, { ...original, id: "reimport", sequence: 1 }, f.record(2)] });
  assert.equal(result.streak, 2);
  assert.equal(result.history.length, 3); // Edit plus two original runs.
  const shared = [0, 1, 2].map(n => f.record(n, { walkthrough: { ...f.record(n).walkthrough, contextId: "same-context" } }));
  assert.equal(f.collect({ records: shared }).streak, 1);
});

test("conflicting run identities fail closed with a fixed privacy-safe error", () => {
  const f = fixture();
  assert.throws(() => f.collect({ records: [f.record(0), f.record(1, { runId: "run-0", outcome: "fail" })] }),
    { name: "TypeError", message: "Invalid internal page evidence" });
});

test("identical bytes at another source revision retain history but cannot verify the current revision", () => {
  const f = fixture();
  git(f.root, "commit", "--allow-empty", "-m", "Unrelated repository change");
  const records = [0, 1, 2].map(n => f.record(n));
  const result = f.collect({ records });
  assert.equal(result.status, "unverified");
  assert.equal(result.history.length, 4);
  assert.ok(result.history.every(item => !item.current));
  const current = f.collect({ records: records.map(item => ({ ...item, revision: git(f.root, "rev-parse", "HEAD") })) });
  assert.equal(current.status, "verified");
});

test("dirty bytes, including newline-only changes, cannot borrow committed attribution or passes", () => {
  const f = fixture();
  f.write("# Tutorial\r\n");
  const result = f.collect({ records: [0, 1, 2].map(n => f.record(n)) });
  assert.equal(result.status, "unverified");
  assert.ok(result.history.every(item => !item.current));
  assert.notEqual(result.target.sha256, result.history[0].sha256);
  assert.equal(result.page, "unbound");
  assert.equal(result.target.revision, undefined);
});

test("an explicitly selected older revision cannot bind different current working bytes", () => {
  const f = fixture();
  f.commit("# Later committed page\n");
  const result = f.collect({ revision: f.revision, records: [f.record(0)] });
  assert.equal(result.page, "unbound");
  assert.equal(result.target.revision, undefined);
  assert.equal(result.history.at(-1).current, false);
});

test("a claimed digest must match the exact blob at its revision", () => {
  const f = fixture();
  const result = f.collect({ records: [f.record(0, { sha256: digest("invented bytes") })] });
  assert.equal(result.rejected, 1);
  assert.equal(result.history.length, 1);
  assert.equal(result.status, "unverified");
});

test("changed text and tested versions preserve old failures without current credit", () => {
  const f = fixture();
  const records = [f.record(0, { outcome: "fail" })];
  const next = f.commit("# Next text\n");
  const result = f.collect({ versions: { ...versions, cli: "1.2.4" }, records });
  assert.equal(result.status, "unverified");
  assert.equal(result.history.at(-1).outcome, "fail");
  assert.equal(result.history.at(-1).current, false);
  assert.equal(result.target.revision, next);
});

test("the complete exact tested-version map is required", () => {
  const f = fixture();
  for (const tested of [{ cli: "1.2.3" }, { ...versions, sdk: "0.7.1" }, { ...versions, cli: "1.2.4" }]) {
    const result = f.collect({ records: [0, 1, 2].map(n => f.record(n, { versions: tested })) });
    assert.equal(result.status, "unverified");
    assert.equal(result.rejected, 0);
  }
});

test("valid version syntax does not authorize publication of arbitrary private version metadata", () => {
  const f = fixture();
  const records = [f.record(0, { versions: { ...versions, cli: "1.2.3-private.fixture-secret" }, outcome: "fail" })];
  const result = f.collect({ records });
  assert.equal(result.rejected, 0);
  assert.equal(result.history.at(-1).outcome, "fail");
  assert.equal(result.history.at(-1).current, false);
  assert.equal(result.history.at(-1).versions, undefined);
  assert.doesNotMatch(JSON.stringify(result), /private\.fixture-secret/);
});

test("trusted historical public version maps may be retained, without granting current credit", () => {
  const f = fixture();
  const old = { ...versions, cli: "1.2.2" };
  const result = f.collect({ publicVersions: [old], records: [f.record(0, { versions: { server: old.server, cli: old.cli } })] });
  assert.deepEqual(result.history.at(-1).versions, old);
  assert.equal(result.history.at(-1).current, false);
  assert.equal(result.status, "unverified");
});

test("missing optional facts remain absent despite arbitrary imported metadata", () => {
  const f = fixture();
  const result = f.collect({ records: [f.record(0, {
    date: "not a date", actor: "Fixture Private Person", reviewer: "fixture-author@example.invalid",
    transcript: "Bearer fixture-secret", path: "/private/fixture/home/secret", url: "https://example.invalid/?token=fixture-secret",
  })] });
  const item = result.history.at(-1);
  assert.ok(!Object.hasOwn(item, "date") && !Object.hasOwn(item, "actor"));
  assert.doesNotMatch(JSON.stringify(result), /Private Person|example\.invalid|Bearer|fixture-secret|\/private\/fixture|transcript/);
});

test("opaque event, run, context and proof identifiers cannot leak adversarial strings", () => {
  const f = fixture();
  const secret = "Bearer fixture-secret /private/fixture/home/log fixture-author@example.invalid <script>";
  const result = f.collect({ records: [f.record(0, {
    id: secret, runId: secret, walkthrough: { independent: true, contextId: secret, text: "pass", endState: "pass", proofId: secret, transcript: secret },
  })] });
  assert.equal(result.rejected, 0);
  assert.doesNotMatch(JSON.stringify(result), /Bearer|fixture-secret|private\/fixture|example\.invalid|script|transcript/);
  const item = result.history.at(-1);
  assert.match(item.id, /^[a-f0-9]{64}$/);
  assert.notEqual(item.id, item.runId);
  assert.notEqual(item.walkthrough.contextId, item.walkthrough.proofId);
});

test("unsafe assistance metadata is discarded and missing edit dates stay absent", () => {
  const f = fixture();
  f.commit("# Safe projection\n", "Change fixture\n\nAssisted-by: codex:fixture-safe-model\nAssisted-by: claude:Bearer fixture-secret\nAssisted-by: fixture-author@example.invalid");
  const result = f.collect({}, (root, args) => args.includes("--format=%cI") ? undefined : git(root, ...args));
  assert.ok(result.history.every(item => !Object.hasOwn(item, "date")));
  assert.deepEqual(result.attribution.at(-1).assistance, ["codex"]);
  assert.doesNotMatch(JSON.stringify(result), /fixture-safe-model|Bearer|fixture-secret|example\.invalid/);
});

test("partial, nonindependent and unknown walkthrough claims grant no execution credit", () => {
  const f = fixture();
  for (const change of [
    { scope: "steps" }, { outcome: "unknown" },
    { walkthrough: { ...f.record(0).walkthrough, independent: false } },
    { walkthrough: { ...f.record(0).walkthrough, endState: "unknown" } },
    { walkthrough: { ...f.record(0).walkthrough, proofId: undefined } },
  ]) {
    const result = f.collect({ records: [0, 1, 2].map(n => f.record(n, change)) });
    assert.equal(result.status, "unverified");
    assert.equal(result.rejected, 0);
  }
});

test("a refused parent blob lookup cannot invent an edit from identical bytes", () => {
  const f = fixture();
  // Real Git normally simplifies this commit away for the path. Supplying the
  // real empty commit here exercises the collector's defensive parent check.
  git(f.root, "commit", "--allow-empty", "-m", "No page edit");
  const head = git(f.root, "rev-parse", "HEAD");
  const result = f.collect({}, (root, args) => {
    if (args[0] === "log") return head;
    if (args[0] === "cat-file" && args[2] === `${f.revision}:${source}`) return undefined;
    return git(root, ...args);
  });
  assert.equal(result.history.length, 0);
});

for (const change of [
  { schemaVersion: 2 }, { sequence: -1 }, { sequence: 1.5 }, { scope: "/private/fixture/log" },
  { outcome: "Bearer fixture-secret" }, { method: "review", kind: "review", explicit: false },
  { method: "walkthrough", kind: "ci" }, { revision: "a".repeat(40) }, { revision: "HEAD" },
  { source: "docs/other.md" }, { versions: undefined }, { revision: undefined }, { sha256: undefined },
  { versions: {} }, { versions: { cli: "latest" } },
  { versions: { "fixture-author@example.invalid": "1.2.3" } }, { runId: "" },
  { walkthrough: { independent: "true", contextId: "c", text: "pass", endState: "pass" } },
]) {
  test(`invalid imports suppress verification: ${Object.keys(change).join(",")}:${JSON.stringify(change)}`, () => {
    const f = fixture();
    const result = f.collect({ records: [...[0, 1, 2].map(n => f.record(n)), f.record(3, change)] });
    assert.equal(result.rejected, 1);
    assert.equal(result.status, "unverified");
    assert.equal(result.streak, 0);
  });
}

test("untracked, missing and newly committed pages have honest attribution", () => {
  const f = fixture();
  writeFileSync(join(f.root, "docs/new.md"), "# New\n");
  const options = { source: "docs/new.md", publicSources: ["docs/new.md"] };
  const untracked = f.collect(options);
  assert.equal(untracked.history.length, 0);
  assert.equal(untracked.status, "unverified");
  assert.equal(untracked.target.revision, undefined);
  assert.equal(untracked.page, "unbound");
  git(f.root, "add", "--", "docs/new.md");
  git(f.root, "commit", "-m", "Add another page");
  assert.equal(f.collect(options).history.length, 1);
  assert.equal(f.collect(options).page, "revision-bound");
  rmSync(join(f.root, source));
  const missing = f.collect();
  assert.equal(missing.page, "unavailable");
  assert.equal(missing.target, undefined);
});

test("refused/unavailable Git and source archives omit revisions, dates and attribution", () => {
  const f = fixture();
  for (const reader of [() => undefined, () => { throw Error("Bearer fixture-secret /private/fixture/home"); }]) {
    const result = f.collect({ records: [f.record(0)] }, reader);
    assert.deepEqual(result.git, { availability: "unavailable", scope: "path" });
    assert.equal(result.target.revision, undefined);
    assert.equal(result.history.length, 0);
    assert.equal(result.rejected, 1);
    assert.doesNotMatch(JSON.stringify(result), /Bearer|private\/fixture/);
  }
  rmSync(join(f.root, ".git"), { recursive: true });
  assert.equal(f.collect().target.revision, undefined);
});

test("unrelated source/evidence revisions and a nested non-repository root are refused", () => {
  const f = fixture();
  const unrelated = git(f.root, "commit-tree", "HEAD^{tree}", "-m", "Unrelated root");
  assert.equal(f.collect({ revision: unrelated }).git.availability, "unavailable");
  assert.equal(f.collect({ records: [f.record(0, { revision: unrelated })] }).rejected, 1);
  mkdirSync(join(f.root, "nested/docs"), { recursive: true });
  writeFileSync(join(f.root, "nested", source), f.initial);
  assert.equal(f.collect({ root: join(f.root, "nested") }).git.availability, "unavailable");
});

test("a shallow boundary is not fabricated as an edit or dated attribution", () => {
  const f = fixture();
  const second = f.commit("# Second\n");
  const destination = join(temporary(), "clone");
  git(f.root, "clone", "--depth=1", pathToFileURL(f.root).href, destination);
  const shallow = f.collect({ root: destination });
  assert.deepEqual(shallow.git, { availability: "available", depth: "shallow", scope: "path" });
  assert.equal(shallow.history.length, 0);
  assert.deepEqual(shallow.attribution, []);
  const event = f.record(0, { revision: second, sha256: digest("# Second\n") });
  assert.equal(f.collect({ root: destination, records: [event] }).history.at(-1).method, "walkthrough");
  assert.equal(f.collect({ root: destination, records: [f.record(0)] }).rejected, 1);
  git(destination, "fetch", "--deepen=1", "origin");
  const deeper = f.collect({ root: destination });
  assert.equal(deeper.history.length, 1);
  assert.equal(deeper.history[0].revision, second);
});

test("path traversal, pathspecs, unallowlisted paths and symlink escapes cannot collect private files", () => {
  const f = fixture();
  for (const path of ["../secret.md", "/secret.md", "docs/../secret.md", "docs/:*.md", "docs/other.md", "docs\\secret.md"]) {
    assert.throws(() => f.collect({ source: path }), { name: "TypeError", message: "Invalid internal collector input" });
  }
  rmSync(join(f.root, source));
  const elsewhere = temporary();
  writeFileSync(join(elsewhere, "secret.md"), "Bearer fixture-secret");
  symlinkSync(join(elsewhere, "secret.md"), join(f.root, source));
  assert.equal(f.collect().page, "unavailable");
  rmSync(join(f.root, "docs"), { recursive: true });
  symlinkSync(elsewhere, join(f.root, "docs"));
  assert.equal(f.collect({ source: "docs/secret.md", publicSources: ["docs/secret.md"] }).page, "unavailable");
});

test("caller inputs remain unchanged and returned maps do not alias input records", () => {
  const f = fixture();
  const records = [f.record(0)];
  const before = structuredClone(records);
  const result = f.collect({ records });
  result.history.at(-1).versions.cli = "0.0.0";
  result.target.versions.cli = "0.0.1";
  assert.deepEqual(records, before);
  assert.equal(versions.cli, "1.2.3");
});
