import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createMemoryOperationHost } from "../../packages/spellkave-tool-contracts/src/operation-testing.ts";
import { authorFacingToolDefinitions } from "../../packages/spellkave-author-tools/src/index.ts";
import { playerFacingToolDefinitions } from "../../packages/spellkave-host/src/player-tools/index.ts";
import { deriveFlags, parseToolArgs } from "../../packages/spellkave-cli/src/args.ts";
import { tutorialCheck } from "../../packages/spellkave-cli/src/tutorial-operations.ts";
import { runCli } from "../../packages/spellkave-cli/src/cli.ts";

const guide = readFileSync("docs/guides/run-and-test/currents.md", "utf8");
// Follow the chapter links at the point where each row is written.
const [walkthrough, appendix] = guide.split("## Appendix: author commands");
const [author, player] = appendix.split("## Appendix: player commands");
const expanded = walkthrough.replace(/\]\(#([a-z-]+)\)/g, (link, slug) => {
  const section = author.split("### ").find(part => part.split("\n")[0].toLowerCase().replaceAll(" ", "-") === slug);
  return section ? "\n" + section + "\n" : link;
}) + player;
const commands = [...expanded.matchAll(/```sh\n([\s\S]*?)```/g)].flatMap(([, block]) => block.trim().split(/\n(?=sk )/)).filter(line => line.startsWith("sk "));
const replacements = { "<author-profile>": "author", "<player-profile>": "player", "<body-id>": "42", "<pool-shallow-edge-id>": "73" };
function argv(command, exit = { rev: "west-revision", handle: "s:exit:71" }) {
  const values = { ...replacements, "<exit-rev>": exit.rev, "<exit-handle>": exit.handle };
  const expanded = command.replace(/^sk /, "").replace(/<[^>]+>/g, value => {
    assert.ok(values[value], `unknown placeholder ${value}`);
    return values[value];
  });
  // Examples use bare words and single-quoted arguments, including multiline rows.
  return [...expanded.matchAll(/'([^']*)'|([^\s']+)/g)].map(([, quoted, word]) => quoted ?? word);
}

test("Currents examples use registered tool flags", () => {
  const definitions = [...authorFacingToolDefinitions, ...playerFacingToolDefinitions];
  for (const command of commands) {
    const args = argv(command);
    const index = args.findIndex(arg => definitions.some(def => def.name === `spellkave_${arg}`));
    if (index < 0) {
      assert.match(command, /^sk (agent player <player-profile>$|validate |delta inspect |--profile <(?:author|player)-profile> (config view|world list|seat held)$)/);
      continue;
    }
    const def = definitions.find(def => def.name === `spellkave_${args[index]}`);
    assert.doesNotThrow(() => parseToolArgs(deriveFlags(def.parameters), args.slice(index + 1)), command);
  }
});

test("Currents validation and delta inspection retain both earlier files", async () => {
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
    { path: "currents.toml", deps: ["first-cell.toml", "shaded-shallow.toml"], bundle: true },
    { path: "currents.toml", roots: ["first-cell.toml", "shaded-shallow.toml"] },
  ]);
});

test("the chapter builds four directed currents and no shortcut in fresh scratch", async () => {
  const calls = commands.filter(line => line.startsWith("sk --workspace")).map(command => argv(command));
  assert.deepEqual(calls.map(args => args[4]), ["write_rows", "write_rows", "define_capability", "define_niche",
    "write_rows", "write_rows", "set_movement_default", "write_rows"]);
  for (const args of calls) assert.deepEqual(args.slice(0, 4), ["--workspace", "currents", "--target", "prior"]);
  const rows = kind => JSON.parse(calls.find(args => args.includes(kind)).at(-1));
  const edges = rows("place_edges");
  assert.equal(edges.length, 4);
  const check = tutorialCheck("currents");
  async function verdict(routes) {
    return (await check({ query: async sql => {
      assert.equal(sql, "SELECT from_node_id, to_node_id FROM raw_place_edge");
      return routes;
    } })).map(row => row.pass);
  }
  assert.deepEqual(await verdict(edges), [true, true]);
  assert.deepEqual(await verdict(edges.slice(1)), [false, true]);
  assert.deepEqual(await verdict([...edges, { from_node_id: edges[0].to_node_id, to_node_id: edges[2].to_node_id }]), [true, false]);
  assert.equal(rows("outcome_templates")[0].movement_descriptor, "move");
  assert.equal(rows("affordance_templates")[0].template_id, calls[6].at(-1));
  assert.equal(rows("actor_capabilities")[0].capability_id, rows("affordance_templates")[0].capability_id);
  assert.deepEqual(commands.filter(line => line.includes("apply_manifest_delta")),
    ["sk --profile <author-profile> --workspace currents --live apply_manifest_delta"]);
});

