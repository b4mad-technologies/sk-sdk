import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "vitest";
import { packSdkNpm } from "../../../scripts/pack-sdk-npm.mjs";
import { evaluatePageEvidence } from "../internal/page-evidence.mjs";

const digest = text => createHash("sha256").update(text).digest("hex");
const current = { source: "docs/tutorial.md", sha256: digest("# Tutorial\n"), versions: { cli: "1.2.3", server: "4.5.6" } };
const run = (sequence, changes = {}) => ({
  schemaVersion: 1, id: `event-${sequence}`, sequence, method: "walkthrough", ...structuredClone(current),
  outcome: "pass", scope: "page", runId: `run-${sequence}`,
  walkthrough: { independent: true, contextId: `context-${sequence}`, text: "pass", endState: "pass", proofId: `proof-${sequence}` },
  ...changes,
});
const proof = changes => ({ ...run(1).walkthrough, ...changes });
const event = (sequence, method, changes = {}) => {
  const item = run(sequence, { method, ...changes });
  delete item.walkthrough;
  if (["edit", "review"].includes(method)) delete item.runId;
  return item;
};
const evaluate = records => evaluatePageEvidence(current, records);

test("missing evidence cannot verify a page", () => {
  assert.deepEqual(evaluatePageEvidence(current), { status: "unverified", streak: 0, history: [] });
});

test("revision-bound targets require the exact revision in addition to bytes and versions", () => {
  const revision = "a".repeat(40);
  const target = { ...current, revision };
  for (const binding of [undefined, "b".repeat(40)]) {
    const result = evaluatePageEvidence(target, [1, 2, 3].map(i => run(i, { revision: binding })));
    assert.equal(result.status, "unverified");
    assert.ok(result.history.every(item => !item.current));
  }
  assert.equal(evaluatePageEvidence(target, [1, 2, 3].map(i => run(i, { revision }))).status, "verified");
  assert.throws(() => evaluatePageEvidence({ ...current, revision: "HEAD" }), TypeError);
  assert.throws(() => evaluate([run(1, { revision: "invalid" })]), TypeError);
});

test("edits can omit unknown tested versions without implying execution", () => {
  const edit = event(1, "edit");
  delete edit.versions;
  const result = evaluate([edit]);
  assert.equal(result.history[0].versions, undefined);
  assert.equal(result.history[0].current, true);
  assert.equal(result.status, "unverified");
  assert.throws(() => evaluate([{ ...event(1, "review"), versions: undefined }]), TypeError);
});

for (const method of ["edit", "review", "build", "example"]) {
  test(`${method} passes remain distinct history and never grant verification`, () => {
    const result = evaluate([event(1, method), event(2, method), event(3, method)]);
    assert.equal(result.status, "unverified");
    assert.equal(result.streak, 0);
    assert.deepEqual(result.history.map(item => item.method), [method, method, method]);
    assert.ok(result.history.every(item => !Object.hasOwn(item, "actor") && !Object.hasOwn(item, "date")));
  });
}

for (const count of [1, 2, 3, 4]) {
  test(`${count} independent complete walkthroughs require the three-pass threshold`, () => {
    const result = evaluate(Array.from({ length: count }, (_, i) => run(i)));
    assert.equal(result.streak, count);
    assert.equal(result.status, count >= 3 ? "verified" : "unverified");
  });
}

test("input order and version-map key order do not affect the current summary", () => {
  const records = [run(3), run(1, { versions: { server: "4.5.6", cli: "1.2.3" } }), run(2)];
  assert.deepEqual(evaluate(records), evaluate([...records].reverse()));
  assert.equal(evaluate(records).status, "verified");
});

