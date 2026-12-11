import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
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
