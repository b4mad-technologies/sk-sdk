import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { exportCoverage } from "./docs-reference.mjs";

const baselineFile = "scripts/lib/docs-coverage-baseline.json";

export function checkExportCoverage(root, update) {
  const path = join(root, baselineFile);
  if (!existsSync(path) && !update) return [`${baselineFile}: missing export coverage baseline`];
  const baseline = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {};
  for (const [name, count] of Object.entries(baseline)) {
    if (!Number.isSafeInteger(count) || count < 0) throw new Error(`Invalid export coverage baseline for ${name}`);
  }
  const next = {};
  const problems = [];
  for (const [name, { documented, total }] of exportCoverage(root)) {
    const undocumented = total - documented;
    const previous = baseline[name];
    console.log(`${name}: ${documented}/${total} exports described (${undocumented} undocumented${previous === undefined ? "" : `, baseline ${previous}`})`);
    if (previous === undefined && !update) {
      problems.push(`${name}: missing export coverage baseline. Run pnpm docs:generate.`);
    } else if (previous !== undefined && undocumented > previous) {
      problems.push(`${name}: undocumented exports increased by ${undocumented - previous}. Add descriptions to restore coverage.`);
    }
    next[name] = Math.min(undocumented, previous ?? undocumented);
  }
  if (update && problems.length === 0) {
    // Retain departed packages' limits in case their reference returns later.
    const entries = Object.entries({ ...baseline, ...next }).sort(([a], [b]) => a < b ? -1 : Number(a > b));
    writeFileSync(path, JSON.stringify(Object.fromEntries(entries), null, 2) + "\n");
  }
  return problems;
}