for (const change of [
  { sha256: digest("# Tutorial\r\n") },
  { sha256: digest("# Tutorial\nNew text\n") },
  { source: "docs/other.md" },
  { versions: { cli: "1.2.4", server: "4.5.6" } },
  { versions: { cli: "1.2.3" } },
  { versions: { ...current.versions, plugin: "1.0.0" } },
]) {
  test(`stale target ${JSON.stringify(change)} retains history without current credit`, () => {
    const result = evaluate([1, 2, 3].map(i => run(i, change)));
    assert.equal(result.status, "unverified");
    assert.equal(result.streak, 0);
    assert.equal(result.history.length, 3);
    assert.ok(result.history.every(item => !item.current));
  });
}

test("exact prerelease versions and immutable source digests can be bound", () => {
  const target = { ...current, versions: { cli: "1.2.3-rc.1+build.2", server: "a".repeat(40), plugin: "b".repeat(64) } };
  assert.equal(evaluatePageEvidence(target, [1, 2, 3].map(i => run(i, { versions: target.versions }))).status, "verified");
});

test("old failure remains history without defeating new text passes", () => {
  const result = evaluate([run(0, { sha256: digest("old"), outcome: "fail" }), run(1), run(2), run(3)]);
  assert.equal(result.status, "verified");
  assert.equal(result.history[0].outcome, "fail");
  assert.equal(result.history[0].current, false);
});

for (const method of ["review", "build", "example", "walkthrough"]) {
  test(`a later ${method} failure revokes verification and restarts the streak`, () => {
    const failure = method === "walkthrough" ? run(4, { outcome: "fail" }) : event(4, method, { outcome: "fail" });
    const records = [run(1), run(2), run(3), failure];
    assert.equal(evaluate(records).status, "failed");
    assert.equal(evaluate(records).streak, 0);
    assert.equal(evaluate([...records, run(5), run(6)]).status, "unverified");
    const recovered = evaluate([...records, run(5), run(6), run(7)]);
    assert.equal(recovered.status, "verified");
    assert.equal(recovered.history[3].outcome, "fail");
  });
}

for (const changes of [
  { scope: "steps" }, { outcome: "unknown" },
  { walkthrough: proof({ independent: false }) },
  { walkthrough: proof({ text: "unknown" }) },
  { walkthrough: proof({ endState: "unknown" }) },
  { walkthrough: proof({ proofId: undefined }) },
]) {
  test(`incomplete walkthrough ${JSON.stringify(changes)} breaks consecutive credit`, () => {
    const result = evaluate([run(0), run(1), run(2, changes), run(3)]);
    assert.equal(result.status, "unverified");
    assert.equal(result.streak, 1);
    assert.equal(result.history.length, 4);
  });
}

test("failed end-state or text checks remain failures even with unknown overall outcome", () => {
  for (const field of ["text", "endState"]) {
    assert.equal(evaluate([run(1), run(2), run(3), run(4, {
      outcome: "unknown", walkthrough: proof({ [field]: "fail" }),
    })]).status, "failed");
  }
});

test("interleaved edits, reviews and builds cannot fabricate or erase walkthrough credit", () => {
  const result = evaluate([run(1), event(2, "edit"), event(3, "review"), run(4), event(5, "build"), run(6)]);
  assert.equal(result.status, "verified");
  assert.equal(result.streak, 3);
});

test("duplicate event and reimported run count once and retain the original date", () => {
  const original = run(1, { date: "2026-01-01T00:00:00.000Z" });
  const duplicate = { ...original, id: "imported", sequence: 4, date: "2026-01-02T00:00:00.000Z" };
  const result = evaluate([duplicate, original, structuredClone(original), run(2)]);
  assert.equal(result.streak, 2);
  assert.equal(result.history.length, 2);
  assert.equal(result.history[0].date, original.date);
});

test("replayed passes cannot erase a later failure", () => {
  const records = [run(1), run(2), run(3), run(4, { outcome: "fail" }), run(1, { id: "replay", sequence: 5 })];
  assert.equal(evaluate(records).status, "failed");
});

