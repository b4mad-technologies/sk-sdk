import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createMemoryOperationHost } from "../../packages/spellkave-tool-contracts/src/operation-testing.ts";
import { runCli } from "../../packages/spellkave-cli/src/cli.ts";

const guide = readFileSync("docs/guides/run-and-test/first-meal.md", "utf8");
const commands = [...guide.matchAll(/```sh\n([\s\S]*?)```/g)].flatMap(([, block]) => block.trim().split("\n"));
function argv(command) {
  return [...command.slice(3).matchAll(/'([^']*)'|"([^"]*)"|(\S+)/g)]
    .map(([, single, double, word]) => single ?? double ?? word)
    .map(word => word === "<author-profile>" ? "author" : word);
}

test("the documented validation and delta commands preserve their offline dependency context", async () => {
  const validation = { valid: true, diagnostics: [], includedFiles: [], depManifests: [], missingIncludes: [] };
  const calls = [];
  const fileServices = {
    validate: async params => { calls.push(params); return { ...params, ...validation }; },
    delta: async params => {
      calls.push(params);
      return { ...params, validation,
        preservation: { basis: "Simulated offline review", rows: [] },
        git: { status: "known", tracked: true, repoPath: params.path, warning: null },
        regression: { gate: "live-delta-subset", gatePath: false, discoverable: false, specPath: params.path, expectedGit: null,
          unkeyedKinds: [], specUnkeyedKinds: [], includesNeedExplicitSpec: false, note: "Simulated" },
        census: { regenerationNeeded: false, potentialAdditions: [], command: "", note: "Simulated" } };
    },
  };
  for (const command of commands.filter(command => /^sk (validate|delta) /.test(command))) {
    const out = [], err = [];
    const code = await runCli(["--format", "json", ...argv(command)], { out: line => out.push(line), err: line => err.push(line) },
      undefined, undefined, { host: createMemoryOperationHost(), fileServices });
    assert.equal(code, 0, JSON.stringify({ out, err }));
  }
  assert.deepEqual(calls, [
    { path: "first-cell.toml", deps: [], bundle: true },
    { path: "shaded-shallow.toml", deps: ["first-cell.toml"], bundle: true },
    { path: "shaded-shallow.toml", roots: ["first-cell.toml"] },
  ]);
});

test("first meal is discoverable in the offline CLI docs corpus", async () => {
  for (const query of ["cell", "feed", "first life"]) {
    const out = [];
    const code = await runCli(["docs", "--query", query], { out: line => out.push(line), err: () => {} },
      undefined, undefined, { host: createMemoryOperationHost() });
    assert.equal(code, 0);
    assert.match(out.join("\n"), /first-meal \| First Life, chapter 1/);
  }
});
