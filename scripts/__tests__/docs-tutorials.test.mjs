import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { TUTORIAL_IDS } from "../../packages/spellkave-cli/src/tutorial-operations.ts";
import { markdownPages } from "../lib/docs-links.mjs";
import { checkTutorials } from "../lib/docs-tutorials.mjs";

const header = {
  title: "Sample",
  summary: "A sample tutorial.",
  kind: "tutorial",
  tags: "[sample]",
  audience: "author",
  tutorial_id: "sample",
  tutorial_requires: "[sk]",
  tutorial_check: "sk tutorial check sample <author-profile>",
};
const page = (fields) => "---\n" + Object.entries(fields)
  .filter(([, value]) => value !== undefined)
  .map(([key, value]) => `${key}: ${value}\n`).join("") + "---\n\n# Sample\n";

function problems(t, files, knownIds = ["sample"]) {
  const root = mkdtempSync(join(tmpdir(), "sk-tutorials-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [file, content] of Object.entries(files)) writeFileSync(join(root, file), content);
  return checkTutorials(root, new Set(Object.keys(files)), knownIds).join("\n");
}

test("the repository's tutorial pages satisfy the contract", () => {
  assert.deepEqual(checkTutorials(process.cwd(), markdownPages(process.cwd()), TUTORIAL_IDS), []);
});

for (const id of ["first-world", "first-place", "first-meal", "currents", "food-particles", "sensing", "harm-and-shelter"]) {
  test(`${id} stays a tutorial`, () => {
    const headers = [...markdownPages(process.cwd())].map(file =>
      /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(readFileSync(file, "utf8"))?.[1] ?? "");
    const matches = headers.filter(header => new RegExp(`^tutorial_id: ${id}$`, "m").test(header));
    assert.equal(matches.length, 1);
    assert.match(matches[0], /^kind: tutorial$/m);
  });
}

test("a complete header passes, and other front matter is ignored", (t) => {
  assert.equal(problems(t, { "a.md": page(header), "b.md": "---\nhero:\n  name: x\n---\n", "c.md": "# Plain\n" }), "");
});

test("a tutorial page without its header fails", (t) => {
  assert.match(problems(t, { "a.md": "# Sample\n" }), /no page declares tutorial_id sample/);
  const bare = problems(t, { "a.md": page({ kind: "tutorial" }) });
  for (const key of ["title", "summary", "audience", "tags", "tutorial_id", "tutorial_requires", "tutorial_check"]) {
    assert.match(bare, new RegExp(`a\\.md: .*${key}`));
  }
});

for (const [name, change, expected] of [
  ["an id that is not kebab-case", { tutorial_id: "Sample_1" }, /kebab-case/],
  ["no requirements", { tutorial_requires: "[]" }, /non-empty list/],
  ["an unknown requirement", { tutorial_requires: "[docker]" }, /unknown tutorial_requires token docker/],
  ["a check for another tutorial", { tutorial_check: "sk tutorial check other" }, /names other/],
  ["a check that is not the sk operation", { tutorial_check: "true" }, /tutorial_check must be/],
  ["tutorial keys without the kind", { kind: "guide" }, /need kind: tutorial/],
]) {
  test(`rejects ${name}`, (t) => {
    assert.match(problems(t, { "a.md": page({ ...header, ...change }) }), expected);
  });
}

test("rejects a check sk does not have", (t) => {
  assert.match(problems(t, { "a.md": page(header) }, []), /sk tutorial check has no tutorial sample/);
});

test("rejects a reused id", (t) => {
  assert.match(problems(t, { "a.md": page(header), "b.md": page(header) }), /b\.md: tutorial_id sample is already used by a\.md/);
});

test("rejects a nested tutorial map", (t) => {
  assert.match(problems(t, { "a.md": "---\nkind: tutorial\ntutorial:\n  id: sample\n---\n" }), /not a flat/);
});

test("public workshops use hosted setup and leave node lifecycle to maintainers", () => {
  for (const file of markdownPages(process.cwd())) {
    const text = readFileSync(file, "utf8");
    const header = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? "";
    if (!/^kind: tutorial$/m.test(header) && !file.endsWith("/pi-roles.md") && !file.endsWith("/first-life.md")) continue;
    assert.doesNotMatch(text, /@spellkave\/world-node|sk node (start|status|publish|wipe|stop)|plugins\.manifest/, file);
  }
  const local = readFileSync("docs/maintainers/packed-cli.md", "utf8");
  assert.match(local, /sk config set --project plugins\.manifest.*sk node start.*sk node publish.*sk node status.*sk node stop/s);
  assert.match(local, /benchmark-dm-orientation\.mjs --preflight/);
  for (const id of ["first-world", "pi-roles"]) {
    assert.match(readFileSync(`docs/guides/run-and-test/${id}.md`, "utf8"), /first-life\.md#0-get-your-world/);
  }
});

test("hosted setup checks the owner before building and keeps reset out of the steps", () => {
  const page = readFileSync("docs/guides/run-and-test/first-life.md", "utf8");
  assert.match(page, /sk login.*sk world add <database> --profile <author-profile> --url <server-url>.*sk --profile <author-profile> config view.*sk --profile <author-profile> world list/s);
  assert.match(page, /reachable.*owner.*World admin.*true.*seat list.*zero to one/s);
  assert.match(page, /assigned owner or module publisher.*clears content and seats.*sk world reset <author-profile> --confirm <database>/s);
  assert.doesNotMatch(page, /^sk world (create|reset) /m);
});

test("first-world covers owner mode, headless prompts, count verification and scoped cleanup", () => {
  const text = readFileSync("docs/guides/run-and-test/first-world.md", "utf8");
  for (const role of ["dm", "player"]) {
    const profile = role === "dm" ? "<author-profile> --owner" : "<player-profile>";
    assert.ok(text.includes(`sk agent ${role} ${profile} --model provider/model --headless --brief ${role}-brief.md --transcript ${role}-run.jsonl`));
  }
  assert.match(text, /tag_counts.*include/s);
  assert.match(text, /authored_entities_only.*not a failure/s);
  assert.match(text, /Status \| stale/);
  assert.match(text, /sk --profile <player-profile> session stop/);
  assert.match(text, /unique/);
  for (const required of ["movement_defaults", "spellkave_set_movement_default", "spellkave_write_rows", "actor_capabilities", "walk capability", "niche attachments", "movement_descriptor", "outcome_bool"]) {
    assert.ok(text.includes(required), `missing walking requirement: ${required}`);
  }
  assert.ok(text.includes("explore search --kind movement_defaults --bundle workshop --field affordance_template_id --field place_graph_id --source live"));
  assert.match(text, /`node_id` and exits' `to_node_id`/);
  assert.match(text, /can type the next prompt/);
  assert.match(text, /Spellkave tools unavailable/);
  assert.doesNotMatch(text, /workshop-player|sk agent[^\n]* -- --headless/);
});

test("install guides default to a user prefix and state the Node requirement", () => {
  const paths = [
    "README.md",
    "packages/spellkave-cli/README.md",
    "docs/cli/commands.md",
    "docs/cli/configure.md",
    "docs/maintainers/packed-cli.md",
    "docs/guides/run-and-test/first-world.md",
  ];
  for (const path of paths) {
    const text = readFileSync(path, "utf8");
    assert.ok(text.includes('npm install --global --prefix "$HOME/.local" @spellkave/cli@latest'), path);
    assert.ok(text.includes('export PATH="$HOME/.local/bin:$PATH"'), path);
    assert.ok(text.includes("~/.bashrc") && text.includes("~/.zshrc"), path);
    assert.match(text, /[Uu]pdate/, path);
    assert.doesNotMatch(text, /sudo|npm install -g @spellkave\/cli/, path);
  }
  for (const path of ["README.md", "docs/cli/configure.md", "docs/guides/run-and-test/first-world.md"]) {
    const text = readFileSync(path, "utf8");
    const introduction = text.slice(0, text.indexOf("npm install"));
    assert.ok(introduction.includes("Requires Node.js 24.22.1 or later in the Node 24 series."), path);
    assert.doesNotMatch(text, /engines\.node|no Node\s+minimum/, path);
  }
  const install = readFileSync("docs/cli/configure.md", "utf8");
  assert.ok(install.indexOf('npm install --global --prefix') < install.indexOf("mise use"));
  assert.ok(install.includes("mise use -g node@24.22.1 npm:@spellkave/cli@latest"));
  assert.ok(install.includes("mise upgrade npm:@spellkave/cli"));
  for (const term of ["allowScripts", "@google/genai", "protobufjs", "esbuild", "--ignore-scripts", "optional dependencies"]) {
    assert.ok(install.includes(term), `missing script-policy guidance: ${term}`);
  }
});

test("a shared tutorial names both roles and rejects unsupported audiences", (t) => {
  const withAudience = audience => ({ "sample.md": page({ ...header, audience }) });
  assert.deepEqual(problems(t, withAudience("[author, player]")), "");
  for (const audience of ["[]", "[player, unknown]"]) {
    assert.match(problems(t, withAudience(audience)), /audience must name/);
  }
});
