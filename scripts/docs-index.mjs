import { rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { sites } from "@spellkave/docs-theme/sites";
import { writeIndexPage, checkPublicIndex } from "@spellkave/docs-theme/index-page";
import { buildInfo } from "../packages/spellkave-docs-theme/build-info.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const build = buildInfo(root);
for (const variant of ["public", "all"]) {
  const directory = join(root, ".index", variant);
  rmSync(directory, { recursive: true, force: true });
  writeIndexPage(directory, { sites, variant, build });
  if (variant === "public") checkPublicIndex(directory, sites);
}
console.log("Built documentation indexes; public output privacy check passed.");
