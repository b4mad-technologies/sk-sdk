import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createMemoryOperationHost } from "../../packages/spellkave-tool-contracts/src/operation-testing.ts";
import { runCli } from "../../packages/spellkave-cli/src/cli.ts";

const guide = readFileSync("docs/guides/run-and-test/food-particles.md", "utf8");
const commands = [...guide.matchAll(/```sh\n([\s\S]*?)```/g)].flatMap(([, block]) => block.trim().split("\n"));
function argv(command) {
  return [...command.slice(3).matchAll(/'([^']*)'|"([^"]*)"|(\S+)/g)]
    .map(([, single, double, word]) => single ?? double ?? word)
    .map(word => word === "<author-profile>" ? "author" : word);
}

test("Food particles validation and delta inspection retain all three earlier files", async () => {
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
    assert.equal(await runCli(["--format", "json", ...argv(command)], { out: line => out.push(line), err: line => err.push(line) },
      undefined, undefined, { host: createMemoryOperationHost(), fileServices }), 0, JSON.stringify({ out, err }));
  }
  assert.deepEqual(calls, [
    { path: "particles.toml", deps: ["first-cell.toml", "shaded-shallow.toml", "currents.toml"], bundle: true },
    { path: "particles.toml", roots: ["first-cell.toml", "shaded-shallow.toml", "currents.toml"] },
  ]);
});

test("the documented apply sends TOML contents through an injected author target", async t => {
  const home = mkdtempSync(join(tmpdir(), "particles-author-docs-"));
  const env = { ...process.env };
  t.after(() => { process.env = env; rmSync(home, { recursive: true, force: true }); });
  process.env.SPELLKAVE_HOME = home;
  process.env.SPACETIME_CONFIG_PATH = join(home, "absent.toml");
  process.env.SPELLKAVE_PLUGIN_MANIFEST = "";
  process.env.SPELLKAVE_LIVE_DELTA_JOURNAL = "0";
  process.env.CURRENTS_DOCS_CREDENTIAL = "synthetic-offline-fixture";
  for (const key of ["SPELLKAVE_URL", "SPELLKAVE_DB", "SPELLKAVE_ACTOR", "SPELLKAVE_CONNECT_TOKEN", "SPELLKAVE_TOKEN"]) delete process.env[key];
  mkdirSync(join(home, "config/profiles"), { recursive: true });
  writeFileSync(join(home, "config/profiles/author.toml"), '[connection]\nurl = "https://offline.invalid"\ndb = "fixture"\n[identity]\nrole = "author"\nin_world_self = "offline-author"\ncredential = { kind = "env_var", name = "CURRENTS_DOCS_CREDENTIAL" }\n');
  const command = commands.find(command => command.endsWith("--live apply_manifest_delta"));
  const args = argv(command);
  assert.equal(args[args.indexOf("--workspace") + 1], "particles");
  args[args.indexOf("--workspace") + 1] = home;
  const payload = 'schema_version = "1.0.0"\n';
  writeFileSync(join(home, "manifest.toml"), payload);
  const submitted = [], out = [], err = [];
  let closed = false;
  const code = await runCli(["--format", "json", ...args], { out: line => out.push(line), err: line => err.push(line) },
    async () => ({
      target: { kind: "live", resolveRef: () => false, lookup: () => [], applyBatch: async toml => { submitted.push(toml); return { ok: true }; } },
      readsAsPublisher: true, connectedIdentity: "offline-author", close() { closed = true; },
    }), undefined, { host: createMemoryOperationHost(), plugins: { entries: [], load() { throw new Error("Unexpected plugin"); } } });
  assert.equal(code, 0, JSON.stringify({ out, err }));
  assert.deepEqual(submitted, [payload]);
  assert.equal(closed, true);
});

test("food particles are found by story, action and refusal in the offline CLI corpus", async () => {
  for (const query of ["food is a thing", "food particles", "absorb", "out of range full cell"]) {
    const out = [];
    assert.equal(await runCli(["docs", "--query", query], { out: line => out.push(line), err: () => {} },
      undefined, undefined, { host: createMemoryOperationHost() }), 0);
    assert.match(out.join("\n"), /food-particles \| First Life, chapter 3/, query);
  }
});
