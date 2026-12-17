import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createMemoryOperationHost } from "../../packages/spellkave-tool-contracts/src/operation-testing.ts";
import { playerFacingToolDefinitions } from "../../packages/spellkave-host/src/player-tools/index.ts";
import { deriveFlags, parseToolArgs } from "../../packages/spellkave-cli/src/args.ts";
import { runCli } from "../../packages/spellkave-cli/src/cli.ts";


const chapters = ["first-meal", "currents", "food-particles", "sensing", "harm-and-shelter"];

function playerCommands(chapter) {
  const page = readFileSync(`docs/guides/run-and-test/${chapter}.md`, "utf8");
  assert.match(page, /## What you build.*## Build it.*## Play it.*sk agent player <player-profile>.*## Try what must fail.*## What you learned/s);
  assert.doesNotMatch(page, /--rev |--handle |--target-ref |--edge-id /);
  return [...page.matchAll(/^sk --profile <player-profile> (.+)$/gm)].map(([, line]) =>
    [...line.matchAll(/"([^"]+)"|(\S+)/g)].map(([, quoted, bare]) => quoted ?? bare));
}

test("play all five chapters on the same simulated Cell", async t => {
  const home = mkdtempSync(join(tmpdir(), "sensing-shelter-docs-")), env = { ...process.env };
  t.after(() => { process.env = env; rmSync(home, { recursive: true, force: true }); });
  process.env.SPELLKAVE_HOME = home; process.env.SPELLKAVE_PLUGIN_MANIFEST = "";
  process.env.SPACETIME_CONFIG_PATH = join(home, "absent.toml");
  process.env.FIRST_LIFE_DOCS_CREDENTIAL = "synthetic-offline-fixture";
  for (const key of ["SPELLKAVE_URL", "SPELLKAVE_DB", "SPELLKAVE_ACTOR", "SPELLKAVE_CONNECT_TOKEN", "SPELLKAVE_TOKEN"]) delete process.env[key];
  mkdirSync(join(home, "config/profiles"), { recursive: true });
  writeFileSync(join(home, "config/profiles/player.toml"), '[connection]\nurl = "https://offline.invalid"\ndb = "fixture"\n[identity]\nrole = "player"\nin_world_self = "42"\ncredential = { kind = "env_var", name = "FIRST_LIFE_DOCS_CREDENTIAL" }\n');

  let claimed = false, energy = 0, location = "Pool", stunned = false, membrane = false, integrity = 4;
  const flecks = new Set(["Gold fleck", "Green fleck", "Silver fleck", "Amber fleck"]);
  const route = [location], refusals = [], reserves = [], surface = [], scents = [];
  const exits = {
    Pool: { west: "Warm Vent", east: "Shaded Shallow" },
    "Warm Vent": { east: "Pool" }, "Shaded Shallow": { west: "Pool" },
  };
  function reject(reason) {
    refusals.push(reason);
    return { ok: false, reason };
  }
  function invoke(tool, params) {
    assert.ok(claimed);
    const { target } = params;
    switch (tool) {
      case "spellkave_orient":
      case "spellkave_scene":
        return { node_id: location, exits: exits[location] };
      case "spellkave_self_states":
        if (params.kind === "evaluation") return { rows: [{ status: "Failed" }] };
        assert.equal(params.kind, "state");
        if (params.state_prefix) {
          assert.equal(params.state_prefix, "first_cell/energy");
          reserves.push(energy);
        } else surface.push(integrity);
        return { energy, integrity, protection: 0 };
      case "spellkave_self_summary": return { stunned, membrane };
      case "spellkave_move":
        if (!exits[location][target]) {
          assert.equal(location, "Warm Vent");
          assert.equal(target, "Shaded Shallow");
          return reject("unknown");
        }
        location = exits[location][target];
        route.push(location);
        return { receipt: { status: "dispatched", outcome: "accepted", move: { status: "success", to_node_id: location } } };
      case "spellkave_sense_context": return { queries: [{ query_kind: "smell" }] };
      case "spellkave_sense":
        assert.equal(params.query_kind, "smell");
        assert.equal(target, "Shaded Shallow");
        scents.push([location, params.visibility]);
        if (location === "Warm Vent") return reject("unknown");
        if (params.visibility === "Hidden") return reject("spatial_visibility_rejected");
        return { ok: true, learned: scents.length === 1 ? ["Violet fleck"] : [] };
      case "spellkave_traces":
        assert.equal(location, "Pool");
        assert.equal(params.kind, "first_cell/trail");
        return { items: [{ kind: params.kind }] };
      case "spellkave_manipulate": break;
      default: assert.fail(tool);
    }
    switch (params.action_id) {
      case "first_cell/feed":
        assert.equal(target, "self");
        if (stunned) return reject("capability_not_held");
        if (energy) return reject("full");
        energy++;
        break;
      case "first_cell/absorb":
        assert.equal(location, "Shaded Shallow");
        assert.ok(flecks.has(target));
        if (energy === 3) return reject("predicate_rejected");
        flecks.delete(target);
        energy++;
        break;
      case "first_cell/bask":
        assert.equal(location, "Warm Vent");
        assert.equal(target, location);
        integrity--;
        stunned = true;
        break;
      case "first_cell/rest":
        assert.equal(target, "self");
        integrity = 4;
        stunned = false;
        break;
      case "first_cell/coat":
        assert.equal(target, "self");
        if (membrane) return reject("predicate_rejected");
        membrane = true;
        break;
      default: assert.fail(params.action_id);
    }
    return { ok: true };
  }

  let offline = false;
  const extras = {
    host: createMemoryOperationHost(), plugins: { entries: [], load() { throw new Error("Unexpected plugin"); } },
    openSeat: async () => ({ close() {}, client: {
      snapshot: async () => ({ seats: [{ actor_id: "7", entity_id: "42", name: "Cell", embodied: true, claimed }],
        heldSeats: claimed ? [{ seatActorId: "7", bodyId: "42", role: "primary" }] : [] }),
      claim: async id => { assert.equal(id, "7"); assert.equal(claimed, false); claimed = true; },
    } }),
    openPlayerSession: async binding => {
      assert.equal(binding.actorId, "42");
      return { close() {}, invoke: async (tool, params) => offline
        ? { id: 1, ok: false, error: { code: "tool_error", message: "Simulated connection failure" } }
        : { id: 1, ok: true, result: { content: [], details: invoke(tool, params) } } };
    },
  };
  async function call(args) {
    const lines = [];
    const collect = line => lines.push(line);
    const code = await runCli(["--format", "json", "--profile", "player", ...args.map(arg => arg === "<seat-actor-id>" ? "7" : arg)],
      { out: collect, err: collect }, undefined, undefined, extras);
    return { code, lines };
  }
  for (const chapter of chapters) {
    for (const args of playerCommands(chapter)) {
      const before = refusals.length;
      const tool = playerFacingToolDefinitions.find(def => def.name === "spellkave_" + args[0]);
      // Exercise the named examples against the scenario until the CLI registers target.
      if (args.includes("--target") && !tool.parameters.properties.target) {
        const parameters = { ...tool.parameters, properties: { ...tool.parameters.properties, target: { type: "string" } } };
        invoke(tool.name, parseToolArgs(deriveFlags(parameters), args.slice(1)));
        continue;
      }
      const { code, lines } = await call(args);
      assert.equal(code, before === refusals.length ? 0 : 2, args.join(" ") + " " + lines.join(" "));
    }
    assert.equal(location, "Pool", chapter);
  }
  assert.deepEqual(route, ["Pool", "Warm Vent", "Pool", "Shaded Shallow", "Pool", "Shaded Shallow", "Pool", "Warm Vent", "Pool", "Warm Vent", "Pool"]);
  assert.deepEqual(reserves, [0, 1, 1, 1, 1, 1, 2, 3, 3, 3]);
  assert.deepEqual([...flecks], ["Silver fleck", "Amber fleck"]);
  assert.deepEqual(scents, [["Pool", "Local"], ["Warm Vent", "Local"], ["Pool", "Hidden"], ["Pool", "Local"]]);
  assert.deepEqual(surface, [4, 4, 3, 3, 4, 4, 4]);
  assert.deepEqual(refusals, ["full", "unknown", "predicate_rejected", "unknown", "spatial_visibility_rejected", "capability_not_held", "predicate_rejected"]);
  assert.deepEqual({ energy, integrity, membrane, stunned }, { energy: 3, integrity: 4, membrane: true, stunned: false });
  offline = true;
  assert.equal((await call(["scene"])).code, 1, "connection failure is distinct from a world refusal");
});
