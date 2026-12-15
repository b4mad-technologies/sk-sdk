import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { buildInfo, trackedPages } from "@spellkave/docs-theme/build";
import { publishedMarkdown, pinnedMarkdown, unpublishedMarkdown } from "../lib/docs-site-inventory.mjs";
import { createHash } from "node:crypto";
import { packSdkNpm } from "../pack-sdk-npm.mjs";
import { sdkNpmPackages } from "../lib/sdk-npm-packages.mjs";

test("documentation sites have exactly the shared shape and include the configured current site", async () => {
  const { default: config } = await import("../../.vitepress/config.mjs");
  const sites = config.themeConfig.docsSites.sites;
  assert.deepEqual(sites.map(({ id, url }) => [id, url]), [
    ["sdk", "https://sdk.docs.spellkave.com/"],
    ["content", "https://content.docs.spellkave.com/"],
    ["sites", "https://sites.docs.spellkave.com/"],
    ["games", "https://games.docs.spellkave.com/"],
  ]);
  assert.ok(Array.isArray(sites) && sites.length > 0);
  for (const site of sites) {
    assert.equal(site.public, true);
    assert.deepEqual(Object.keys(site).sort(), ["id", "label", "public", "url"]);
    for (const value of [site.id, site.label, site.url]) assert.ok(typeof value === "string" && value.trim());
    assert.equal(new URL(site.url).protocol, "https:");
  }
  assert.equal(new Set(sites.map(({ id }) => id)).size, sites.length);
  assert.ok(sites.some(({ id }) => id === config.themeConfig.docsSites.currentId));
  assert.deepEqual(config.themeConfig.docsSites.sites, sites);
});

test("SDK docs serve the contract host and transition alias without a Worker script", () => {
  const config = JSON.parse(readFileSync(new URL("../../wrangler.docs.jsonc", import.meta.url), "utf8"));
  assert.equal(config.name, "sk-sdk-docs");
  assert.equal(config.main, undefined);
  assert.equal(config.workers_dev, false);
  assert.equal(config.preview_urls, false);
  assert.equal(config.assets.directory, "./.vitepress/dist");
  assert.deepEqual(config.routes, [
    { pattern: "sdk.docs.spellkave.com", custom_domain: true },
    { pattern: "sdk-docs.spellkave.com", custom_domain: true },
  ]);
});

