#!/usr/bin/env node
// Finds a coordinated server release on npm and rewrites all three package pins.
// .github/workflows/bindings-bump.yml then updates the lockfile
// and regenerates the derived files. Uses no dependencies, so it runs before
// `pnpm install`.
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const name = "@spellkave/bindings";
const manifest = "packages/spellkave-world-client/package.json";
const validateWasm = "@spellkave/validate-wasm";
const authoringWasm = "@spellkave/authoring-wasm";
export const releasePackages = [name, validateWasm, authoringWasm];

// Every hand-maintained pin. Generated pages are not listed.
export const manifestPins = [
  [manifest, name],
  ["packages/spellkave-author-tools/package.json", name],
  ...["package.json", "packages/spellkave-cli/package.json", manifest,
    "packages/spellkave-player-mcp/package.json", "packages/spellkave-world-manifest/package.json"]
    .map((file) => [file, validateWasm]),
  ...["packages/spellkave-cli/package.json", "packages/spellkave-player-mcp/package.json",
    "packages/spellkave-world-manifest/package.json"].map((file) => [file, authoringWasm]),
];
export const mentions = [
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

function readPins(root) {
  return manifestPins.map(([file, packageName]) => {
    const json = JSON.parse(readFileSync(join(root, file), "utf8"));
    const version = json.dependencies?.[packageName] ?? json.devDependencies?.[packageName];
    parse(version);
    return { file, packageName, version };
  });
}

export async function latestVersion(fetcher = fetch) {
  const versions = await Promise.all(releasePackages.map(async (packageName) => {
    const registry = `https://registry.npmjs.org/-/package/${encodeURIComponent(packageName)}/dist-tags`;
    const response = await fetcher(registry, { signal: AbortSignal.timeout(30_000) });
    if (!response.ok) throw new Error(`${packageName}: npm registry answered ${response.status}`);
    const { latest } = await response.json();
    parse(latest);
    return latest;
  }));
  if (new Set(versions).size !== 1) {
    throw new Error(`npm latest versions differ: ${releasePackages.map((pkg, i) => `${pkg}=${versions[i]}`).join(", ")}`);
  }
  return versions[0];
}

function needsBump(root, to) {
  const pins = readPins(root);
  for (const { file, packageName, version } of pins) {
    if (isNewer(version, to)) throw new Error(`${file}: ${packageName} pinned ${version} is newer than npm latest ${to}`);
  }
  return pins.some(({ version }) => isNewer(to, version));
}

export async function check(root, fetcher) {
  const from = pinnedVersion(root);
  const to = await latestVersion(fetcher);
  return { from, to, newer: needsBump(root, to) };
}

export function apply(root, to) {
  const from = pinnedVersion(root);
  if (!needsBump(root, to)) throw new Error(`${to} is not newer than the pinned versions`);
  // Prepare every file before writing, so a missing mention changes nothing.
  // Several packages can share a manifest: accumulate their edits in one buffer.
  const edits = new Map();
  function replace(file, before, after) {
    const path = join(root, file);
    const content = edits.get(path) ?? readFileSync(path, "utf8");
    if (!content.includes(before)) throw new Error(`${file}: expected to find ${before}`);
    edits.set(path, content.replaceAll(before, after));
  }
  for (const { file, packageName, version } of readPins(root)) {
    replace(file, `"${packageName}": "${version}"`, `"${packageName}": "${to}"`);
  }
  for (const [file, text] of mentions) replace(file, text(from), text(to));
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
    console.log(`bumped ${releasePackages.join(", ")} to ${to} (bindings was ${from})`);
  } else {
    throw new Error("Usage: node scripts/bump-bindings.mjs check | apply <version>");
  }
}
