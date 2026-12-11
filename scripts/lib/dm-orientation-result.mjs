// Pure reducer: the regular --sk-metrics stream plus runner-owned loader/boundary rows.
export const questions = ["what can we do here?", "create a minimal place"];
export const targets = { contextTokens: [20_000, 30_000], toolCalls: 8 };
export const baseline = {
  date: "2026-12-11", approximate: true,
  questions: [{ contextTokens: 16_000, toolCalls: 1 },
    { contextTokens: 37_500, toolCalls: 21, toolResultCharacters: 77_000 }],
};

/** Only the CLI's structured diagnostics may leave the captured command output. */
export function skErrorMessages(stdout) {
  return stdout.split("\n").flatMap(line => {
    try {
      const row = JSON.parse(line);
      return row?.kind === "error" && typeof row.message === "string" ? [row.message] : [];
    } catch { return []; }
  });
}

function count(value, name) {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error(`Missing or invalid ${name}`);
  return value;
}

export function summarizeMetrics(jsonl) {
  const result = [];
  let calls = 0;
  let characters = 0;
  for (const line of jsonl.split("\n").filter(line => line.trim())) {
    const row = JSON.parse(line);
    if (row.format === "spellkave-pi-size/v1" || row.format === "dm-benchmark-loader/v1") {
      calls++;
      characters += count(row.result?.characters, "result.characters");
    } else if (row.format === "dm-benchmark-answer/v1") {
      const index = result.length;
      if (index >= questions.length || row.question !== questions[index]) throw new Error("Unexpected question boundary");
      if (count(row.toolCalls, "toolCalls") !== calls) throw new Error("RPC tool calls and metrics disagree");
      result.push({ question: row.question, contextTokens: count(row.contextTokens, "contextTokens"),
        toolCalls: calls, toolResultCharacters: characters,
        targets: { contextTokens: targets.contextTokens[index], toolCalls: targets.toolCalls } });
      calls = 0;
      characters = 0;
    } else throw new Error("Unknown metrics format");
  }
  if (result.length !== 2 || calls) throw new Error("Incomplete benchmark metrics");
  return result;
}

export function humanTable(result) {
  return [
    "Question  Context tokens / target  Tool calls / target  Result characters",
    ...result.questions.map((q, i) =>
      `Q${i + 1}        ${q.contextTokens} / <=${q.targets.contextTokens}          ${q.toolCalls} / <=${q.targets.toolCalls}               ${q.toolResultCharacters}`),
    `Live place: ${result.world.placeLive} (${result.world.placeCount} place_node rows)`,
    "Targets are advisory; baseline 2026-12-11: Q1 ~16k / 1 call; Q2 ~37.5k / 21 calls / 77k chars.",
  ].join("\n");
}