test("built pages and 404 put the site bar before the nav, preserving title and search", async (t) => {
  const { default: config } = await import("../../.vitepress/config.mjs");
  // Build the real theme with a small corpus, independently of docs:build and
  // any stale dist output. docs:check also runs before docs:build in CI.
  const root = mkdtempSync(new URL("../../node_modules/.docs-chrome-test-", import.meta.url));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const fromVitepress = createRequire(import.meta.resolve("vitepress/package.json"));
  // Bind VitePress's declared Vue dependency explicitly: strict pnpm installs
  // need not expose vue/server-renderer to Markdown in this isolated site.
  mkdirSync(join(root, "node_modules"));
  symlinkSync(dirname(fromVitepress.resolve("vue/package.json")), join(root, "node_modules/vue"), "dir");
  const fromSite = createRequire(join(root, "package.json"));
  assert.equal(fromSite.resolve("vue/server-renderer"), fromVitepress.resolve("vue/server-renderer"));
  mkdirSync(join(root, ".vitepress/theme"), { recursive: true });
  writeFileSync(join(root, "README.md"), "# Chrome test\n");
  for (const local of ["untracked.md", ".notes/local.md", "allure-results/local.md", "allure-report/local.md"]) {
    mkdirSync(join(root, local, ".."), { recursive: true });
    writeFileSync(join(root, local), "# Must never publish\n");
  }
  writeFileSync(join(root, ".gitignore"), "allure-results/\nallure-report/\n");
  execFileSync("git", ["init", "-q", root]);
  writeFileSync(join(root, "status.md"), "# Documentation status\n\n<DocsStatus />\n");
  execFileSync("git", ["-C", root, "add", "README.md", "status.md", ".gitignore"]);
  // Exercise an installed tarball, where Vue SFCs need explicit SSR bundling.
  const installed = join(root, "node_modules/@spellkave/docs-theme");
  mkdirSync(installed, { recursive: true });
  await packSdkNpm({
    root: fileURLToPath(new URL("../../", import.meta.url)), version: "0.0.0-ci", destination: root,
    packages: sdkNpmPackages().filter((name) => name === "docs-theme"),
  });
  const tarball = readdirSync(root).find((file) => file.endsWith(".tgz"));
  assert.ok(tarball, "theme tarball created");
  execFileSync("tar", ["-xzf", join(root, tarball), "--strip-components=1", "-C", installed]);
  writeFileSync(join(root, ".vitepress/theme/index.mjs"), `export { default } from "@spellkave/docs-theme";\n`);
  writeFileSync(join(root, ".vitepress/config.mjs"), `
    import config from ${JSON.stringify(fileURLToPath(new URL("../../.vitepress/config.mjs", import.meta.url)))};
    import { unpublishedMarkdown, publishedMarkdown, assertPublishedPage } from ${JSON.stringify(fileURLToPath(new URL("../lib/docs-site-inventory.mjs", import.meta.url)))};
    const allowed = publishedMarkdown(${JSON.stringify(root)});
    export default {
      rewrites: { "README.md": "index.md" },
      srcExclude: unpublishedMarkdown(${JSON.stringify(root)}, allowed),
      transformPageData(page) { assertPublishedPage(page.filePath ?? page.relativePath, allowed); if (page.relativePath === "status.md") config.transformPageData(page); },
      title: config.title,
      vite: config.vite,
      themeConfig: config.themeConfig,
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
  assert.deepEqual(corpus.pages.map((page) => page.source), [...publishedMarkdown(sdkRoot)].sort());
  for (const local of ["untracked", ".notes/local", "allure-results/local", "allure-report/local"]) {
    assert.ok(!readdirSync(output, { recursive: true }).includes(`${local}.html`));
    assert.ok(!corpus.pages.some((page) => page.source === `${local}.md`));
  }
  const home = readFileSync(join(output, "index.html"), "utf8");
  const sidebar = home.match(/<aside\b[^>]*class="VPSidebar\b[\s\S]*?<\/aside>/)?.[0];
  assert.ok(sidebar, "SDK sidebar rendered using the packed theme");
  assert.ok(sidebar.includes(config.themeConfig.sidebar["/"][0].text), "SDK hover title HTML is retained");
  const labels = [...sidebar.matchAll(/<p class="text"[^>]*>([\s\S]*?)<\/p>/g)];
  assert.ok(labels.length > 10, "SDK sidebar entries rendered");
  for (const [, label] of labels) assert.match(label, /^<span title="[^"]*">[\s\S]*<\/span>$/);
  const css = readdirSync(join(output, "assets")).filter((file) => file.endsWith(".css"))
    .map((file) => readFileSync(join(output, "assets", file), "utf8")).join("\n");
  assert.match(css, /\.VPSidebarItem \.text\{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap\}/);
  assert.doesNotMatch(home, /docsStatus|Last recorded command|id=\\"checks\\"/);
  assert.ok(!Object.hasOwn(config.themeConfig, "docsStatus"));
  for (const source of trackedPages(sdkRoot)) assert.ok(corpus.pages.some((page) => page.source === source), source);
  const prepared = execFileSync("git", ["ls-files", "--others", "--ignored", "--exclude-standard", "--", "docs/server/*.md"], { cwd: sdkRoot, encoding: "utf8" }).trim().split("\n").filter(Boolean);
  for (const source of prepared) assert.ok(corpus.pages.some((page) => page.source === source), source);
  const { listAuthoringDocs } = await import("../../packages/spellkave-author-tools/src/docs-corpus.ts");
  for (const doc of listAuthoringDocs()) {
    const page = corpus.pages.find((page) => page.source === doc.source_path);
    if (page) assert.equal(page.quality, doc.quality, doc.source_path);
  }
  const worked = corpus.pages.find((page) => page.source === "packages/spellkave-world-manifest/docs/examples/aoe-damage-spell.md");
  assert.equal(worked.kind, "recipe");
  assert.ok(corpus.pages.every((page) => page.kind !== "example"));
  assert.equal(worked.title, "Area-of-effect damage spell");
  assert.equal(worked.quality, listAuthoringDocs().find((doc) => doc.id === "aoe-damage-spell").quality);
  for (const page of corpus.pages) {
    const raw = readFileSync(join(output, page.raw.slice(1)));
    if (page.source !== "status.md") assert.deepEqual(raw, readFileSync(join(sdkRoot, page.source)));
    assert.equal(page.sha256, createHash("sha256").update(raw).digest("hex"));
  }
  const status = readFileSync(join(output, "status.html"), "utf8");
  for (const section of ["Build", "Release", "Units", "Tests", "Pages", "Checks"]) assert.ok(status.includes(`>${section}</h2>`));
  assert.match(status, /Cannot fill:/);
  const markdown = readFileSync(join(output, "raw/status.md"), "utf8");
  assert.match(markdown, /^# Documentation status/);
  const { runCli } = await import("../../packages/spellkave-cli/src/cli.ts");
  const { createPagesPlugin } = await import("../../packages/spellkave-cli/src/pages/plugin.ts");
  const { createMemoryOperationHost } = await import("../../packages/spellkave-tool-contracts/src/operation-testing.ts");
  const plugin = createPagesPlugin();
  const stdout = [], stderr = [];
  const code = await runCli(["pages", "read", "sdk:status", "--checkout", output, "--format", "json"],
    { out: (text) => stdout.push(text), err: (text) => stderr.push(text) }, undefined, undefined,
    { host: createMemoryOperationHost({ cwd: root, env: { SPELLKAVE_HOME: join(root, "home") } }),
      plugins: { entries: [{ package: plugin.package, group: "pages" }], load: async () => ({ default: plugin }) } });
  assert.equal(code, 0, [...stderr, ...stdout].join("\n"));
  const result = JSON.parse(stdout.join(""));
  assert.equal(result.markdown, markdown);
  assert.equal(result.sha256, corpus.pages.find((page) => page.source === "status.md").sha256);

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