for (const field of ["contextId", "proofId"]) {
  test(`different runs sharing ${field} cannot supply three independent proofs`, () => {
    const records = [1, 2, 3].map(i => run(i, { walkthrough: { ...run(i).walkthrough, [field]: "shared" } }));
    assert.equal(evaluate(records).streak, 1);
    assert.equal(evaluate(records).status, "unverified");
  });
}

test("conflicting reuse of event ID, run ID or sequence fails closed", () => {
  for (const changes of [{ id: "event-1" }, { runId: "run-1" }, { sequence: 1 }]) {
    assert.throws(() => evaluate([run(1), run(2, { outcome: "fail", ...changes })]), TypeError);
  }
});

for (const changes of [
  { schemaVersion: 2 }, { id: "" }, { sequence: -1 }, { sequence: 0.1 },
  { method: "assisted-edit" }, { source: "" }, { sha256: "bad" },
  { versions: {} }, { versions: { cli: "" } }, { versions: { cli: 123 } },
  ...["latest", "^1.2.3", "1.x", ">=1.2.3"].map(cli => ({ versions: { cli } })),
  { scope: "unknown" }, { outcome: "verified" }, { runId: "" },
  { date: "2026-02-30T00:00:00.000Z" }, { actor: "someone" }, { privateLog: "log" },
  { walkthrough: undefined }, { walkthrough: proof({ independent: "true" }) },
  { walkthrough: proof({ contextId: "" }) }, { walkthrough: proof({ proofId: "" }) },
  { walkthrough: proof({ text: "fail" }) }, { walkthrough: proof({ endState: "fail" }) },
  { walkthrough: proof({ extra: "unsupported" }) },
]) {
  test(`malformed record fails closed: ${JSON.stringify(changes)}`, () => {
    assert.throws(() => evaluate([run(1), run(2), run(3, changes)]), TypeError);
  });
}

test("malformed envelopes and current targets fail closed", () => {
  for (const value of [null, {}, "data", [null], [42]]) assert.throws(() => evaluate(value), TypeError);
  for (const value of [null, {}, { ...current, versions: {} }, { ...current, sha256: "bad" }]) {
    assert.throws(() => evaluatePageEvidence(value, [run(1), run(2), run(3)]), TypeError);
  }
  assert.throws(() => evaluate([{ ...event(1, "build"), walkthrough: proof({}) }]), TypeError);
  assert.throws(() => evaluate([{ ...event(1, "review"), runId: "run" }]), TypeError);
});

test("evaluation neither mutates nor lends mutable input references to history", () => {
  const records = [run(1), run(2), run(3)];
  const before = structuredClone(records);
  const result = evaluate(records);
  assert.deepEqual(records, before);
  result.history[0].versions.cli = "changed";
  result.history[0].walkthrough.endState = "fail";
  assert.deepEqual(records, before);
});

test("the actual staged npm tarball excludes internal model/tests and public declarations", async () => {
  const root = fileURLToPath(new URL("../../../", import.meta.url));
  const destination = mkdtempSync(join(tmpdir(), "docs-theme-evidence-pack-"));
  try {
    const [filename] = await packSdkNpm({ root, version: "0.0.0-ci", destination, packages: ["docs-theme"] });
    const tarball = join(destination, filename);
    const entries = execFileSync("tar", ["-tzf", tarball], { encoding: "utf8" }).trim().split("\n");
    assert.ok(entries.includes("package/build.mjs"));
    assert.ok(!entries.some(path => /internal|page-evidence|\/test\//.test(path)));
    for (const entry of entries.filter(path => /\.(mjs|vue|ts|json)$/.test(path))) {
      const content = execFileSync("tar", ["-xOzf", tarball, entry], { encoding: "utf8" });
      assert.doesNotMatch(content, /evaluatePageEvidence|collectPageEvidence|internal\/(?:collect-)?page-evidence/);
    }
    const manifest = JSON.parse(readFileSync(new URL("../package.json", import.meta.url)));
    assert.doesNotMatch(JSON.stringify(manifest.exports), /evidence|internal/);
  } finally { rmSync(destination, { recursive: true, force: true }); }
});
