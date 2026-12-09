import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { cliEnvironment } from "../../packages/spellkave-cli/src/program-config.ts";
import { cliReferencePage } from "../lib/docs-cli-reference.mjs";
import { programDetails } from "../lib/docs-program-reference.mjs";

test("CLI environment reference renders each executable definition exactly once", () => {
  const settings = Object.values(cliEnvironment);
  assert.equal(new Set(settings.map(({ name }) => name)).size, settings.length);
  const page = cliReferencePage();
  for (const { name, description } of settings) {
    assert.ok(description.trim(), name);
    const row = `| \`${name}\` | ${description.replaceAll("|", "\\|")} |`;
    assert.equal(page.split("\n").filter((line) => line === row).length, 1, name);
  }
  assert.ok(programDetails["@spellkave/cli"].lines.some((line) => line.includes("environment reference](cli/commands.md)")));
});

test("hand-written CLI guide links to the executable environment inventory", () => {
  const guide = readFileSync(new URL("../../docs/cli/commands.md", import.meta.url), "utf8");
  const section = guide.split("## Environment variables reference\n")[1].split("\n## ")[0];
  assert.ok(section.includes("../reference/cli/commands.md#environment"));
  assert.ok(!section.includes("| Variable |"));
});
