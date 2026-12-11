import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { apply, check, isNewer, manifestPins, mentions, pinnedVersion, releasePackages } from "../bump-bindings.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const pinned = pinnedVersion(root);
const [major, minor, patch] = pinned.split(".").map(Number);
const next = `${major}.${minor}.${patch + 1}`;
const npm = (latest, status = 200) => async (url) => new Response(JSON.stringify({
  latest: typeof latest === "object" ? latest[decodeURIComponent(new URL(url).pathname.split("/")[3])] : latest,
}), { status });

function fixture(t) {
  const copy = mkdtempSync(join(tmpdir(), "bindings-bump-"));
  t.after(() => rmSync(copy, { recursive: true, force: true }));
  for (const [file] of [...manifestPins, ...mentions]) {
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

test("queries every release package and rejects mismatched latest tags before writing", async (t) => {
  const copy = fixture(t);
  const calls = [];
  const versions = Object.fromEntries(releasePackages.map((name) => [name, next]));
  versions[releasePackages[2]] = pinned;
  const fetcher = async (url, options) => {
    calls.push(decodeURIComponent(new URL(url).pathname.split("/")[3]));
    return npm(versions)(url, options);
  };
  await assert.rejects(check(copy, fetcher), (error) => {
    assert.match(error.message, /npm latest versions differ/);
    for (const name of releasePackages) assert.ok(error.message.includes(`${name}=${versions[name]}`));
    return true;
  });
  assert.deepEqual(calls, releasePackages);
  assert.equal(pinnedVersion(copy), pinned);
});

test("catches up older companion pins even when bindings is already latest", async (t) => {
  const copy = fixture(t);
  const path = join(copy, "package.json");
  writeFileSync(path, readFileSync(path, "utf8").replace(`"@spellkave/validate-wasm": "${pinned}"`,
    '"@spellkave/validate-wasm": "1.0.0"'));
  assert.deepEqual(await check(copy, npm(pinned)), { from: pinned, to: pinned, newer: true });
  apply(copy, pinned);
  assert.equal(JSON.parse(readFileSync(path, "utf8")).devDependencies["@spellkave/validate-wasm"], pinned);
});

test("refuses to downgrade a companion pin", async (t) => {
  const copy = fixture(t);
  const path = join(copy, "package.json");
  writeFileSync(path, readFileSync(path, "utf8").replace(`"@spellkave/validate-wasm": "${pinned}"`,
    `"@spellkave/validate-wasm": "${next}"`));
  await assert.rejects(check(copy, npm(pinned)), /validate-wasm pinned .* is newer/);
  assert.throws(() => apply(copy, pinned), /validate-wasm pinned .* is newer/);
  assert.equal(pinnedVersion(copy), pinned);
});

// Runs against copies of the real files, so rewording a mention fails here
// instead of in the scheduled workflow.
test("rewrites every mention of the pin", (t) => {
  const copy = fixture(t);
  assert.deepEqual(apply(copy, next), { from: pinned, to: next });
  for (const [file, name] of manifestPins) {
    const json = JSON.parse(readFileSync(join(copy, file), "utf8"));
    assert.equal(json.dependencies?.[name] ?? json.devDependencies?.[name], next, `${file}: ${name}`);
  }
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
  const before = new Map([...manifestPins, ...mentions].map(([file]) => [file, readFileSync(join(copy, file), "utf8")]));
  assert.throws(() => apply(copy, next), /expected to find/);
  for (const [file, content] of before) assert.equal(readFileSync(join(copy, file), "utf8"), content, file);
});

test("lists every manifest pin for the server packages", () => {
  const files = ["package.json", ...readdirSync(join(root, "packages")).map((dir) => `packages/${dir}/package.json`)
    .filter((file) => existsSync(join(root, file)))];
  const actual = files.flatMap((file) => {
    const json = JSON.parse(readFileSync(join(root, file), "utf8"));
    return releasePackages.filter((name) => json.dependencies?.[name] || json.devDependencies?.[name])
      .map((name) => `${file}:${name}`);
  });
  assert.deepEqual(manifestPins.map(([file, name]) => `${file}:${name}`).sort(), actual.sort());
});
