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

const guides = Object.fromEntries(["sensing", "harm-and-shelter"].map(id => [id, readFileSync(`docs/guides/run-and-test/${id}.md`, "utf8")]));
const commands = id => [...guides[id].matchAll(/```sh\n([\s\S]*?)```/g)].flatMap(([, block]) => block.trim().split("\n"));
function argv(command, exit = { rev: "exit-revision", handle: "s:exit:71" }) {
  const values = { "<author-profile>": "author", "<player-profile>": "player", "<body-id>": "42", "<exit-rev>": exit.rev, "<exit-handle>": exit.handle };
  return command.replace(/^sk /, "").replace(/<[^>]+>/g, value => {
    assert.ok(values[value], `unknown placeholder ${value}`); return values[value];
  }).split(" ");
}

for (const id of Object.keys(guides)) {
  test(`${id} examples use registered tool flags`, () => {
    const definitions = [...authorFacingToolDefinitions, ...playerFacingToolDefinitions];
    for (const command of commands(id)) {
      const args = argv(command.replace(/"\$\(cat [^)]+\)"/, "fixture-toml"));
      const index = args.findIndex(arg => definitions.some(def => def.name === `spellkave_${arg}`));
      if (index < 0) {
        assert.match(command, /^sk (version|validate |delta inspect |--profile <(?:author|player)-profile> (config view|world list|seat held)$)/); continue;
      }
      const def = definitions.find(def => def.name === `spellkave_${args[index]}`);
      assert.doesNotThrow(() => parseToolArgs(deriveFlags(def.parameters), args.slice(index + 1)), command);
    }
  });

  test(`${id} offline validation keeps its prior chapter inputs`, async () => {
    const calls = [], validation = { valid: true, diagnostics: [], includedFiles: [], depManifests: [], missingIncludes: [] };
    const fileServices = {
      validate: async params => { calls.push(params); return { ...params, ...validation }; },
      delta: async params => { calls.push(params); return { ...params, validation,
        preservation: { basis: "Simulated offline review", rows: [] },
        git: { status: "known", tracked: true, repoPath: params.path, warning: null },
        regression: { gate: "live-delta-subset", gatePath: false, discoverable: false, specPath: params.path, expectedGit: null,
          unkeyedKinds: [], specUnkeyedKinds: [], includesNeedExplicitSpec: false, note: "Simulated" },
        census: { regenerationNeeded: false, potentialAdditions: [], command: "", note: "Simulated" } }; },
    };
    for (const command of commands(id).filter(command => /^sk (validate|delta) /.test(command))) {
      const out = [], err = [];
      assert.equal(await runCli(["--format", "json", ...argv(command)], { out: line => out.push(line), err: line => err.push(line) },
        undefined, undefined, { host: createMemoryOperationHost(), fileServices }), 0, JSON.stringify({ out, err }));
    }
    const roots = ["first-cell.toml", "shaded-shallow.toml", "currents.toml", "particles.toml"];
    if (id === "harm-and-shelter") roots.push("sensing.toml");
    const path = id === "sensing" ? "sensing.toml" : "shelter.toml";
    assert.deepEqual(calls.slice(0, 2), [{ path, deps: roots, bundle: true }, { path, roots }]);
  });
}

