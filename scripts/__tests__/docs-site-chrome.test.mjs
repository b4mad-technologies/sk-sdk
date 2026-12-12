import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { buildInfo } from "../../.vitepress/build-info.mjs";

test("documentation sites have exactly the shared shape and include the configured current site", async () => {
  const sites = JSON.parse(readFileSync(new URL("../../docs/.vitepress/sites.json", import.meta.url), "utf8"));
  assert.ok(Array.isArray(sites) && sites.length > 0);
  for (const site of sites) {
    assert.deepEqual(Object.keys(site).sort(), ["id", "label", "url"]);
    for (const value of Object.values(site)) assert.ok(typeof value === "string" && value.trim());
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
  writeFileSync(join(root, ".vitepress/theme/index.mjs"),
    `export { default } from ${JSON.stringify(fileURLToPath(new URL("../../.vitepress/theme/index.mjs", import.meta.url)))};\n`);
  writeFileSync(join(root, ".vitepress/config.mjs"), `
    import config from ${JSON.stringify(fileURLToPath(new URL("../../.vitepress/config.mjs", import.meta.url)))};
    export default {
      title: config.title,
      themeConfig: { ...config.themeConfig, sidebar: [] },
      transformHtml: config.transformHtml,
    };
  `);
  execFileSync(process.execPath, [fileURLToPath(new URL("../../node_modules/vitepress/bin/vitepress.js", import.meta.url)), "build", root], {
    encoding: "utf8", stdio: "pipe",
  });

  for (const page of ["index.html", "404.html"]) {
    const html = readFileSync(join(root, ".vitepress/dist", page), "utf8");
    const bar = html.match(/<nav\b[^>]*class="docs-sites"[^>]*>[\s\S]*?<\/nav>/)?.[0];
    const nav = html.match(/<header\b[^>]*class="VPNav\b[^>]*>[\s\S]*?<\/header>/)?.[0];
    assert.ok(bar, `${page}: site bar rendered`);
    assert.ok(nav, `${page}: VitePress nav rendered`);
    assert.ok(html.indexOf(bar) + bar.length <= html.indexOf(nav), `${page}: site bar precedes the nav`);
    assert.doesNotMatch(nav, /docs-sites/);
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
