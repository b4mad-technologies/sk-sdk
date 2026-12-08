import assert from "node:assert/strict";
import { test } from "node:test";
import { assertNoFatalFindings } from "../lib/authoring-example-findings.ts";

test("executed examples reject fatal diagnostics and nested findings", () => {
  const fatal = { code: "MF-VAL-319", severity: "fatal", message: "unresolved slot" };
  for (const result of [{ ok: false, diagnostics: [fatal] }, { nested: { findings: [fatal] } }]) {
    assert.throws(() => assertNoFatalFindings("spellkave_equip_item", result),
      /spellkave_equip_item.*MF-VAL-319.*unresolved slot/);
  }
});

test("executed examples accept warnings and results without findings", () => {
  for (const result of [null, {}, { ok: true, diagnostics: [] },
    { diagnostics: [{ severity: "warning", code: "MF-VAL-297" }] }]) {
    assert.doesNotThrow(() => assertNoFatalFindings("example", result));
  }
});
