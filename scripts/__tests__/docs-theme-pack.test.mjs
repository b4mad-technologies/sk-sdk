import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { packSdkNpm } from "../pack-sdk-npm.mjs";
import { sdkNpmPackages, sdkNpmPublishPackages, docsThemePublishEnabled } from "../lib/sdk-npm-packages.mjs";

test("owner switch enables a release-stamped source theme tarball without TS emit", async (t) => {
  assert.equal(docsThemePublishEnabled, false);
  assert.ok(!sdkNpmPublishPackages.includes("docs-theme"));
  const enabled = sdkNpmPackages(true);
  assert.ok(enabled.includes("docs-theme"));
  const output = mkdtempSync(join(tmpdir(), "docs-theme-release-"));
  t.after(() => rmSync(output, { recursive: true, force: true }));
  const tarballs = await packSdkNpm({
    root: fileURLToPath(new URL("../../", import.meta.url)), version: "0.0.0-ci", destination: output,
    packages: enabled.filter((name) => name === "docs-theme"),
  });
  assert.deepEqual(tarballs, ["spellkave-docs-theme-0.0.0-ci.tgz"]);
  const unpacked = join(output, "unpacked");
  mkdirSync(unpacked);
  execFileSync("tar", ["-xzf", join(output, tarballs[0]), "-C", unpacked]);
  const manifest = JSON.parse(readFileSync(join(unpacked, "package/package.json"), "utf8"));
  assert.equal(manifest.version, "0.0.0-ci");
  assert.equal(manifest.gitHead.length, 40);
  assert.equal(manifest.devDependencies, undefined);
  for (const path of ["theme/Layout.vue", "theme/Status.vue", "theme/site.css", "theme/index.mjs", "build.mjs", "build-info.mjs", "sites.mjs", "src/build.d.ts", "src/sites.d.ts", "src/index.d.ts"]) {
    assert.ok(existsSync(join(unpacked, "package", path)), path);
  }
  for (const conditions of Object.values(manifest.exports)) for (const path of Object.values(conditions)) assert.ok(existsSync(join(unpacked, "package", path)));
  assert.ok(!existsSync(join(unpacked, "package/dist")));
});
