import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, cpSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { beginDocsCheck } from "../lib/docs-check-evidence.mjs";
import { contentHash, generatedEvidence, referenceComparisons, referenceProvenance, revisionSnapshot } from "../lib/docs-generated-evidence.mjs";
import { pageEvidence } from "../lib/docs-page-evidence.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const source = "docs/reference/cli/commands.md";
const author = "packages/spellkave-world-manifest/docs/tool-reference.md";
const text = "# Example\n";
const sha256 = contentHash(text);
const revision = "a".repeat(40);
const build = { revision, dateTime: "2026-12-15T12:00:00.000Z", dateLabel: "2026-12-15 12:00 UTC" };
const page = { source, sha256, generated: true };
const checked = "2026-12-15T11:00:00.000Z";
const example = { source: author, sha256, scope: "offline-author-calls", calls: 4 };
function checksFor(s = source, e) {
  return { Result: "passed", Revision: revision, "Checked (UTC)": checked,
    "Generated references": referenceComparisons(root, new Map([[s, text]]), e) };
}
const input = { root, page, build, snapshot: revision, tracked: true };

test("allowlisted public sources and generator, with actual checkout API version", () => {
  const provenance = referenceProvenance(root, source);
  assert.equal(provenance.generator, "scripts/lib/docs-cli-reference.mjs");
  assert.deepEqual(provenance.sources, ["packages/spellkave-cli/src"]);
  assert.equal(provenance.apiVersion, undefined, "workspace 0.0.0 is not an API version");
  assert.equal(provenance.checkoutVersion, JSON.parse(readFileSync(join(root, "package.json"))).version);
  for (const s of ["/private/a.md", "../private.md", "docs/reference/private.md", "docs/reference/cli/../../secret.md"])
    assert.equal(referenceProvenance(root, s), undefined);
  assert.equal(referenceProvenance(root, "docs/reference/index.md").apiVersion, undefined);
});

test("private or unavailable package metadata is unknown without prose leakage", t => {
  const temp = mkdtempSync(join(tmpdir(), "reference-privacy-"));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  mkdirSync(join(temp, "packages/spellkave-cli"), { recursive: true });
  for (const manifest of [{ name: "private-person", version: "1.2.3" }, { name: "@spellkave/cli", version: "1.2.3-private-person" }]) {
    writeFileSync(join(temp, "packages/spellkave-cli/package.json"), JSON.stringify(manifest));
    const result = referenceProvenance(temp, source);
    assert.equal(result.apiVersion, undefined);
    assert.doesNotMatch(JSON.stringify(result), /private-person/);
  }
  assert.equal(referenceProvenance("/unavailable", source).apiVersion, undefined);
});

test("dated successful output comparison binds exact revision, bytes and provenance", () => {
  const result = generatedEvidence({ ...input, checks: checksFor() });
  assert.deepEqual(result.comparison, { date: checked, revision, sha256 });
  const html = pageEvidence({ page, build, generated: result, repository: "https://example.org/repo" });
  assert.match(html, /Output comparison passed 2026-12-15T11:00:00.000Z/);
  assert.match(html, new RegExp(`revision ${revision} · SHA-256 ${sha256}`));
  assert.match(html, /API version unknown/);
  assert.match(html, /Checkout SDK/);
  assert.match(html, /release artifact unproven/);
  assert.match(html, /Example execution unverified/);
  assert.match(html, /Built 2026-12-15 12:00 UTC/);
});

for (const [name, change] of [
  ["missing", c => undefined], ["failed", c => ({ ...c, Result: "failed" })],
  ["revision", c => ({ ...c, Revision: "b".repeat(40) })],
  ["future", c => ({ ...c, "Checked (UTC)": "2026-12-16T00:00:00.000Z" })],
  ["invalid date", c => ({ ...c, "Checked (UTC)": "today" })],
  ["content", c => ({ ...c, "Generated references": { [source]: { ...c["Generated references"][source], sha256: "b".repeat(64) } } })],
  ["provenance", c => ({ ...c, "Generated references": { [source]: { ...c["Generated references"][source], provenance: { generator: "/private/source" } } } })],
]) test(`${name} comparison is honestly unverified`, () => {
  const result = generatedEvidence({ ...input, checks: change(checksFor()) });
  assert.equal(result.comparison, undefined);
  assert.equal(result.example, undefined);
  assert.doesNotMatch(JSON.stringify(result), /private/);
});

