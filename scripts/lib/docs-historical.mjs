import { readFileSync } from "node:fs";
import { join } from "node:path";

// The source scenario and its run artifact are absent. Preserve the recorded
// body as evidence; docs:generate owns only this archival notice, never a new run.
export function historicalWalkthroughPages(root) {
  const files = [
    "packages/spellkave-cli/docs/doors-guide.md",
    "packages/spellkave-cli/docs/doors-scenarios.md",
  ];
  return files.map((file) => {
    const source = readFileSync(join(root, file), "utf8").replace(
      /<!-- historical-walkthrough:start -->[\s\S]*?<!-- historical-walkthrough:end -->\n\n/g, "");
    const recordedRun = "Run: commit `c5d2a66fb7`, 2026-10-19T17:40Z";
    if (!source.includes(recordedRun)) throw new Error(`${file}: historical run metadata changed; review its archival notice`);
    const notice = [
      "<!-- historical-walkthrough:start -->",
      "> **Historical recording — 2026-10-19.** The commands and results below belong to the run at 2026-10-19T17:40Z (commit `c5d2a66fb7`). They are archived evidence, not current CLI instructions.",
      ">",
      "> The recorded `--target-id` flag is retired; current `sk manipulate --help` lists `--target-ref`. See the [current authored-door pattern](../../spellkave-world-manifest/docs/patterns/operable-door.md) for the supported calling pattern. The source scenario and the advertised `guide:doors` / `test:behaviour:doors` scripts are absent from this checkout, so this recording cannot be regenerated here.",
      "<!-- historical-walkthrough:end -->",
      "",
      "",
    ].join("\n");
    const titleEnd = source.indexOf("\n\n") + 2;
    return [file, source.slice(0, titleEnd) + notice + source.slice(titleEnd)];
  });
}
