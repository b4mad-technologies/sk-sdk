import { execFile, execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { startPackedSdkRegistry } from "./lib/packed-sdk-registry.mjs";
import { sdkNpmPackPackages } from "./lib/sdk-npm-packages.mjs";

const [artifactDirectory] = process.argv.slice(2);
if (!artifactDirectory) throw new Error("Usage: node scripts/check-packed-sdk-npm.mjs ARTIFACT_DIRECTORY");
const artifacts = resolve(artifactDirectory);
const tarballs = readdirSync(artifacts).filter((name) => name.endsWith(".tgz"));
const names = new Set(sdkNpmPackPackages.map((name) => `@spellkave/${name}`));
const run = promisify(execFile);
const npmInstall = (cwd, ...packages) =>
	run("npm", ["install", "--ignore-scripts", "--no-audit", "--no-fund", ...packages], { cwd });
const tsc = fileURLToPath(import.meta.resolve("typescript/bin/tsc"));
const repo = fileURLToPath(new URL("..", import.meta.url));

const fixture = mkdtempSync(join(tmpdir(), "sk-sdk-npm-consumer-"));
let registry;
try {
	registry = await startPackedSdkRegistry(tarballs.map((name) => join(artifacts, name)));
	const { url, manifests } = registry;
	if (manifests.length !== names.size || tarballs.length !== names.size || manifests.some(({ name }) => !names.has(name))) {
		throw new Error("The tarballs do not match the SDK pack package list");
	}

	const tooling = join(fixture, "types");
	mkdirSync(tooling);
	await npmInstall(tooling, "@types/node@24");

	for (const manifest of manifests) {
		const name = manifest.name;
		if (name === "@spellkave/cli" && manifest.private !== true) {
			throw new Error("The CLI tarball must remain private");
		}
		const shortName = name.slice("@spellkave/".length);
		const workspaceManifest = JSON.parse(readFileSync(
			new URL(`../packages/spellkave-${shortName}/package.json`, import.meta.url), "utf8",
		));
		// Asset exports such as "./docs/*" are files, not modules to import.
		const entries = Object.entries(workspaceManifest.exports)
			.filter(([, value]) => typeof value !== "string" || value.startsWith("./src/"))
			.map(([entry]) => name + entry.slice(1));
		const consumer = join(fixture, shortName);
		if (name === "@spellkave/scenario-kit") {
			// Behaviour runs record Git provenance. Use the current revision without checking out sources.
			execFileSync("git", ["clone", "--quiet", "--shared", "--no-checkout", repo, consumer]);
		} else {
			mkdirSync(consumer);
		}
		writeFileSync(join(consumer, ".npmrc"), `registry=https://registry.npmjs.org/\n@spellkave:registry=${url}\n`);
		// npm resolves the package's own dependency closure from the tarball metadata.
		await npmInstall(consumer, `${name}@${manifest.version}`);

		if (name === "@spellkave/world-manifest") checkAuthoringDocs(consumer, tarballs, artifacts);
		if (name === "@spellkave/host") checkMapWorker(consumer);

		const terminalEntry = "@spellkave/world-map/node/terminal";
		const vitestEntries = name === "@spellkave/scenario-kit"
			? ["@spellkave/scenario-kit/narrate", "@spellkave/scenario-kit/steps", "@spellkave/scenario-kit/vitest"]
			: [];
		checkRuntime(consumer, entries.filter((entry) => entry !== terminalEntry && !vitestEntries.includes(entry)), name);
		if (vitestEntries.length > 0) {
			// A Gherkin suite selects its Vitest and reporter peers together.
			const peers = Object.keys(manifest.peerDependenciesMeta).map(
				(peer) => `${peer}@${manifest.peerDependencies[peer]}`,
			);
			await npmInstall(consumer, ...peers);
			checkBehaviour(consumer);
		}
		if (entries.includes(terminalEntry)) {
			// The terminal API explicitly requires the optional TUI peer.
			const peer = "@earendil-works/pi-tui";
			await npmInstall(consumer, `${peer}@${manifest.peerDependencies[peer]}`);
			checkRuntime(consumer, [terminalEntry], name);
		}
		for (const bin of Object.keys(manifest.bin ?? {})) {
			execFileSync(join(consumer, "node_modules", ".bin", bin), ["--help"], { cwd: consumer });
		}

		const validatorTypecheck = name === "@spellkave/world-manifest" ? `
import { validateManifestToml } from "@spellkave/world-manifest";
const validate: (manifest: string) => readonly unknown[] = validateManifestToml;
validate('schema_version = "1.0.0"');
// @ts-expect-error A manifest is TOML text.
validateManifestToml(123);
` : "";
		writeFileSync(join(consumer, "consumer.mts"), importStatements(entries) + validatorTypecheck);
		// SpacetimeDB's declarations use extensionless re-exports and server-only ambient types.
		execFileSync(process.execPath, [tsc, "--module", "ESNext", "--moduleResolution", "Bundler",
			"--target", "ES2022", "--strict", "--skipLibCheck",
			"--typeRoots", join(tooling, "node_modules", "@types"),
			"--noUncheckedSideEffectImports", "--noEmit", "consumer.mts"], { cwd: consumer, stdio: "inherit" });
		console.log(`${name}: standalone install, runtime and TypeScript passed for ${entries.length} entry points`);
	}
	await checkOfflineCli(fixture, manifests, tarballs);
} finally {
	registry?.server.close();
	rmSync(fixture, { recursive: true, force: true });
}

// The website renders the authoring docs, including the pattern catalogue,
// from the installed package.
function checkAuthoringDocs(consumer, tarballs, artifacts) {
	const tarball = tarballs.find((file) => file.startsWith("spellkave-world-manifest-"));
	const listed = execFileSync("tar", ["-tzf", join(artifacts, tarball)], { encoding: "utf8" }).split("\n");
	const patterns = listed.filter((path) => /^package\/docs\/patterns\/[^/]+\.md$/.test(path));
	if (patterns.length === 0) throw new Error(`${tarball} has no docs/patterns/*.md`);
	const page = patterns[0].slice("package/docs/".length);
	execFileSync(process.execPath, ["--input-type=module", "--eval", `
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
const path = fileURLToPath(import.meta.resolve("@spellkave/world-manifest/docs/${page}"));
assert.ok(readFileSync(path, "utf8").length > 0);
`], { cwd: consumer, stdio: "inherit" });
	console.log(`@spellkave/world-manifest: ${patterns.length} docs/patterns pages packed and resolvable`);
}

function importStatements(entries) {
	return entries.map((specifier) => `import ${JSON.stringify(specifier)};\n`).join("");
}

// These entry points register Vitest hooks and steps when imported.
function checkBehaviour(consumer) {
	mkdirSync(join(consumer, "behaviour"));
	writeFileSync(join(consumer, "behaviour/installed.feature"), `Feature: Installed behaviour
  Scenario: Load the packed steps
    Given the installed steps loaded
`);
	writeFileSync(join(consumer, "steps.mjs"), `
import { Given } from "@spellkave/scenario-kit/narrate";
import { contractSteps } from "@spellkave/scenario-kit/steps";
import assert from "node:assert/strict";
Given("the installed steps loaded", () => assert.equal(typeof contractSteps, "function"));
`);
	writeFileSync(join(consumer, "vitest.config.mjs"), `
import { behaviourConfig } from "@spellkave/scenario-kit/vitest";
export default behaviourConfig({ steps: ["steps.mjs"] });
`);
	execFileSync(join(consumer, "node_modules", ".bin", "vitest"), ["run"], { cwd: consumer, stdio: "inherit" });
}

function checkRuntime(consumer, entries, name) {
	const validatorSmoke = name === "@spellkave/world-manifest" ? `
import assert from "node:assert/strict";
import { validateManifestToml } from "@spellkave/world-manifest";
const manifest = '#:schema https://spellkave.dev/schema/world-manifest-1.0.0.json\\nschema_version = "1.0.0"\\n';
assert.deepEqual(validateManifestToml(manifest), []);
` : "";
	const testLabSmoke = name === "@spellkave/live-test-kit" ? `
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { liveLaneTest } from "@spellkave/live-test-kit/lanes";
import { publisherSqlReader } from "@spellkave/live-test-kit/sql-snapshot";
assert.equal(typeof publisherSqlReader, "function");
const lane = liveLaneTest({ root: process.cwd(), include: [], lane: "live" });
assert.ok(existsSync(lane.setupFiles[0]));
assert.ok(existsSync(lane.reporters[1]));
` : "";
	execFileSync(process.execPath, ["--no-experimental-strip-types", "--input-type=module",
		"--eval", importStatements(entries) + validatorSmoke + testLabSmoke], { cwd: consumer, stdio: "inherit" });
}

// Exercise the installed worker under plain Node, outside workspace source resolution.
function checkMapWorker(consumer) {
	writeFileSync(join(consumer, "map-worker.mjs"), `
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { projectMapInWorker } from "@spellkave/host/node";
import { readPlaceTopology, readMapLayers } from "@spellkave/world-client";
import { snapshotDbFromRows } from "@spellkave/world-client/testing";
const requireSession = createRequire(import.meta.resolve("@spellkave/host/node"));
assert.throws(() => requireSession.resolve("tsx"), { code: "MODULE_NOT_FOUND" });
const db = snapshotDbFromRows({
  place_graph_definition: [{ placeGraphId: "packed-graph", originCellRes10: 622215095455449087n,
    substrateId: "outdoor", metresPerUnit: 1 }],
  place_node: [{ nodeId: "packed-node", placeGraphId: "packed-graph", substrateId: "outdoor",
    displayName: "Packed place", posPresent: true, posX: 0, posY: 0 }],
  map_layer: [{ mapLayerId: "packed-art", placeGraphId: "packed-graph", assetModule: "module",
    assetPath: "maps/packed.webp", imageWidthPx: 256, imageHeightPx: 256, gridSizePx: 64,
    gridDistanceM: 1, localWidthCells: 4, localHeightCells: 4 }],
});
const input = { ...readPlaceTopology(db), map_layers: readMapLayers(db) };
const stamp = { tick: 42, timestamp: "2026-01-01T00:00:00Z" };
const result = await projectMapInWorker(input, stamp, AbortSignal.timeout(10000));
assert.equal(result.doc.nodes.length, 1);
assert.equal(typeof result.doc.nodes[0].id, "string");
assert.equal(result.doc.nodes[0].tags.name, "Packed place");
assert.equal(result.manifest.tick, stamp.tick);
assert.equal(result.manifest.timestamp, stamp.timestamp);
assert.equal(result.backdrops.length, 1);
assert.deepEqual(result.backdrops[0].asset, { module: "module", path: "maps/packed.webp" });
const abort = new AbortController();
abort.abort();
await assert.rejects(projectMapInWorker(input, stamp, abort.signal), /cancelled/);
`);
	execFileSync(process.execPath, ["--no-experimental-strip-types", "map-worker.mjs"], {
		cwd: consumer, stdio: "inherit", timeout: 20000,
	});
	console.log("@spellkave/host: packed map worker projected offline rows without tsx");
}

// Standalone installs above warm npm's cache for public registry dependencies.
// This second project installs the CLI closure from local tarballs with network
// fetching disabled, as a sibling checkout can do before the first release.
async function checkOfflineCli(fixture, manifests, tarballs) {
	const closure = new Set();
	function include(name) {
		if (closure.has(name)) return;
		closure.add(name);
		const manifest = manifests.find((manifest) => manifest.name === name);
		if (!manifest) throw new Error(`Missing packed runtime dependency ${name}`);
		for (const dependency of Object.keys({ ...manifest.dependencies, ...manifest.optionalDependencies, ...manifest.peerDependencies })) {
			if (names.has(dependency)) include(dependency);
		}
	}
	include("@spellkave/cli");
	const consumer = join(fixture, "offline-cli");
	mkdirSync(consumer);
	writeFileSync(join(consumer, "package.json"), '{"private":true,"type":"module"}\n');
	await npmInstall(consumer, "--offline", ...tarballs.filter((file) =>
		manifests.some(({ name, version }) => closure.has(name) && file === `${name.slice(1).replace("/", "-")}-${version}.tgz`),
	).map((file) => join(artifacts, file)));
	const bin = join(consumer, "node_modules/.bin/sk");
	const options = { cwd: consumer, encoding: "utf8", timeout: 30000,
		env: { ...process.env, SPELLKAVE_HOME: join(consumer, "home"),
			SPELLKAVE_PLUGIN_MANIFEST: join(consumer, "package.json"),
			SPELLKAVE_AUTHOR_LOCAL_TARGET: "", SPELLKAVE_AUTHOR_BUNDLE: "" } };
	const help = await run(bin, ["--help"], options);
	if (!(help.stdout + help.stderr).includes("sk [global options]")) throw new Error("Installed sk --help did not print CLI usage");
	writeFileSync(join(consumer, "manifest.toml"), '#:schema https://spellkave.dev/schema/world-manifest-1.0.0.json\nschema_version = "1.0.0"\n');
	const result = JSON.parse(execFileSync(bin, ["--format", "jsonl", "validate", "manifest.toml"], options));
	if (result.kind !== "validate_result" || result.valid !== true) {
		throw new Error(`Installed sk validate failed: ${JSON.stringify(result)}`);
	}
	console.log("@spellkave/cli: offline tarball install, installed sk --help and offline validate passed");
}