test("dirty, unavailable or different build snapshot cannot reuse a pass", () => {
  for (const snapshot of [undefined, "", "b".repeat(40)])
    assert.equal(generatedEvidence({ ...input, snapshot, checks: checksFor() }).comparison, undefined);
});

test("only matching explicit scoped execution grants an example label", () => {
  const p = { ...page, source: author };
  const result = generatedEvidence({ ...input, page: p, checks: checksFor(author, example) });
  assert.deepEqual(result.example, { calls: 4 });
  const html = pageEvidence({ page: p, build, generated: result, repository: "https://example.org/repo" });
  assert.match(html, /Examples executed: 4 offline author tool calls/);
  assert.match(html, /live connection examples excluded/);
  for (const changes of [{ source }, { sha256: "b".repeat(64) }, { scope: "build" }, { calls: 0 }, { calls: "4" }]) {
    const checks = checksFor(author, { ...example, ...changes });
    assert.equal(generatedEvidence({ ...input, page: p, checks }).example, undefined);
  }
  // An unrelated page never inherits this execution, even with an injected receipt.
  const checks = checksFor();
  checks["Generated references"][source].example = example;
  assert.equal(generatedEvidence({ ...input, checks }).example, undefined);
  assert.equal(generatedEvidence({ ...input, page: { ...p, sha256: "c".repeat(64) }, checks: checksFor(author, example) }).example, undefined);
});

test("later failure invalidates the combined drift and example receipt", t => {
  const temp = mkdtempSync(join(tmpdir(), "reference-invalidation-"));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  mkdirSync(join(temp, ".vitepress/cache"), { recursive: true });
  writeFileSync(join(temp, ".vitepress/cache/docs-check.json"), JSON.stringify(checksFor(author, example)));
  beginDocsCheck(temp);
  assert.throws(() => readFileSync(join(temp, ".vitepress/cache/docs-check.json")), /ENOENT/);
});

