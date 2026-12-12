import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { sites } from "@spellkave/docs-theme/sites";
import { renderIndexPage, writeIndexPage, checkPublicIndex } from "@spellkave/docs-theme/index-page";

const build = { revision: "a".repeat(40), dateTime: "2026-12-12T12:00:00.000Z", dateLabel: "2026-12-12 12:00 UTC" };
function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), "docs-index-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  writeIndexPage(directory, { sites, variant: "public", build });
  return directory;
}

for (const variant of ["public", "all"]) test(`${variant} index has exactly the intended site links`, () => {
  const files = renderIndexPage({ sites, variant, build });
  assert.deepEqual(Object.keys(files).sort(), ["404.html", "index.css", "index.html"]);
  const expected = sites.filter((site) => variant === "all" || site.public);
  assert.equal(expected.length, variant === "public" ? 4 : 8);
  for (const page of [files["index.html"], files["404.html"]]) {
    for (const site of sites) {
      assert.equal(page.includes(`href="${site.url}"`), expected.includes(site));
      assert.equal(page.includes(`>${site.label}</a>`), expected.includes(site));
    }
    assert.match(page, /Revision.*aaaaaaa/);
    assert.ok(page.includes(build.dateTime));
    assert.ok(page.includes(build.dateLabel));
    assert.doesNotMatch(page, /<script/);
  }
  assert.equal(files["index.html"].includes('href="https://all.docs.spellkave.com/"'), variant === "public");
});

test("public scan accepts the clean output", (t) => checkPublicIndex(fixture(t), sites));
for (const site of sites.filter((site) => !site.public)) {
  for (const [kind, value] of Object.entries({ id: site.id, label: site.label, hostname: new URL(site.url).hostname })) {
    test(`public scan rejects injected ${kind} in any asset`, (t) => {
      const directory = fixture(t);
      mkdirSync(join(directory, "assets"));
      writeFileSync(join(directory, "assets", "chunk.bin"), `\0${value.toUpperCase()}\0`);
      assert.throws(() => checkPublicIndex(directory, sites), /private site value/);
    });
  }
}
test("public scan checks filenames as well as file contents", (t) => {
  const directory = fixture(t);
  writeFileSync(join(directory, `${sites.find((site) => !site.public).id}.json`), "{}");
  assert.throws(() => checkPublicIndex(directory, sites), /private site value/);
});
test("index escapes inventory text and rejects invalid variants", () => {
  const options = { sites: [{ id: "test", label: '<Test & "link">', url: 'https://example.com/?a=1&b="2"', public: true }], build, variant: "public" };
  const html = renderIndexPage(options)["index.html"];
  assert.ok(html.includes('&lt;Test &amp; &quot;link&quot;&gt;'));
  assert.ok(html.includes('a=1&amp;b=&quot;2&quot;'));
  assert.throws(() => renderIndexPage({ ...options, variant: "unknown" }), /variant/);
});
test("both Workers are assets-only with separate outputs and safe exposure settings", () => {
  for (const [variant, filename, name] of [
    ["public", "wrangler.index.jsonc", "sk-docs-index"],
    ["all", "wrangler.index-all.jsonc", "sk-docs-index-all"],
  ]) {
    const config = JSON.parse(readFileSync(new URL(`../../${filename}`, import.meta.url), "utf8"));
    assert.equal(config.name, name);
    assert.equal(config.main, undefined);
    assert.equal(config.workers_dev, false);
    assert.equal(config.preview_urls, false);
    assert.equal(config.assets.directory, `./.index/${variant}`);
    assert.equal(config.assets.html_handling, "auto-trailing-slash");
    assert.equal(config.assets.not_found_handling, "404-page");
    assert.equal(config.build.command, "pnpm docs:index");
    if (variant === "all") assert.deepEqual(config.routes, [{ pattern: "all.docs.spellkave.com", custom_domain: true }]);
    else assert.deepEqual(config.routes, [{ pattern: "docs.spellkave.com", custom_domain: true }]);
  }
});
