import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { validate_manifest_toml } from "@spellkave/validate-wasm";

// Complete inline manifests are executable examples, just like the corpus's
// downloadable TOML. Fragments that explain one field are not standalone worlds.
const dir = new URL("../../packages/spellkave-world-manifest/docs/", import.meta.url);
for (const file of readdirSync(dir, { recursive: true }).filter((file) => file.endsWith(".md"))) {
  const text = readFileSync(new URL(file, dir), "utf8");
  for (const [index, [, toml]] of [...text.matchAll(/```toml\n([\s\S]*?)```/g)].entries()) {
    if (!/^schema_version = /m.test(toml)) continue;
    test(`${file}: complete manifest ${index + 1} resolves without fatal diagnostics`, () => {
      const diagnostics = JSON.parse(validate_manifest_toml(toml));
      assert.deepEqual(diagnostics.filter((d) => /fatal|error/i.test(d.severity)), []);
    });
  }
}
