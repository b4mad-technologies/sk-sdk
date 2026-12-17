import assert from "node:assert/strict";
import { test } from "node:test";
import { createMemoryOperationHost } from "../../packages/spellkave-tool-contracts/src/operation-testing.ts";
import { runCli } from "../../packages/spellkave-cli/src/cli.ts";

test("first meal is discoverable in the offline CLI docs corpus", async () => {
  for (const query of ["cell", "feed", "first life"]) {
    const out = [];
    const code = await runCli(["docs", "--query", query], { out: line => out.push(line), err: () => {} },
      undefined, undefined, { host: createMemoryOperationHost() });
    assert.equal(code, 0);
    assert.match(out.join("\n"), /first-meal \| First Life, chapter 1/);
  }
});
