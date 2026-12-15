import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { sdkNpmPublishPackages } from "./sdk-npm-packages.mjs";

export const contentHash = bytes => createHash("sha256").update(bytes).digest("hex");
const sha = value => typeof value === "string" && /^[a-f0-9]{40}$/.test(value);
const version = value => typeof value === "string" && /^\d+\.\d+\.\d+$/.test(value);
const authorPage = "packages/spellkave-world-manifest/docs/tool-reference.md";
const date = value => typeof value === "string" && Number.isFinite(Date.parse(value))
  && new Date(value).toISOString() === value;
function git(root, args) {
  try { return execFileSync("git", ["--no-optional-locks", ...args], { cwd: root, encoding: "utf8", maxBuffer: 16 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] }).trim(); }
  catch { return undefined; }
}

/** One checkout snapshot per check/build, independent of the number of pages.
 * Dirty tracked inputs cannot be represented as the named commit. No diagnostics,
 * identities, branch names or paths from Git are published. */
export function revisionSnapshot(root, read = git) {
  const top = read(root, ["rev-parse", "--show-toplevel"]);
  try { if (!top || realpathSync(top) !== realpathSync(root)) return undefined; } catch { return undefined; }
  const revision = read(root, ["rev-parse", "HEAD"]);
  const status = read(root, ["status", "--porcelain=v1", "--untracked-files=normal"]);
  return sha(revision) && status === "" ? revision : undefined;
}

/** One batched history read. Dates only; no subjects, authors or trailers. */
export function sourceDates(root, read = git) {
  if (read(root, ["rev-parse", "--is-shallow-repository"]) !== "false") return new Map();
  const history = read(root, ["log", "--format=DOCSDATE:%cI", "--name-only", "--", "*.md"]) ?? "";
  const dates = new Map();
  let current;
  for (const line of history.split("\n")) {
    if (line.startsWith("DOCSDATE:")) {
      const value = line.slice(9);
      current = Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : undefined;
    } else if (current && line.endsWith(".md") && !dates.has(line)) dates.set(line, current);
  }
  return dates;
}

/** Trusted route-to-source projection. Never render imported banners, cache paths,
 * package metadata strings or arbitrary version tags as public provenance. */
export function referenceProvenance(root, source) {
  const path = source?.match(/^docs\/reference\/(?:spellkave-)?([a-z-]+)(?:\/[^/]+)?\.md$/)?.[1];
  let packageName = sdkNpmPublishPackages.includes(path) ? path : undefined;
  let generator = "scripts/lib/docs-reference.mjs";
  let sources;
  if (source === authorPage) {
    packageName = "author-tools";
    generator = "scripts/generate-authoring-tool-reference.ts";
    sources = ["packages/spellkave-author-tools/src/authoring.ts", "scripts/tool-reference-render.ts"];
  } else if (source === "docs/reference/cli/commands.md") {
    packageName = "cli";
    generator = "scripts/lib/docs-cli-reference.mjs";
    sources = ["packages/spellkave-cli/src"];
  } else if (packageName) {
    sources = [`packages/spellkave-${packageName}/package.json`, `packages/spellkave-${packageName}/src`];
  } else if (/^docs\/reference\/model-view\/(index|player|dm|author)\.md$/.test(source)) {
    packageName = "tool-contracts";
    generator = "scripts/lib/docs-model-view.mjs";
    sources = ["packages/spellkave-tool-contracts/src/roster.ts"];
  } else if (["contracts", "contract-fields", "terms", "player-tools", "migration"].some(name => source === `docs/reference/${name}.md`)) {
    packageName = "tool-contracts";
    generator = "scripts/lib/docs-contract-reference.mjs";
    sources = ["scripts/generate-contract-schemas.ts", "packages/spellkave-tool-contracts/src", "packages/spellkave-world-model/src"];
  } else if (["index", "packages", "bindings"].some(name => source === `docs/reference/${name}.md`)) {
    sources = ["scripts/lib/sdk-npm-packages.mjs", "pnpm-lock.yaml", "packages"];
  } else return undefined;
  let apiVersion;
  if (packageName) {
    try {
      const manifest = JSON.parse(readFileSync(join(root, `packages/spellkave-${packageName}/package.json`), "utf8"));
      if (manifest.name === `@spellkave/${packageName}` && version(manifest.version) && manifest.version !== "0.0.0") apiVersion = manifest.version;
    } catch { /* Missing/private inputs are unknown, never diagnostic prose. */ }
  }
  let checkoutVersion;
  try {
    const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
    if (manifest.name === "sk-sdk" && version(manifest.version) && manifest.version !== "0.0.0") checkoutVersion = manifest.version;
  } catch { /* No declared checkout version available. */ }
  return { generator, sources, ...(apiVersion ? { api: `@spellkave/${packageName}`, apiVersion } : {}),
    ...(checkoutVersion ? { checkoutVersion } : {}) };
}

/** Cache data is untrusted at the rendering boundary. Recompute safe provenance,
 * and expose only a matching comparison and the one explicitly executed scope. */
export function generatedEvidence({ root, page, checks, build, snapshot, tracked }) {
  const provenance = referenceProvenance(root, page?.source);
  if (!provenance || !page.generated) return undefined;
  const result = { ...provenance, ...(sha(snapshot) && snapshot === build.revision ? { revision: snapshot } : {}) };
  const record = checks?.["Generated references"]?.[page.source];
  if (!record || !tracked || checks.Result !== "passed" || !sha(snapshot) || snapshot !== build.revision
    || checks.Revision !== snapshot || !date(checks["Checked (UTC)"]) || checks["Checked (UTC)"] > build.dateTime
    || record.sha256 !== page.sha256 || JSON.stringify(record.provenance) !== JSON.stringify(provenance)) return result;
  result.comparison = { date: checks["Checked (UTC)"], revision: snapshot, sha256: page.sha256 };
  const example = record.example;
  if (page.source === authorPage && example?.scope === "offline-author-calls"
    && Number.isSafeInteger(example.calls) && example.calls > 0) result.example = { calls: example.calls };
  return result;
}

export function referenceComparisons(root, expected, example) {
  return Object.fromEntries([...expected].flatMap(([source, content]) => {
    const provenance = referenceProvenance(root, source);
    if (!provenance) return [];
    const sha256 = contentHash(content);
    const executed = source === authorPage && example?.source === source && example.sha256 === sha256
      && example.scope === "offline-author-calls" && Number.isSafeInteger(example.calls) && example.calls > 0;
    return [[source, { sha256, provenance, ...(executed ? { example: { scope: example.scope, calls: example.calls } } : {}) }]];
  }));
}
