import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { test } from "node:test";
import { publicBindingsLinks } from "../lib/docs-bindings-links.ts";
import { serverDocsPrefix } from "../lib/docs-links.mjs";

const git = (...args) => spawnSync("git", args, { encoding: "utf8" });

// The viewer's copy of the server docs is written at prepare from the pinned
// bindings package. It is a window onto the package and must never be committed.
test("server docs in the viewer are ignored and never tracked", () => {
  assert.equal(execFileSync("git", ["ls-files", "--", serverDocsPrefix], { encoding: "utf8" }), "");
  for (const path of [`${serverDocsPrefix}client/topics/probe.md`, `${serverDocsPrefix}client/reference/tables.md`]) {
    assert.equal(git("check-ignore", "-q", "--no-index", path).status, 0, path);
  }
});


test("bindings topic links outside the served corpus use public destinations", () => {
  const files = [
    { path: "topics/first.md", text: "[Topic](other.md#next) [Manifest](../manifests.md#format) [Example](examples/first.toml) [Missing](missing.md) [Self](#first)" },
    { path: "topics/other.md", text: "# Other" },
    { path: "manifests.md", text: "# Manifests" },
    { path: "topics/examples/first.toml", text: "manifest" },
  ];
  const linked = publicBindingsLinks(files);
  assert.equal(linked[0].text, "[Topic](other.md#next) [Manifest](https://sdk-docs.spellkave.com/docs/server/client/manifests#format) [Example](https://sdk-docs.spellkave.com/docs/server/client/topics/examples/first.toml) [Missing](missing.md) [Self](#first)");
  assert.equal(files[0].text.includes("https:"), false, "package input stays unchanged");
  assert.deepEqual(linked.slice(1), files.slice(1));
});
