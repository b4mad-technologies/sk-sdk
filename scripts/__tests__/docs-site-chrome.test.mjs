import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { buildInfo, trackedPages } from "@spellkave/docs-theme/build";
import { visibleSites } from "@spellkave/docs-theme/sites";
import { createHash } from "node:crypto";

test("documentation sites have exactly the shared shape and include the configured current site", async () => {
  const sites = visibleSites(true);
  assert.ok(Array.isArray(sites) && sites.length > 0);
  for (const site of sites) {
    assert.deepEqual(Object.keys(site).sort(), ["id", "label", "public", "url"]);
    for (const value of [site.id, site.label, site.url]) assert.ok(typeof value === "string" && value.trim());
    assert.equal(new URL(site.url).protocol, "https:");
  }
  assert.equal(new Set(sites.map(({ id }) => id)).size, sites.length);
  const { default: config } = await import("../../.vitepress/config.mjs");
  assert.ok(sites.some(({ id }) => id === config.themeConfig.docsSites.currentId));
  assert.deepEqual(config.themeConfig.docsSites.sites, sites);
});

test("built pages and 404 put the site bar before the nav, preserving title and search", async (t) => {
  const { default: config } = await import("../../.vitepress/config.mjs");
  // Build the real theme with a small corpus, independently of docs:build and
  // any stale dist output. docs:check also runs before docs:build in CI.
  const root = mkdtempSync(new URL("../../node_modules/.docs-chrome-test-", import.meta.url));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, ".vitepress/theme"), { recursive: true });
  writeFileSync(join(root, "index.md"), "# Chrome test\n");
  writeFileSync(join(root, "status.md"), "# Documentation status\n\n<DocsStatus />\n");
  // Exercise an installed tarball, where Vue SFCs need explicit SSR bundling.
  const installed = join(root, "node_modules/@spellkave/docs-theme");
  mkdirSync(installed, { recursive: true });
  execFileSync("pnpm", ["--dir", fileURLToPath(new URL("../../packages/spellkave-docs-theme", import.meta.url)), "pack", "--pack-destination", root], { stdio: "pipe" });
  const tarball = readdirSync(root).find((file) => file.endsWith(".tgz"));
  assert.ok(tarball, "theme tarball created");
  execFileSync("tar", ["-xzf", join(root, tarball), "--strip-components=1", "-C", installed]);
  writeFileSync(join(root, ".vitepress/theme/index.mjs"), `export { default } from "@spellkave/docs-theme";\n`);
  writeFileSync(join(root, ".vitepress/config.mjs"), `
    import config from ${JSON.stringify(fileURLToPath(new URL("../../.vitepress/config.mjs", import.meta.url)))};
    export default {
      title: config.title,
      vite: config.vite,
      themeConfig: { ...config.themeConfig, sidebar: [] },
      transformHtml: config.transformHtml,
      buildEnd: config.buildEnd,
    };
  `);
  execFileSync(process.execPath, [fileURLToPath(new URL("../../node_modules/vitepress/bin/vitepress.js", import.meta.url)), "build", root], {
    encoding: "utf8", stdio: "pipe",
  });

  for (const page of ["index.html", "status.html", "404.html"]) {
    const html = readFileSync(join(root, ".vitepress/dist", page), "utf8");
    const bar = html.match(/<nav\b[^>]*class="docs-sites"[^>]*>[\s\S]*?<\/nav>/)?.[0];
    const nav = html.match(/<header\b[^>]*class="VPNav\b[^>]*>[\s\S]*?<\/header>/)?.[0];
    assert.ok(bar, `${page}: site bar rendered`);
    assert.ok(nav, `${page}: VitePress nav rendered`);
    assert.ok(html.indexOf(bar) + bar.length <= html.indexOf(nav), `${page}: site bar precedes the nav`);
    assert.doesNotMatch(nav, /docs-sites/);
    assert.match(nav, /href="\/status(?:\.html)?"/);
    assert.match(html, /<footer[^>]*class="docs-build"/);
    assert.ok(html.includes(`/commit/${config.themeConfig.buildInfo.revision}`));
    assert.match(html, /<time datetime="\d{4}-\d{2}-\d{2}T[^"]+Z"/);
    assert.match(nav, /class="VPNavBarTitle\b[^>]*>[\s\S]*?Spellkave SDK/);
    assert.match(nav, /class="VPNavBarSearch\b[\s\S]*?<button\b[^>]*aria-label="Search"/);
    const links = [...bar.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)];
    assert.equal(links.length, config.themeConfig.docsSites.sites.length);
    for (const [index, site] of config.themeConfig.docsSites.sites.entries()) {
      assert.ok(links[index][1].includes(`href="${site.url}"`));
      assert.equal(links[index][2].trim(), site.label);
      assert.equal(links[index][1].includes('aria-current="page"'), site.id === config.themeConfig.docsSites.currentId);
    }
  }
  const output = join(root, ".vitepress/dist");
  const corpus = JSON.parse(readFileSync(join(output, "corpus.json"), "utf8"));
  const sdkRoot = fileURLToPath(new URL("../../", import.meta.url));
  for (const source of trackedPages(sdkRoot)) assert.ok(corpus.pages.some((page) => page.source === source), source);
  const prepared = execFileSync("git", ["ls-files", "--others", "--ignored", "--exclude-standard", "--", "docs/server/*.md"], { cwd: sdkRoot, encoding: "utf8" }).trim().split("\n").filter(Boolean);
  for (const source of prepared) assert.ok(corpus.pages.some((page) => page.source === source), source);
  const { listAuthoringDocs } = await import("../../packages/spellkave-author-tools/src/docs-corpus.ts");
  for (const doc of listAuthoringDocs()) {
    const page = corpus.pages.find((page) => page.source === doc.source_path);
    if (page) assert.equal(page.quality, doc.quality, doc.source_path);
  }
  const worked = corpus.pages.find((page) => page.source === "packages/spellkave-world-manifest/docs/examples/aoe-damage-spell.md");
  assert.equal(worked.kind, "example");
  assert.equal(worked.title, "Area-of-effect damage spell");
  assert.equal(worked.quality, listAuthoringDocs().find((doc) => doc.id === "aoe-damage-spell").quality);
  for (const page of corpus.pages) {
    const raw = readFileSync(join(output, page.raw.slice(1)));
    assert.deepEqual(raw, readFileSync(join(sdkRoot, page.source)));
    assert.equal(page.sha256, createHash("sha256").update(raw).digest("hex"));
  }
  const status = readFileSync(join(output, "status.html"), "utf8");
  for (const section of ["Build", "Release", "Units", "Tests", "Pages", "Checks"]) assert.ok(status.includes(`>${section}</h2>`));
  assert.match(status, /Cannot fill:/);
});

test("build metadata prefers Workers, falls back to Git, and tolerates missing revisions", () => {
  const workers = "a".repeat(40);
  const local = "b".repeat(40);
  const now = new Date("2026-12-11T18:20:59Z");
  const info = buildInfo(".", { WORKERS_CI_COMMIT_SHA: workers }, now, () => assert.fail("Git should not be needed"));
  assert.deepEqual(info, { revision: workers, dateTime: now.toISOString(), dateLabel: "2026-12-11 18:20 UTC" });
  assert.equal(buildInfo(".", {}, now, () => local).revision, local);
  assert.equal(buildInfo(".", { WORKERS_CI_COMMIT_SHA: "invalid" }, now, () => local).revision, local);
  assert.equal(buildInfo(".", {}, now, () => "").revision, "");
});
