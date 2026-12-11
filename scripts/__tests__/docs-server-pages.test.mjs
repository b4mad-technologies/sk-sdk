import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { test } from "node:test";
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
