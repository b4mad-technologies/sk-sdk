import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { apply, check, isNewer, mentions, pinnedVersion } from "../bump-bindings.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const pinned = pinnedVersion(root);
const [major, minor, patch] = pinned.split(".").map(Number);
const next = `${major}.${minor}.${patch + 1}`;
const npm = (latest, status = 200) => async () => new Response(JSON.stringify({ latest }), { status });

function fixture(t) {
  const copy = mkdtempSync(join(tmpdir(), "bindings-bump-"));
  t.after(() => rmSync(copy, { recursive: true, force: true }));
  for (const [file] of mentions) {
    mkdirSync(dirname(join(copy, file)), { recursive: true });
    cpSync(join(root, file), join(copy, file));
  }
  return copy;
}

test("compares versions numerically", () => {
  assert.equal(isNewer("3.0.10", "3.0.9"), true);
  assert.equal(isNewer("4.0.0", "3.9.9"), true);
  assert.equal(isNewer("3.0.1", "3.0.1"), false);
  assert.equal(isNewer("2.9.9", "3.0.0"), false);
});

test("reports whether npm latest is newer than the pin", async () => {
  assert.deepEqual(await check(root, npm(next)), { from: pinned, to: next, newer: true });
  assert.deepEqual(await check(root, npm(pinned)), { from: pinned, to: pinned, newer: false });
});

test("rejects an unusable npm answer", async () => {
  await assert.rejects(check(root, npm(next, 503)), /503/);
  await assert.rejects(check(root, npm(undefined)), /Not a release version/);
  await assert.rejects(check(root, npm("4.0.0-rc.1")), /Not a release version/);
  await assert.rejects(check(root, npm("4.0.0; echo no")), /Not a release version/);
});

// Runs against copies of the real files, so rewording a mention fails here
// instead of in the scheduled workflow.
test("rewrites every mention of the pin", (t) => {
  const copy = fixture(t);
  assert.deepEqual(apply(copy, next), { from: pinned, to: next });
  for (const [file, text] of mentions) {
    const content = readFileSync(join(copy, file), "utf8");
    assert.ok(content.includes(text(next)), file);
    assert.ok(!content.includes(text(pinned)), file);
  }
});

test("changes nothing when a mention is missing or the version is not newer", (t) => {
  const copy = fixture(t);
  assert.throws(() => apply(copy, pinned), /not newer/);
  const [last] = mentions.at(-1);
  writeFileSync(join(copy, last), "reworded\n");
  assert.throws(() => apply(copy, next), /expected to find/);
  assert.equal(pinnedVersion(copy), pinned);
});
