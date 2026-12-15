import { test } from "node:test";
import assert from "node:assert/strict";
import { checkDate, pageEvidence, tutorialPasses } from "../lib/docs-page-evidence.mjs";

const page = { source: "pages/a #1.md", kind: "tutorial", quality: "tested", sha256: "a".repeat(64) };
const build = { revision: "c".repeat(40), dateTime: "2026-12-15T08:01:00.000Z", dateLabel: "2026-12-15 08:01 UTC" };
const input = { page, build, repository: "https://example.org/repo", tracked: true };
const record = { source: page.source, sha256: page.sha256, version: "0.7.1", date: "2026-12-14", result: "pass" };

test("source links pin the rendered revision and escape the actual path", () => {
  const html = pageEvidence(input);
  for (const route of ["commits", "blame"]) assert.ok(html.includes(`/${route}/${build.revision}/pages/a%20%231.md`));
  assert.match(html, /Walkthrough unverified/);
  assert.doesNotMatch(html, /Source updated|Docs checked/);
  assert.doesNotMatch(pageEvidence({ ...input, tracked: false }), /href=/);
  assert.equal(pageEvidence({ ...input, page: { kind: "overview" } }), "");
});

test("only matching, successful checks before the build count", () => {
  const checks = { Result: "passed", Revision: build.revision, "Checked (UTC)": "2026-12-15T07:58:00.000Z" };
  const checked = checkDate(checks, build);
  assert.equal(checked, "2026-12-15 07:58 UTC");
  for (const changes of [{ Result: "failed" }, { Revision: "old" }, { "Checked (UTC)": "tomorrow" },
    { "Checked (UTC)": "2026-12-16T08:00:00.000Z" }])
    assert.equal(checkDate({ ...checks, ...changes }, build), undefined);
  const html = pageEvidence({ ...input, checked, page: { source: "docs/reference/api.md", generated: true, updated: "2026-12-11" } });
  assert.match(html, /Source updated 2026-12-11/);
  assert.match(html, /Reference checked 2026-12-15 07:58 UTC/);
  assert.match(html, /Built 2026-12-15 08:01 UTC/);
  assert.doesNotMatch(html, /Walkthrough/);
});

test("a passing walkthrough is versioned and bound to the exact page", () => {
  const pass = tutorialPasses([record, { ...record, date: "2026-12-01" }], [page]).get(page.source);
  assert.match(pageEvidence({ ...input, pass }), /Last walkthrough pass 2026-12-14 · CLI 0.7.1/);
  assert.equal(tutorialPasses([{ ...record, result: "fail" }], [page]).size, 0);
  assert.equal(tutorialPasses([record], [{ ...page, sha256: "b".repeat(64) }]).size, 0);
  for (const changes of [{ source: "unknown.md" }, { sha256: "" }, { version: "<script>" }, { result: "partial" }, { date: "2026-02-30" }])
    assert.throws(() => tutorialPasses([{ ...record, ...changes }], [page]), /Invalid tutorial/);
});
