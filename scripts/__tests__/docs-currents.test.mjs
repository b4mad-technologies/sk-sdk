import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createMemoryOperationHost } from "../../packages/spellkave-tool-contracts/src/operation-testing.ts";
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
function argv(command) {
  return [...command.slice(3).matchAll(/'([^']*)'|"([^"]*)"|(\S+)/g)]
    .map(([, single, double, word]) => single ?? double ?? word)
    .map(word => word === "<author-profile>" ? "author" : word);
}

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
  assert.match(out.join("\n"), /sk login.*sk world add.*sk docs first-meal.*sk docs currents.*sk docs food-particles.*sk docs sensing.*sk docs harm-and-shelter/s);
  assert.match(guide, /## What you build.*## Build it.*## Play it.*## Try what must fail.*## What you learned/s);
  assert.doesNotMatch(guide.split("## Appendix")[0], /--format json|--edge-id|--handle|--rows/);
});