function playerHarness(t, invoke, exit) {
  const home = mkdtempSync(join(tmpdir(), "sensing-shelter-docs-")), env = { ...process.env };
  t.after(() => { process.env = env; rmSync(home, { recursive: true, force: true }); });
  process.env.SPELLKAVE_HOME = home; process.env.SPELLKAVE_PLUGIN_MANIFEST = "";
  process.env.SPACETIME_CONFIG_PATH = join(home, "absent.toml");
  process.env.FIRST_LIFE_DOCS_CREDENTIAL = "synthetic-offline-fixture";
  for (const key of ["SPELLKAVE_URL", "SPELLKAVE_DB", "SPELLKAVE_ACTOR", "SPELLKAVE_CONNECT_TOKEN", "SPELLKAVE_TOKEN"]) delete process.env[key];
  mkdirSync(join(home, "config/profiles"), { recursive: true });
  writeFileSync(join(home, "config/profiles/player.toml"), '[connection]\nurl = "https://offline.invalid"\ndb = "fixture"\n[identity]\nrole = "player"\nin_world_self = "42"\ncredential = { kind = "env_var", name = "FIRST_LIFE_DOCS_CREDENTIAL" }\n');
  let infra = false;
  const extras = { host: createMemoryOperationHost(), plugins: { entries: [], load() { throw new Error("Unexpected plugin"); } },
    openSeat: async () => ({ close() {}, client: { snapshot: async () => ({ seats: [], heldSeats: [{ seatActorId: "7", bodyId: "42", role: "primary" }] }) } }),
    openPlayerSession: async binding => {
      assert.equal(binding.actorId, "42");
      return { close() {}, invoke: async (tool, params) => infra
        ? { id: 1, ok: false, error: { code: "tool_error", message: "Simulated connection failure" } }
        : { id: 1, ok: true, result: { content: [], details: await invoke(tool, params) } } };
    },
  };
  return {
    failConnection() { infra = true; },
    async call(command) {
      const out = [], err = [];
      const code = await runCli(argv(command, exit()), { out: line => out.push(line), err: line => err.push(line) }, undefined, undefined, extras);
      return { code, out, err };
    },
  };
}

test("Bask, suppressed feeding, Rest and refused second membrane run offline through documented CLI commands", async t => {
  let location = "Pool", integrity = 4, stunned = false, membrane = 0, coats = 0;
  const summaries = [], states = [], visited = [location], attempts = [];
  const exit = () => ({ rev: `exit-${location.replaceAll(" ", "-")}`, handle: location === "Pool" ? "s:exit:71" : "s:exit:72" });
  const h = playerHarness(t, async (tool, params) => {
    if (tool === "spellkave_scene") return { node_id: location, exits: [exit()] };
    if (tool === "spellkave_self_states") {
      assert.equal(params.kind, "state"); states.push(integrity);
      return { rows: [{ state_id: "first_cell/energy", value_int: 3 }, { state_id: "first_cell/integrity", value_int: integrity }, { state_id: "first_cell/protection", value_int: 0 }] };
    }
    if (tool === "spellkave_self_summary") {
      const items = [...(stunned ? [{ condition_definition_id: "first_cell/stunned", stack_count: 1 }] : []), ...(membrane ? [{ condition_definition_id: "first_cell/membrane", stack_count: membrane }] : [])];
      summaries.push(items.map(row => row.condition_definition_id));
      return { conditions: { listing: "complete", items } };
    }
    if (tool === "spellkave_move") {
      assert.equal(params.rev, exit().rev); assert.equal(params.handle, exit().handle);
      location = location === "Pool" ? "Warm Vent" : "Pool"; visited.push(location);
      return { receipt: { status: "dispatched", outcome: "accepted", move: { status: "success", to_node_id: location } } };
    }
    assert.equal(tool, "spellkave_manipulate"); attempts.push(params.action_id);
    if (params.action_id === "first_cell/bask") {
      assert.equal(location, "Warm Vent"); assert.equal(params.target_ref, "place_node:first_cell/pool_graph/warm_vent");
      integrity--; stunned = true; return { ok: true };
    }
    assert.equal(params.target_ref, "entity:42");
    if (params.action_id === "first_cell/feed") { assert.equal(stunned, true); return { ok: false, reason: "capability_not_held" }; }
    if (params.action_id === "first_cell/rest") { integrity = 4; stunned = false; return { ok: true }; }
    assert.equal(params.action_id, "first_cell/coat"); coats++;
    if (membrane) return { ok: false, reason: "predicate_rejected", failure_detail: "predicate_false" };
    membrane = 1; return { ok: true };
  }, exit);
  const player = commands("harm-and-shelter").filter(command => command.includes("<player-profile>"));
  for (const command of player) {
    const result = await h.call(command);
    const refused = command.includes("first_cell/feed") || command.includes("first_cell/coat") && coats === 2;
    assert.equal(result.code, refused ? 2 : 0, JSON.stringify(result));
    if (refused) assert.match(result.out.join("\n"), command.includes("first_cell/feed") ? /capability_not_held/ : /predicate_false/);
  }
  assert.deepEqual(states, [4, 3, 3, 4, 4]);
  assert.deepEqual(summaries, [[], ["first_cell/stunned"], ["first_cell/stunned"], [], ["first_cell/membrane"], ["first_cell/membrane"]]);
  assert.deepEqual(attempts, ["first_cell/bask", "first_cell/feed", "first_cell/rest", "first_cell/coat", "first_cell/coat"]);
  const move = player.find(command => command.includes(" move "));
  assert.equal((await h.call(move)).code, 0);
  for (const command of [player.find(command => command.endsWith(" scene")), player.find(command => command.endsWith(" self_summary")), player.find(command => command.endsWith("--kind state"))]) assert.equal((await h.call(command)).code, 0);
  assert.deepEqual(visited, ["Pool", "Warm Vent", "Pool"]); assert.equal(stunned, false); assert.equal(membrane, 1); assert.equal(integrity, 4);
  h.failConnection(); assert.equal((await h.call(player.find(command => command.includes(" manipulate ")))).code, 1);
});

