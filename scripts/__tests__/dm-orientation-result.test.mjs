import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { summarizeMetrics, humanTable, skErrorMessages } from "../lib/dm-orientation-result.mjs";

// Hand-made sizes only. No world, model, credentials, subprocess or recording.
const fixture = readFileSync(new URL("./fixtures/dm-orientation-metrics.jsonl", import.meta.url), "utf8");
test("separates questions, includes loader and failed calls, retains over-target results", () => {
  const questions = summarizeMetrics(fixture);
  assert.deepEqual(questions, [
    { question: "what can we do here?", contextTokens: 16000, toolCalls: 1,
      toolResultCharacters: 120, targets: { contextTokens: 20000, toolCalls: 8 } },
    { question: "create a minimal place", contextTokens: 37500, toolCalls: 3,
      toolResultCharacters: 340, targets: { contextTokens: 30000, toolCalls: 8 } },
  ]);
  assert.match(humanTable({ questions, world: { placeLive: false, placeCount: 0 } }), /37500 \/ <=30000/);
});
test("does not substitute cumulative billing or zero for missing context usage", () => {
  assert.throws(() => summarizeMetrics(fixture.replace('"contextTokens":16000', '"contextTokens":null')), /contextTokens/);
  assert.throws(() => summarizeMetrics(fixture.replace('"contextTokens":16000,', '')), /contextTokens/);
});
test("refuses incomplete, mismatched and unrecognised measurements", () => {
  assert.throws(() => summarizeMetrics(fixture.split("\n").slice(0, -2).join("\n")), /Incomplete/);
  assert.throws(() => summarizeMetrics(fixture.replace('"toolCalls":3', '"toolCalls":2')), /disagree/);
  assert.throws(() => summarizeMetrics(fixture.replace('"characters":120', '"characters":-1')), /characters/);
  assert.throws(() => summarizeMetrics(fixture.replace('"what can we do here?"', '"different prompt"')), /boundary/);
  assert.throws(() => summarizeMetrics(`${fixture}{"format":"unknown"}\n`), /Unknown/);
  assert.throws(() => summarizeMetrics(fixture + fixture.split("\n")[0]), /Incomplete/);
});
test("extracts only structured CLI error messages from mixed stdout", () => {
  const stdout = [
    "unstructured diagnostic",
    '{"kind":"progress","message":"not an error"}',
    '{"kind":"error","scope":"infra","message":"CLI version check failed (exit 1).","extra":"ignored"}',
    '{"kind":"error","message":123}',
    '{"kind":"error","message":"Second diagnostic."}',
    'null',
  ].join("\n");
  assert.deepEqual(skErrorMessages(stdout), ["CLI version check failed (exit 1).", "Second diagnostic."]);
  assert.deepEqual(skErrorMessages(""), []);
});