test("documented swim route and wrong-origin refusal dispatch offline with distinct seat and body IDs", async t => {
  const home = mkdtempSync(join(tmpdir(), "currents-docs-"));
  const env = { ...process.env };
  t.after(() => { process.env = env; rmSync(home, { recursive: true, force: true }); });
  process.env.SPELLKAVE_HOME = home;
  process.env.SPELLKAVE_PLUGIN_MANIFEST = "";
  process.env.SPACETIME_CONFIG_PATH = join(home, "absent.toml");
  process.env.CURRENTS_DOCS_CREDENTIAL = "synthetic-offline-fixture";
  for (const key of ["SPELLKAVE_URL", "SPELLKAVE_DB", "SPELLKAVE_ACTOR", "SPELLKAVE_CONNECT_TOKEN", "SPELLKAVE_TOKEN"]) delete process.env[key];
  mkdirSync(join(home, "config/profiles"), { recursive: true });
  writeFileSync(join(home, "config/profiles/player.toml"), '[connection]\nurl = "https://offline.invalid"\ndb = "fixture"\n[identity]\nrole = "player"\nin_world_self = "42"\ncredential = { kind = "env_var", name = "CURRENTS_DOCS_CREDENTIAL" }\n');
  const edges = [
    { id: "71", from: "Pool", to: "Warm Vent" }, { id: "72", from: "Warm Vent", to: "Pool" },
    { id: "73", from: "Pool", to: "Shaded Shallow" }, { id: "74", from: "Shaded Shallow", to: "Pool" },
  ];
  let location = "Pool", infra = false, moves = 0;
  const visited = [location], reserves = [];
  const exits = () => edges.filter(edge => edge.from === location).map(edge => ({ ...edge, handle: `s:exit:${edge.id}`, rev: `exit-${edge.id}-revision` }));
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
        if (tool === "spellkave_orient") details = { view: { scene: { node_id: location } } };
        else if (tool === "spellkave_scene") details = { node_id: location, rev: "envelope-revision-must-not-be-used", exits: exits() };
        else if (tool === "spellkave_self_states") {
          assert.equal(params.state_prefix, "first_cell/energy");
          assert.equal(params.kind, "state");
          reserves.push(1); details = { rows: [{ state_id: "first_cell/energy", value_int: 1 }] };
        } else if (tool === "spellkave_move") {
          moves++;
          if (params.edge_id) {
            assert.equal(params.edge_id, "73"); assert.equal(location, "Warm Vent");
            details = { status: "rejected", reason: "spatial_missing_edge_or_relation", edge_id: params.edge_id };
          } else {
            const edge = exits().find(edge => edge.handle === params.handle);
            assert.ok(edge, "use an exit from the current scene");
            assert.equal(params.rev, edge.rev, "copy the exit's own revision");
            location = edge.to; visited.push(location);
            details = { receipt: { status: "dispatched", outcome: "accepted", move: { status: "success", to_node_id: location } } };
          }
        } else assert.fail(`Unexpected tool ${tool}`);
        return { id: 1, ok: true, result: { content: [], details } };
      } };
    },
  };
  async function call(command, exit) {
    const out = [], err = [];
    const code = await runCli(argv(command, exit), { out: line => out.push(line), err: line => err.push(line) }, undefined, undefined, extras);
    return { code, out, err };
  }
  const playerCommands = commands.filter(command => command.startsWith("sk --profile <player-profile>"));
  const move = playerCommands.find(command => command.includes(" move --rev "));
  const scene = playerCommands.find(command => command.endsWith(" scene"));
  for (const [index, command] of playerCommands.entries()) {
    // The prose route table repeats the documented scene/move/scene loop before the final reserve read.
    if (index === playerCommands.length - 1) {
      const route = [...guide.matchAll(/^\| (Warm Vent|Pool|Shaded Shallow) \| (East|West) \| (Pool|Shaded Shallow) \|$/gm)];
      assert.equal(route.length, 3);
      for (const [, from, , to] of route) {
        assert.equal(location, from);
        assert.equal((await call(scene)).code, 0);
        assert.equal((await call(move, exits().find(edge => edge.to === to))).code, 0);
        assert.equal((await call(scene)).code, 0);
        assert.equal(location, to);
      }
    }
    const result = await call(command, exits().find(edge => edge.to === "Warm Vent"));
    const refusal = command.includes(" move --edge-id ");
    assert.equal(result.code, refusal ? 2 : 0, JSON.stringify(result));
    if (refusal) {
      assert.match(result.out.join("\n"), /spatial_missing_edge_or_relation/);
      assert.equal(location, "Warm Vent");
    }
  }
  assert.deepEqual(visited, ["Pool", "Warm Vent", "Pool", "Shaded Shallow", "Pool"]);
  assert.deepEqual(reserves, [1, 1]);
  assert.equal(moves, 5);
  infra = true;
  assert.equal((await call(move, exits()[0])).code, 1, "connection failure is not a world refusal");
});

test("Currents is found by its story, feature and refusal in the offline CLI corpus", async () => {
  for (const query of ["currents", "swim", "pool gets neighbours", "Warm Vent", "missing edge"]) {
    const out = [];
    assert.equal(await runCli(["docs", "--query", query], { out: line => out.push(line), err: () => {} },
      undefined, undefined, { host: createMemoryOperationHost() }), 0);
    assert.match(out.join("\n"), /currents \| First Life, chapter 2/, query);
  }
});

test("the packaged First Life entry leads from setup through the chapters in order", async () => {
  const out = [];
  assert.equal(await runCli(["docs", "first-life"], { out: line => out.push(line), err: () => {} },
    undefined, undefined, { host: createMemoryOperationHost() }), 0);
  assert.match(out.join("\n"), /sk login.*sk world add.*sk docs first-meal.*sk docs currents.*sk docs food-particles/s);
  assert.match(guide, /## What you build.*## Build it.*## Play it.*## Try what must fail.*## What you learned/s);
  assert.doesNotMatch(guide.split("## Appendix")[0], /--format json|--edge-id|--handle|--rows/);
});
