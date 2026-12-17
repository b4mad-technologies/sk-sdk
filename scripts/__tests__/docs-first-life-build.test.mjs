import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { runCli } from "../../packages/spellkave-cli/src/cli.ts";
import { tutorialCheck } from "../../packages/spellkave-cli/src/tutorial-operations.ts";
import { createNodeOperationHost } from "../../packages/spellkave-tool-contracts/src/operation-node.ts";
import { inspectManifest } from "../../packages/spellkave-world-manifest/src/index.ts";

const chapters = ["first-meal", "currents", "food-particles", "sensing", "harm-and-shelter"];

// Follow links when a step calls for a longer row block. Never execute shell text.
function buildCommands(page) {
  const [chapter, appendix] = page.split("## Appendix: author commands");
  const sections = appendix.split("## Appendix: player commands")[0].split(/^### /m);
  const expanded = chapter.split("## Build it")[1].split("## Play it")[0].replace(/\]\(#([a-z-]+)\)/g, (_, slug) => {
    const section = sections.find(part => part.split("\n")[0].toLowerCase().replaceAll(" ", "-") === slug);
    assert.ok(section, slug);
    return "\n" + section + "\n";
  });
  const commands = [];
  for (const [, block] of expanded.matchAll(/```sh\n([\s\S]*?)```/g)) {
    for (const line of block.replace(/\\\n\s*/g, " ").trim().split(/\n(?=[a-z])/)) {
      if (!line.startsWith("sk --workspace ")) continue;
      const args = [...line.matchAll(/'([^']*)'|"([^"]*)"|(\S+)/g)].map(([, single, double, bare]) => single ?? double ?? bare);
      commands.push(args.slice(1));
    }
  }
  return commands;
}

test("build the five chapters in order with the documented offline AUTHOR commands", async t => {
  const home = mkdtempSync(join(tmpdir(), "first-life-build-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const host = createNodeOperationHost({ SPELLKAVE_HOME: home }, home);
  async function run(args) {
    const lines = [];
    const collect = line => lines.push(line);
    const code = await runCli(args, { out: collect, err: collect }, undefined, undefined,
      { host, plugins: { entries: [], load() { throw new Error("Unexpected plugin"); } } });
    assert.equal(code, 0, lines.join("\n").slice(0, 1000));
  }
  const saved = [];
  const scratch = name => readFileSync(join(home, name, "manifest.toml"), "utf8");
  const allowed = new Set(["meal", "shaded-shallow", "prior", "currents", "particles", "sensing", "violet-fleck", "shelter"]);
  const counts = { meal: 21, "shaded-shallow": 1, currents: 12, particles: 22, sensing: 9, "violet-fleck": 1, shelter: 39 };
  for (const name of chapters) {
    const page = readFileSync(`docs/guides/run-and-test/${name}.md`, "utf8");
    const writes = new Set();
    for (const args of buildCommands(page)) {
      assert.ok(allowed.has(args[1]));
      assert.ok(["--no-target", "--target"].includes(args[2]));
      assert.ok(!args.includes("--live"));
      writes.add(args[1]);
      args[1] = join(home, args[1]);
      if (args[2] === "--target") {
        assert.ok(allowed.has(args[3]));
        args[3] = join(home, args[3]);
      }
      await run(args);
    }
    assert.ok(writes.size);
    if (name === "first-meal") {
      mkdirSync(join(home, "prior"));
      const shallow = scratch("shaded-shallow");
      writeFileSync(join(home, "prior/manifest.toml"), scratch("meal") + "\n" + shallow.slice(shallow.indexOf("[[place_nodes]]")));
    }
    for (const workspace of writes) {
      if (!Object.hasOwn(counts, workspace)) continue;
      const file = (workspace === "meal" ? "first-cell" : workspace) + ".toml";
      let delta = scratch(workspace);
      // Mirror the documented header filtering without evaluating shell commands.
      if (workspace !== "meal") {
        delta = delta.split(/(?=^\[\[)/m).filter(part => !/^\[\[bundles[.\]]/.test(part)).join("");
      }
      if (workspace === "shelter") {
        const input = page.match(/<<'JSON'\n([\s\S]*?)\nJSON/)[1];
        writeFileSync(join(home, "pulse.json"), input);
        const render = page.match(/^sk render (.+)$/m)[1].split(" ");
        assert.deepEqual(render, ["--input", "pulse.json", "--output", "pulse.toml", "--no-validate"]);
        await run(["render", ...render.map(arg => arg.startsWith("--") ? arg : join(home, arg))]);
        const pulse = readFileSync(join(home, "pulse.toml"), "utf8");
        delta += "\n" + pulse.slice(pulse.indexOf("[["));
      }
      writeFileSync(join(home, file), delta);
      const rows = inspectManifest(delta).manifest;
      assert.equal(Object.values(rows).filter(Array.isArray).flat().length, counts[workspace], workspace);
      const expected = ["validate", file, "--bundle", ...saved.flatMap(f => ["--dep", f])];
      assert.ok(page.includes("sk " + expected.join(" ") + "\n"), file);
      await run(expected.map(arg => arg.endsWith(".toml") ? join(home, arg) : arg));
      if (saved.length) {
        const inspect = ["delta", "inspect", file, ...saved.flatMap(f => ["--against", f])];
        assert.ok(page.includes("sk " + inspect.join(" ") + "\n"), file);
        await run(inspect.map(arg => arg.endsWith(".toml") ? join(home, arg) : arg));
      }
      saved.push(file);
      delete counts[workspace];
    }
  }
  assert.deepEqual(counts, {});
});

test("chapter checks require every new grant on the same Cell", async () => {
  for (const [chapter, names] of Object.entries({
    "first-meal": ["feed"], "food-particles": ["absorb"], sensing: ["smell"], "harm-and-shelter": ["bask", "rest", "coat"],
  })) {
    const granted = names.map(name => ({ capability_id: "first_cell/" + name }));
    const world = { async query(sql) {
      if (sql.endsWith(" FROM raw_manifest_authored_entity")) return [
        { entity_id: 8n, bundle_id: "other", manifest_key: "other:cell" },
        { entity_id: 42n, bundle_id: "first_cell", manifest_key: "first_cell:first_cell/cell" },
      ];
      assert.equal(sql, "SELECT capability_id FROM raw_capability WHERE entity_id = 42");
      return granted;
    } };
    assert.ok((await tutorialCheck(chapter)(world)).every(check => check.pass));
    granted.pop();
    assert.ok((await tutorialCheck(chapter)(world)).some(check => !check.pass));
  }
});