// Page dates are read per path (scripts/lib/docs-source-date.mjs), one Git call
// per page, so they agree with Git's merge simplification. If that date pass
// grows past about 30 s, build a batched variant with per-path semantics.
test("the snapshot uses bounded Git invocations independent of page count", t => {
  const temp = mkdtempSync(join(tmpdir(), "reference-git-"));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const run = args => execFileSync("git", args, { cwd: temp, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  run(["init", "-q"]);
  for (let i = 0; i < 80; i++) writeFileSync(join(temp, `page-${i}.md`), `# Page ${i}\n`);
  run(["add", "."]);
  run(["-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-qm", "Fixture"]);
  let calls = 0;
  const read = (_root, args) => { calls++; return run(args); };
  // VitePress's transient config bundle is build output, not a source input.
  mkdirSync(join(temp, ".vitepress"));
  writeFileSync(join(temp, ".gitignore"), readFileSync(join(root, ".gitignore")));
  run(["add", ".gitignore"]);
  run(["-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-qm", "Ignore transient config bundle"]);
  writeFileSync(join(temp, ".vitepress/config.mjs.timestamp-123-abcd.mjs"), "// transient bundle\n");
  const snapshot = revisionSnapshot(temp, read);
  assert.match(snapshot, /^[a-f0-9]{40}$/);
  assert.equal(calls, 3);
  writeFileSync(join(temp, "page-1.md"), "changed\n");
  assert.equal(revisionSnapshot(temp, read), undefined);
  run(["checkout", "--", "page-1.md"]);
  writeFileSync(join(temp, "new.md"), "# Untracked\n");
  assert.equal(revisionSnapshot(temp, read), undefined, "untracked input cannot borrow HEAD");
  assert.equal(revisionSnapshot(temp, () => undefined), undefined);
});


test("real author generator emits execution receipt only after matching successful check", t => {
  const temp = mkdtempSync(join(tmpdir(), "reference-generator-"));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  mkdirSync(join(temp, "packages/spellkave-world-manifest/docs"), { recursive: true });
  cpSync(join(root, "packages/spellkave-world-manifest/docs/examples"), join(temp, "packages/spellkave-world-manifest/docs/examples"), { recursive: true });
  const bytes = readFileSync(join(root, author));
  writeFileSync(join(temp, author), bytes);
  const run = () => spawnSync(process.execPath, ["--import", import.meta.resolve("tsx"),
    join(root, "scripts/generate-authoring-tool-reference.ts"), "--check", "--evidence-fd=3"],
  { cwd: temp, stdio: ["ignore", "pipe", "pipe", "pipe"] });
  const passed = run();
  assert.equal(passed.status, 0, "real offline author examples and output comparison pass");
  const receipt = JSON.parse(passed.output[3].toString("utf8"));
  assert.equal(receipt.source, author);
  assert.equal(receipt.sha256, contentHash(bytes));
  assert.equal(receipt.scope, "offline-author-calls");
  assert.ok(receipt.calls > 0);
  writeFileSync(join(temp, author), "# stale output\n");
  const failed = run();
  assert.equal(failed.status, 1);
  assert.equal(failed.output[3].length, 0, "no successful receipt survives drift failure");
});


test("provenance links require an exact source snapshot and tracked tree/blob inventory", () => {
  const generated = generatedEvidence({ ...input, checks: checksFor() });
  const sourceKinds = new Map([[generated.generator, "blob"], [generated.sources[0], "tree"]]);
  const params = { page, build, generated, sourceKinds, repository: "https://example.org/repo" };
  const html = pageEvidence(params);
  assert.match(html, new RegExp(`/blob/${revision}/scripts/lib/docs-cli-reference.mjs`));
  assert.match(html, new RegExp(`/tree/${revision}/packages/spellkave-cli/src`));
  for (const changes of [{ build: { ...build, revision: "" } }, { generated: { ...generated, revision: undefined } }, { sourceKinds: new Map() }])
    assert.doesNotMatch(pageEvidence({ ...params, ...changes }), /href=/);
  assert.equal(generatedEvidence({ ...input, tracked: false, checks: checksFor() }).comparison, undefined);
});

test("known public API versions match exactly; changed API, source or generator invalidates evidence", t => {
  const temp = mkdtempSync(join(tmpdir(), "reference-version-"));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  mkdirSync(join(temp, "packages/spellkave-cli"), { recursive: true });
  const manifest = join(temp, "packages/spellkave-cli/package.json");
  writeFileSync(manifest, JSON.stringify({ name: "@spellkave/cli", version: "1.2.3" }));
  const checks = { ...checksFor(), "Generated references": referenceComparisons(temp, new Map([[source, text]])) };
  const current = { ...input, root: temp, checks };
  assert.equal(generatedEvidence(current).apiVersion, "1.2.3");
  assert.ok(generatedEvidence(current).comparison);
  writeFileSync(manifest, JSON.stringify({ name: "@spellkave/cli", version: "1.2.4" }));
  assert.equal(generatedEvidence(current).comparison, undefined);
  writeFileSync(manifest, JSON.stringify({ name: "@spellkave/cli", version: "1.2.3" }));
  for (const changes of [{ generator: "scripts/private.mjs" }, { sources: ["/private/input"] }]) {
    const altered = structuredClone(checks);
    Object.assign(altered["Generated references"][source].provenance, changes);
    assert.equal(generatedEvidence({ ...current, checks: altered }).comparison, undefined);
  }
  assert.equal(generatedEvidence({ ...current, page: { ...page, source: author } }).comparison, undefined);
});
