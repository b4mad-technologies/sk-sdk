import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { test } from "node:test";
import { packSdkNpm } from "../pack-sdk-npm.mjs";
import { sdkNpmPackages, sdkNpmPublishPackages, docsThemePublishEnabled } from "../lib/sdk-npm-packages.mjs";

test("the release set packs a release-stamped source theme tarball without TS emit", async (t) => {
  assert.equal(docsThemePublishEnabled, true);
  assert.equal(sdkNpmPublishPackages[0], "docs-theme");
  assert.deepEqual(sdkNpmPackages(), sdkNpmPublishPackages);
  assert.deepEqual(sdkNpmPackages(true), sdkNpmPublishPackages);
  assert.deepEqual(sdkNpmPackages(false), sdkNpmPublishPackages.filter((name) => name !== "docs-theme"));
  const output = mkdtempSync(join(tmpdir(), "docs-theme-release-"));
  t.after(() => rmSync(output, { recursive: true, force: true }));
  const tarballs = await packSdkNpm({
    root: fileURLToPath(new URL("../../", import.meta.url)), version: "1.2.3", destination: output,
    packages: sdkNpmPublishPackages.filter((name) => name === "docs-theme"),
  });
  assert.deepEqual(tarballs, ["spellkave-docs-theme-1.2.3.tgz"]);
  const unpacked = join(output, "unpacked");
  mkdirSync(unpacked);
  execFileSync("tar", ["-xzf", join(output, tarballs[0]), "-C", unpacked]);
  const manifest = JSON.parse(readFileSync(join(unpacked, "package/package.json"), "utf8"));
  assert.equal(manifest.version, "1.2.3");
  assert.equal(manifest.gitHead.length, 40);
  assert.deepEqual(manifest.publishConfig, { access: "public", registry: "https://registry.npmjs.org/" });
  assert.equal(manifest.repository.url, "git+https://github.com/b4mad-technologies/sk-sdk.git");
  for (const file of ["LICENSE", "NOTICE"]) {
    assert.equal(readFileSync(join(unpacked, "package", file), "utf8"),
      readFileSync(new URL(`../../${file}`, import.meta.url), "utf8"));
  }
  assert.equal(manifest.devDependencies, undefined);
  for (const path of ["theme/Layout.vue", "theme/Status.vue", "theme/site.css", "theme/index.mjs", "build.mjs", "build-info.mjs", "sites.mjs", "index-page.mjs", "src/index-page.d.ts", "src/build.d.ts", "src/sites.d.ts", "src/index.d.ts"]) {
    assert.ok(existsSync(join(unpacked, "package", path)), path);
  }
  for (const conditions of Object.values(manifest.exports)) for (const path of Object.values(conditions)) assert.ok(existsSync(join(unpacked, "package", path)));
  assert.ok(!existsSync(join(unpacked, "package/dist")));
  const css = readFileSync(join(unpacked, "package/theme/site.css"), "utf8");
  const sidebarRule = css.match(/\.VPSidebarItem \.text\s*\{([^}]+)\}/)?.[1];
  assert.ok(sidebarRule, "packed theme contains the sidebar rule");
  for (const declaration of ["min-width: 0", "overflow: hidden", "text-overflow: ellipsis", "white-space: nowrap"]) {
    assert.ok(sidebarRule.includes(declaration), declaration);
  }
  assert.match(readFileSync(join(unpacked, "package/theme/index.mjs"), "utf8"), /import ["']\.\/site\.css["']/);
  const { renderIndexPage } = await import(pathToFileURL(join(unpacked, "package/index-page.mjs")));
  assert.ok(renderIndexPage({ sites: [], variant: "public", build: { revision: "", dateTime: "2026-12-12T00:00:00Z", dateLabel: "2026-12-12 UTC" } })["index.html"].includes("Spellkave documentation"));
  const { docsConfig } = await import(pathToFileURL(join(unpacked, "package/build.mjs")));
  const config = docsConfig({
    root: output, site: "sdk", name: "SDK", isPublic: true, repository: "https://example.com", build: { revision: "a".repeat(40), dateTime: "2026-12-12T00:00:00.000Z" },
    sidebar: [{ text: 'A "title" <with> & symbols', link: "/guide" }],
  });
  assert.equal(config.themeConfig.sidebar[0].text,
    '<span title="A &quot;title&quot; &lt;with&gt; &amp; symbols">A &quot;title&quot; &lt;with&gt; &amp; symbols</span>');
});