test("two-hop smell refusal, accepted known-food sense, memory and trail reads dispatch offline", async t => {
  let location = "Pool", senses = 0;
  const visited = [location], seen = [];
  const exit = () => ({ rev: `exit-${location.replaceAll(" ", "-")}`, handle: location === "Pool" ? "s:exit:71" : "s:exit:72" });
  const h = playerHarness(t, async (tool, params) => {
    if (tool === "spellkave_scene") return { node_id: location, exits: [exit()], entities: [] };
    if (tool === "spellkave_self_states") { assert.equal(params.state_prefix, "first_cell/energy"); return { rows: [{ state_id: "first_cell/energy", value_int: 3 }] }; }
    if (tool === "spellkave_sense_context") return { queries: [{ query_kind: "smell", visibility: "Local" }] };
    if (tool === "spellkave_move") {
      assert.equal(params.rev, exit().rev); assert.equal(params.handle, exit().handle);
      location = location === "Pool" ? "Warm Vent" : "Pool"; visited.push(location);
      return { receipt: { status: "dispatched", outcome: "accepted", move: { status: "success", to_node_id: location } } };
    }
    if (tool === "spellkave_sense") {
      senses++; assert.equal(params.query_kind, "smell:first_cell/pool_graph/shaded_shallow"); assert.equal(params.visibility, "Local");
      if (location === "Warm Vent") return { ok: false, reason: "spatial_visibility_rejected" };
      return { ok: true, knowledge: { status: "nothing_new", learned: [] } };
    }
    if (tool === "spellkave_orient") { seen.push("memory"); return { known: ["Silver fleck", "Amber fleck"], location }; }
    assert.equal(tool, "spellkave_traces"); assert.equal(params.kind, "first_cell/trail"); seen.push("trail");
    return { items: [{ kind_id: "first_cell/trail", inscribed_at: "0" }] };
  }, exit);
  const player = commands("sensing").filter(command => command.includes("<player-profile>"));
  const move = player.find(command => command.includes(" move "));
  for (const command of player) {
    if (command.includes(" sense --") && senses === 1) { assert.equal((await h.call(move)).code, 0); assert.equal(location, "Pool"); }
    const result = await h.call(command), refused = command.includes(" sense --") && senses === 1;
    assert.equal(result.code, refused ? 2 : 0, JSON.stringify(result));
    if (refused) assert.match(result.out.join("\n"), /spatial_visibility_rejected/);
  }
  assert.deepEqual(visited, ["Pool", "Warm Vent", "Pool"]); assert.deepEqual(seen, ["memory", "trail"]); assert.equal(senses, 2);
  h.failConnection(); assert.equal((await h.call(player.find(command => command.includes(" sense --")))).code, 1);
});

for (const [id, queries] of Object.entries({ sensing: ["smell food", "chemical trail", "sensing memory"], "harm-and-shelter": ["harm shelter", "bask stunned", "membrane protection"] })) {
  test(`${id} is discoverable by its story and features`, async () => {
    for (const query of queries) {
      const out = [];
      assert.equal(await runCli(["docs", "--query", query], { out: line => out.push(line), err: () => {} }, undefined, undefined, { host: createMemoryOperationHost() }), 0);
      assert.match(out.join("\n"), new RegExp(`${id} \\| First Life, chapter`), query);
    }
  });
}
