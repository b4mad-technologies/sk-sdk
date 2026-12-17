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

const guide = readFileSync("docs/guides/run-and-test/food-particles.md", "utf8");
const commands = [...guide.matchAll(/```sh\n([\s\S]*?)```/g)].flatMap(([, block]) => block.trim().split("\n"));
const replacements = { "<author-profile>": "author", "<player-profile>": "player", "<body-id>": "42", "<gold-id>": "52", "<green-id>": "53", "<silver-id>": "55" };
function argv(command, exit = { rev: "west-revision", handle: "s:exit:71" }) {
  const values = { ...replacements, "<exit-rev>": exit.rev, "<exit-handle>": exit.handle };
  return command.replace(/^sk /, "").replace(/<[^>]+>/g, value => {
    assert.ok(values[value], `unknown placeholder ${value}`);
    return values[value];
  }).split(" ");
}

test("Food particles examples use registered tool flags", () => {
  const definitions = [...authorFacingToolDefinitions, ...playerFacingToolDefinitions];
  for (const command of commands) {
    const args = argv(command.replace(/"\$\(cat [^)]+\)"/, "fixture-toml"));
    const index = args.findIndex(arg => definitions.some(def => def.name === `spellkave_${arg}`));
    if (index < 0) {
      assert.match(command, /^sk (version|validate |delta inspect |--profile <(?:author|player)-profile> (config view|world list|seat held)$)/);
      continue;
    }
    const def = definitions.find(def => def.name === `spellkave_${args[index]}`);
    assert.doesNotThrow(() => parseToolArgs(deriveFlags(def.parameters), args.slice(index + 1)), command);
  }
});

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
  const command = commands.find(command => command.includes(" apply_manifest_delta "));
  assert.ok(command.includes('--toml "$(cat particles.toml)"'));
  const args = argv(command.replace('"$(cat particles.toml)"', "fixture-content"));
  // Model shell expansion; never invoke a shell or open a world in this test.
  const payload = 'schema_version = "1.0.0"\n';
  args[args.indexOf("fixture-content")] = payload;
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

