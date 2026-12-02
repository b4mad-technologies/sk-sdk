import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { exportCoverage } from "./docs-reference.mjs";

const baselineFile = "scripts/lib/docs-coverage-baseline.json";

export function checkAdjacentDocBlocks(root) {
  const problems = [];
  function scan(directory) {
    for (const entry of readdirSync(join(root, directory), { withFileTypes: true })) {
      if (entry.name.startsWith(".") || entry.name === "node_modules" || entry.name === "dist") continue;
      const file = join(directory, entry.name);
      if (entry.isDirectory()) {
        scan(file);
      } else if (entry.isFile() && /\.[cm]?tsx?$/.test(entry.name)) {
        const source = readFileSync(join(root, file), "utf8");
        const blocks = /^[ \t]*\/\*\*(?:(?!\*\/)[\s\S])*?\*\/(?=\s*\/\*\*(?!\/))/gm;
        for (const match of source.matchAll(blocks)) {
          const line = source.slice(0, match.index).split("\n").length;
          problems.push(`${file}:${line}: adjacent doc blocks; combine them or use an ordinary comment for context`);
        }
      }
    }
  }
  scan("packages");
  return problems.sort();
}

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
