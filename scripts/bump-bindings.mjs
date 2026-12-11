#!/usr/bin/env node
// Finds a newer @spellkave/bindings on npm and rewrites the places that name the
// pinned version. .github/workflows/bindings-bump.yml then updates the lockfile
// and regenerates the derived files. Uses no dependencies, so it runs before
// `pnpm install`.
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const name = "@spellkave/bindings";
const manifest = "packages/spellkave-world-client/package.json";
const registry = "https://registry.npmjs.org/-/package/@spellkave%2Fbindings/dist-tags";

// Every hand-maintained mention of the pin. Generated pages are not listed.
export const mentions = [
  [manifest, (version) => `"${name}": "${version}"`],
  ["pnpm-workspace.yaml", (version) => `'${name}@${version}'`],
  ["docs/cli/seed.md", (version) => `\`${name}\` **${version}**`],
  ["docs/sdk/typescript-sdk.md", (version) => `the generated ${version} binding representation`],
  ["packages/spellkave-world-client/src/snapshot.ts", (version) => `generated ${version} binding rows`],
];

// The version ends up in a branch name and in shell arguments, so only a plain
// release version is accepted.
function parse(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version ?? "");
  if (!match) throw new Error(`Not a release version: ${JSON.stringify(version)}`);
  return match.slice(1).map(Number);
}

export function isNewer(candidate, current) {
  const a = parse(candidate);
  const b = parse(current);
  const index = a.findIndex((part, i) => part !== b[i]);
  return index !== -1 && a[index] > b[index];
}

export function pinnedVersion(root) {
  const version = JSON.parse(readFileSync(join(root, manifest), "utf8")).dependencies?.[name];
  parse(version);
  return version;
}

export async function latestVersion(fetcher = fetch) {
  const response = await fetcher(registry, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`npm registry answered ${response.status}`);
  const { latest } = await response.json();
  parse(latest);
  return latest;
}

export async function check(root, fetcher) {
  const from = pinnedVersion(root);
  const to = await latestVersion(fetcher);
  return { from, to, newer: isNewer(to, from) };
}

export function apply(root, to) {
  const from = pinnedVersion(root);
  if (!isNewer(to, from)) throw new Error(`${to} is not newer than the pinned ${from}`);
  // Prepare every file before writing, so a missing mention changes nothing.
  const edits = mentions.map(([file, text]) => {
    const path = join(root, file);
    const content = readFileSync(path, "utf8");
    if (!content.includes(text(from))) throw new Error(`${file}: expected to find ${text(from)}`);
    return [path, content.replaceAll(text(from), text(to))];
  });
  for (const [path, content] of edits) writeFileSync(path, content);
  return { from, to };
}

if (import.meta.url === pathToFileURL(resolve(process.argv[1] ?? "")).href) {
  const root = fileURLToPath(new URL("../", import.meta.url));
  const [command, version] = process.argv.slice(2);
  if (command === "check") {
    const result = await check(root);
    console.log(`pinned ${result.from}, npm latest ${result.to}, newer: ${result.newer}`);
    if (process.env.GITHUB_OUTPUT) {
      appendFileSync(process.env.GITHUB_OUTPUT, `from=${result.from}\nto=${result.to}\nnewer=${result.newer}\n`);
    }
  } else if (command === "apply" && version) {
    const { from, to } = apply(root, version);
    console.log(`bumped ${name} ${from} -> ${to}`);
  } else {
    throw new Error("Usage: node scripts/bump-bindings.mjs check | apply <version>");
  }
}
