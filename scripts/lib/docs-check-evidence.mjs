import { rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** A failed or interrupted check must not retain an earlier passing result. */
export function beginDocsCheck(root) {
  rmSync(join(root, ".vitepress/cache/docs-check.json"), { force: true });
}

// Also clear before the graph/schema stages of pnpm docs:check.
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) beginDocsCheck(process.cwd());
