import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { programDetails } from "./docs-program-reference.mjs";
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
        // Use parsed leading comments so examples inside strings/templates do
        // not become doc blocks, and include nested declarations and EOF trivia.
        const parsed = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
        const comments = new Map();
        function visit(node) {
          for (const range of ts.getLeadingCommentRanges(source, node.getFullStart()) ?? []) {
            if (source.startsWith("/**", range.pos) && !source.startsWith("/**/", range.pos)) {
              comments.set(range.pos, range);
            }
          }
          ts.forEachChild(node, visit);
        }
        visit(parsed);
        const blocks = [...comments.values()].sort((a, b) => a.pos - b.pos);
        for (let index = 0; index + 1 < blocks.length; index++) {
          const current = blocks[index];
          if (source.slice(current.end, blocks[index + 1].pos).trim()) continue;
          const line = parsed.getLineAndCharacterOfPosition(current.pos).line + 1;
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
    // Retain departed npm packages' limits; program internals are not an API surface.
    const entries = Object.entries({ ...baseline, ...next })
      .filter(([name]) => !Object.hasOwn(programDetails, name)).sort(([a], [b]) => a < b ? -1 : Number(a > b));
    writeFileSync(path, JSON.stringify(Object.fromEntries(entries), null, 2) + "\n");
  }
  return problems;
}
