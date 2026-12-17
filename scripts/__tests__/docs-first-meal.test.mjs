import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createMemoryOperationHost } from "../../packages/spellkave-tool-contracts/src/operation-testing.ts";
import { authorFacingToolDefinitions } from "../../packages/spellkave-author-tools/src/index.ts";
import { playerFacingToolDefinitions } from "../../packages/spellkave-host/src/player-tools/index.ts";
import { deriveFlags, parseToolArgs } from "../../packages/spellkave-cli/src/args.ts";
import { runCli } from "../../packages/spellkave-cli/src/cli.ts";

const guide = readFileSync("docs/guides/run-and-test/first-meal.md", "utf8");
const commands = [...guide.matchAll(/```sh\n([\s\S]*?)```/g)].flatMap(([, block]) => block.trim().split("\n"));
const replacements = { "<author-profile>": "author", "<player-profile>": "player", "<seat-actor-id>": "7", "<body-id>": "42", "<self-target-ref>": "entity:42", "<digest-from-dry-run>": "a".repeat(64) };
function argv(command) {
  return command.replace(/^sk /, "").replace(/<[^>]+>/g, value => {
    assert.ok(replacements[value], `unknown placeholder ${value}`);
    return replacements[value];
  }).split(" ");
}
const playerCommands = commands.filter(command => command.includes("--actor <body-id>"));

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

test("first meal author and player examples use registered tool flags", () => {
  for (const command of commands) {
    const args = argv(command.replace(/"\$\(cat [^)]+\)"/, "fixture-toml"));
    const index = args.findIndex(arg => [...authorFacingToolDefinitions, ...playerFacingToolDefinitions].some(def => def.name === `spellkave_${arg}`));
    if (index < 0) {
      assert.match(command, /^sk (version|validate |delta inspect |--profile <(?:author|player)-profile> (config view|world list|seat (held|list|claim <seat-actor-id>))$)/);
      continue;
    }
    const def = [...authorFacingToolDefinitions, ...playerFacingToolDefinitions].find(def => def.name === `spellkave_${args[index]}`);
    assert.doesNotThrow(() => parseToolArgs(deriveFlags(def.parameters), args.slice(index + 1)), command);
  }
});

test("the documented seat and feeding sequence runs offline through real CLI dispatch", async (t) => {
  const home = mkdtempSync(join(tmpdir(), "first-meal-docs-"));
  const env = { ...process.env };
  t.after(() => { process.env = env; rmSync(home, { recursive: true, force: true }); });
  process.env.SPELLKAVE_HOME = home;
  process.env.SPELLKAVE_PLUGIN_MANIFEST = "";
  process.env.SPACETIME_CONFIG_PATH = join(home, "absent.toml");
  process.env.FIRST_MEAL_DOCS_CREDENTIAL = "synthetic-offline-fixture";
  for (const key of ["SPELLKAVE_URL", "SPELLKAVE_DB", "SPELLKAVE_ACTOR", "SPELLKAVE_CONNECT_TOKEN", "SPELLKAVE_TOKEN"]) delete process.env[key];
  mkdirSync(join(home, "config/profiles"), { recursive: true });
  writeFileSync(join(home, "config/profiles/player.toml"), '[connection]\nurl = "https://offline.invalid"\ndb = "fixture"\n[identity]\nrole = "player"\nin_world_self = "42"\ncredential = { kind = "env_var", name = "FIRST_MEAL_DOCS_CREDENTIAL" }\n');
  let claimed = false, energy = 0, attempts = 0, closed = 0, infra = false;
  const evaluations = [], states = [], contexts = [];
  const host = createMemoryOperationHost();
  const extras = { host,
    plugins: { entries: [], load() { throw new Error("Unexpected plugin"); } },
    openSeat: async () => ({ close() { closed++; }, client: {
      snapshot: async () => ({ seats: [{ actor_id: "7", entity_id: "42", name: "Cell", embodied: true, claimed }], heldSeats: claimed ? [{ seatActorId: "7", bodyId: "42", role: "primary" }] : [] }),
      claim: async id => { assert.equal(id, "7"); assert.equal(claimed, false); claimed = true; },
    } }),
    openPlayerSession: async binding => {
      assert.equal(claimed, true);
      assert.equal(binding.actorId, "42");
      return { close() { closed++; }, invoke: async (tool, params) => {
        if (infra) return { id: 1, ok: false, error: { code: "tool_error", message: "Simulated connection failure" } };
        let details = { ok: true };
        if (tool === "spellkave_orient") details.location = "first_cell/pool_graph/pool";
        else if (tool === "spellkave_manipulation_context") {
          assert.deepEqual(params.action_ids, ["first_cell/feed"]);
          contexts.push(energy);
          details.target_ref = "entity:42";
        } else if (tool === "spellkave_manipulate") {
          assert.equal(params.action_id, "first_cell/feed");
          assert.equal(params.target_ref, "entity:42");
          attempts++;
          const ok = energy === 0;
          if (ok) energy++;
          evaluations.unshift({ status: ok ? "Succeeded" : "Failed" });
          details = { ok };
        } else if (tool === "spellkave_self_states") {
          if (params.kind === "evaluation") details.rows = [...evaluations];
          else { assert.equal(params.state_prefix, "first_cell/energy"); states.push(energy); details.rows = [{ state_id: "first_cell/energy", value_int: energy }]; }
        } else assert.fail(`Unexpected tool ${tool}`);
        return { id: 1, ok: true, result: { content: [], details } };
      } };
    },
  };
  async function call(command) {
    const out = [], err = [];
    const code = await runCli(["--format", "json", ...argv(command)], { out: line => out.push(line), err: line => err.push(line) },
      undefined, undefined, extras);
    return { code, out, err };
  }
  const seatCommands = commands.filter(command => / seat (held|list|claim)/.test(command));
  for (const command of seatCommands) {
    const result = await call(command);
    assert.equal(result.code, 0, JSON.stringify(result));
  }
  for (const command of playerCommands) {
    const result = await call(command);
    const refused = command.includes(" manipulate ") && attempts === 2;
    assert.equal(result.code, refused ? 2 : 0, JSON.stringify(result));
    const record = JSON.parse(result.out[0]);
    assert.equal(record.ok, !refused);
  }
  assert.deepEqual(states, [0, 1, 1]);
  assert.deepEqual(contexts, [0, 1]);
  assert.deepEqual(evaluations, [{ status: "Failed" }, { status: "Succeeded" }]);
  assert.equal(attempts, 2);
  infra = true;
  assert.equal((await call(playerCommands.find(command => command.includes(" manipulate ")))).code, 1);
  assert.equal(closed, seatCommands.length + playerCommands.length + 1);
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