test("documented scout, distant refusal, two meals and full refusal dispatch offline", async t => {
  const home = mkdtempSync(join(tmpdir(), "particles-player-docs-"));
  const env = { ...process.env };
  t.after(() => { process.env = env; rmSync(home, { recursive: true, force: true }); });
  process.env.SPELLKAVE_HOME = home;
  process.env.SPELLKAVE_PLUGIN_MANIFEST = "";
  process.env.SPACETIME_CONFIG_PATH = join(home, "absent.toml");
  process.env.PARTICLES_DOCS_CREDENTIAL = "synthetic-offline-fixture";
  for (const key of ["SPELLKAVE_URL", "SPELLKAVE_DB", "SPELLKAVE_ACTOR", "SPELLKAVE_CONNECT_TOKEN", "SPELLKAVE_TOKEN"]) delete process.env[key];
  mkdirSync(join(home, "config/profiles"), { recursive: true });
  writeFileSync(join(home, "config/profiles/player.toml"), '[connection]\nurl = "https://offline.invalid"\ndb = "fixture"\n[identity]\nrole = "player"\nin_world_self = "42"\ncredential = { kind = "env_var", name = "PARTICLES_DOCS_CREDENTIAL" }\n');
  let location = "Pool", energy = 1, attempts = 0, infra = false;
  const remaining = new Set(["52", "53", "55", "56"]), reserves = [], visited = [location], refusals = [];
  const exit = () => ({ rev: `exit-${location.replaceAll(" ", "-")}-revision`, handle: location === "Pool" ? "s:exit:73" : "s:exit:74" });
  const extras = { host: createMemoryOperationHost(),
    plugins: { entries: [], load() { throw new Error("Unexpected plugin"); } },
    openSeat: async () => ({ close() {}, client: {
      snapshot: async () => ({ seats: [], heldSeats: [{ seatActorId: "7", bodyId: "42", role: "primary" }] }),
    } }),
    openPlayerSession: async binding => {
      assert.equal(binding.actorId, "42");
      return { close() {}, invoke: async (tool, params) => {
        if (infra) return { id: 1, ok: false, error: { code: "tool_error", message: "Simulated connection failure" } };
        let details;
        if (tool === "spellkave_scene") details = { node_id: location, exits: [exit()], entities: location === "Pool" ? [] : [...remaining] };
        else if (tool === "spellkave_self_states") {
          assert.equal(params.state_prefix, "first_cell/energy"); assert.equal(params.kind, "state");
          reserves.push(energy); details = { rows: [{ state_id: "first_cell/energy", value_int: energy }] };
        } else if (tool === "spellkave_move") {
          assert.equal(params.rev, exit().rev); assert.equal(params.handle, exit().handle);
          location = location === "Pool" ? "Shaded Shallow" : "Pool"; visited.push(location);
          details = { receipt: { status: "dispatched", outcome: "accepted", move: { status: "success", to_node_id: location } } };
        } else if (tool === "spellkave_manipulate") {
          assert.equal(params.action_id, "first_cell/absorb");
          assert.match(params.target_ref, /^entity:/, "Absorb uses the observed entity target prefix");
          const id = params.target_ref.slice("entity:".length);
          assert.ok(remaining.has(id)); attempts++;
          const reason = location === "Pool" ? "out_of_range" : energy === 3 ? "predicate_rejected" : null;
          if (reason) {
            refusals.push(reason);
            details = { ok: false, reason, failure_detail: reason === "predicate_rejected" ? JSON.stringify({ selection_skips: [{ template_id: "first_cell/absorb/affordance", reason: "predicate_false" }] }) : "out of reach" };
          } else {
            remaining.delete(id); energy++;
            details = { ok: true, status: "Succeeded" };
          }
        } else assert.fail(`Unexpected tool ${tool}`);
        return { id: 1, ok: true, result: { content: [], details } };
      } };
    },
  };
  async function call(command) {
    const out = [], err = [];
    const code = await runCli(argv(command, exit()), { out: line => out.push(line), err: line => err.push(line) }, undefined, undefined, extras);
    return { code, out, err };
  }
  const playerCommands = commands.filter(command => command.includes("<player-profile>"));
  const move = playerCommands.find(command => command.includes(" move "));
  const scene = playerCommands.find(command => command.endsWith(" scene"));
  for (const command of playerCommands) {
    if (command.includes(" manipulate ") && attempts === 0) {
      assert.equal(location, "Shaded Shallow");
      assert.equal((await call(move)).code, 0); assert.equal((await call(scene)).code, 0);
      assert.equal(location, "Pool");
    } else if (command.includes(" manipulate ") && attempts === 1) {
      assert.equal((await call(move)).code, 0); assert.equal((await call(scene)).code, 0);
      assert.equal(location, "Shaded Shallow"); assert.ok(remaining.has("52"));
    }
    const result = await call(command);
    const refused = command.includes(" manipulate ") && (attempts === 1 || attempts === 4);
    assert.equal(result.code, refused ? 2 : 0, JSON.stringify(result));
    if (refused) {
      assert.equal(energy, attempts === 1 ? 1 : 3);
      assert.ok(remaining.has(attempts === 1 ? "52" : "55"));
      assert.match(result.out.join("\n"), attempts === 1 ? /out_of_range/ : /predicate_false/);
    }
  }
  assert.deepEqual(reserves, [1, 1, 2, 3, 3]);
  assert.deepEqual([...remaining], ["55", "56"]);
  assert.deepEqual(refusals, ["out_of_range", "predicate_rejected"]);
  assert.equal((await call(move)).code, 0); assert.equal((await call(scene)).code, 0);
  assert.deepEqual(visited, ["Pool", "Shaded Shallow", "Pool", "Shaded Shallow", "Pool"]);
  infra = true;
  assert.equal((await call(playerCommands.find(command => command.includes(" manipulate ")))).code, 1);
});

test("food particles are found by story, action and refusal in the offline CLI corpus", async () => {
  for (const query of ["food is a thing", "food particles", "absorb", "out of range full cell"]) {
    const out = [];
    assert.equal(await runCli(["docs", "--query", query], { out: line => out.push(line), err: () => {} },
      undefined, undefined, { host: createMemoryOperationHost() }), 0);
    assert.match(out.join("\n"), /food-particles \| First Life, chapter 3/, query);
  }
});
