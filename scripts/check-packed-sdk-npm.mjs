import { checkPackedOidc } from "./lib/check-packed-oidc.mjs";
import { checkPackedCliPlugin } from "./lib/check-packed-cli-plugin.mjs";
import { checkQueryCoverage } from "./lib/check-query-coverage.mjs";
import assert from "node:assert/strict";
import { checkInstalledOperations } from "./check-installed-operations.mjs";
import { execFile, execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { startPackedSdkRegistry } from "./lib/packed-sdk-registry.mjs";
import { sdkNpmPublishPackages } from "./lib/sdk-npm-packages.mjs";
import { checkPublishedVersions, isolatedNpmEnvironment, parseSdkCheckArguments, publicRegistry } from "./lib/sdk-npm-published.mjs";

const target = parseSdkCheckArguments(process.argv.slice(2));
const run = promisify(execFile);
const npmInstall = (cwd, ...packages) =>
	run("npm", ["install", "--save-exact", "--ignore-scripts", "--no-audit", "--no-fund", ...packages], { cwd });
const tsc = fileURLToPath(import.meta.resolve("typescript/bin/tsc"));
const repo = fileURLToPath(new URL("..", import.meta.url));

const fixture = mkdtempSync(join(tmpdir(), "sk-sdk-npm-consumer-"));
let registry;
try {
	const config = join(fixture, "npm");
	mkdirSync(config);
	// Both sources warm their own cache, never the caller's npm environment.
	const environment = isolatedNpmEnvironment(process.env, config);
	for (const key of Object.keys(process.env)) delete process.env[key];
	Object.assign(process.env, environment);

	const source = target.mode === "published"
		? await publishedSource(target.version, fixture)
		: await packedSource(resolve(target.artifactDirectory));

	const tooling = join(fixture, "types");
	mkdirSync(tooling);
	await npmInstall(tooling, "@types/node@24");

	for (const { name, version } of source.packages) {
		const shortName = name.slice("@spellkave/".length);
		const consumer = join(fixture, shortName);
		if (name === "@spellkave/scenario-kit") {
			// Behaviour runs record Git provenance. Use the current revision without checking out sources.
			execFileSync("git", ["clone", "--quiet", "--shared", "--no-checkout", repo, consumer]);
		} else {
			mkdirSync(consumer);
		}
		writeFileSync(join(consumer, ".npmrc"), `registry=${publicRegistry}\n@spellkave:registry=${source.registryUrl}\n`);
		// npm resolves the package's own dependency closure from the registry metadata.
		await npmInstall(consumer, `${name}@${version}`);

		const manifest = JSON.parse(readFileSync(join(consumer, "node_modules", name, "package.json"), "utf8"));
		assert.equal(manifest.version, version, `${name} installed an unexpected version`);
		if (target.mode === "packed") assert.match(manifest.gitHead ?? "", /^[a-f0-9]{40,64}$/, `${name} must carry its source revision`);
		assert.notEqual(manifest.private, true, `${name} must be public`);
		for (const file of ["LICENSE", "NOTICE"]) {
			assert.ok(existsSync(join(consumer, "node_modules", name, file)), `${name} must include ${file}`);
		}
		assert.deepEqual(manifest.publishConfig, { access: "public", registry: "https://registry.npmjs.org/" });
		for (const range of Object.values({ ...manifest.dependencies, ...manifest.optionalDependencies, ...manifest.peerDependencies })) {
			assert.ok(!/^(workspace:|file:)/.test(range), `${name} has a local dependency: ${range}`);
		}
		const workspaceManifest = JSON.parse(readFileSync(
			new URL(`../packages/spellkave-${shortName}/package.json`, import.meta.url), "utf8",
		));
		// Asset exports such as "./docs/*" are files, not modules to import.
		const entries = Object.entries(workspaceManifest.exports)
			.filter(([, value]) => typeof value !== "string" || value.startsWith("./src/"))
			.map(([entry]) => name + entry.slice(1));

		if (target.mode === "packed" && ["@spellkave/world-client", "@spellkave/cli"].includes(name)) await checkPackedOidc(consumer, shortName);
		if (name === "@spellkave/world-manifest") checkAuthoringDocs(consumer);
		if (name === "@spellkave/host") checkMapWorker(consumer);
		if (name === "@spellkave/author-tools") {
			checkBindingsData(consumer);
			checkToolPages(consumer);
		}

		const terminalEntry = "@spellkave/world-map/node/terminal";
		const vitestEntries = name === "@spellkave/scenario-kit"
			? ["@spellkave/scenario-kit/narrate", "@spellkave/scenario-kit/steps", "@spellkave/scenario-kit/vitest"]
			: [];
		// The theme root needs VitePress's Vue/CSS compiler. The release
		// tarball is built in docs-site-chrome.test.mjs; its Node helpers
		// still participate in these isolated runtime checks.
		const themeEntry = name === "@spellkave/docs-theme" ? name : undefined;
		checkRuntime(consumer, entries.filter((entry) => entry !== terminalEntry && entry !== themeEntry && !vitestEntries.includes(entry)), name);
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
	await checkInstalledPrograms(fixture, source);
} finally {
	registry?.server.close();
	rmSync(fixture, { recursive: true, force: true });
}

// Local tarballs are served by a temporary registry. Only this mode can require
// that the artifacts are exactly the pack set and install without a network.
async function packedSource(artifacts) {
	const tarballs = readdirSync(artifacts).filter((name) => name.endsWith(".tgz")).map((name) => join(artifacts, name));
	registry = await startPackedSdkRegistry(tarballs);
	const { url, manifests } = registry;
	const names = new Set(sdkNpmPublishPackages.map((name) => `@spellkave/${name}`));
	if (manifests.length !== names.size || tarballs.length !== names.size || manifests.some(({ name }) => !names.has(name))) {
		throw new Error("The tarballs do not match the SDK pack package list");
	}
	return {
		packages: manifests.map(({ name, version }) => ({ name, version })),
		registryUrl: url,
		// Standalone installs warm npm's cache for public registry dependencies.
		allPackagesInstall: ["--offline", ...tarballs],
		installLabel: "offline tarball install",
	};
}

// A published release is read from the public registry, without credentials.
async function publishedSource(version, fixture) {
	const config = join(fixture, "npm");
	const names = await checkPublishedVersions(version, async (spec) => {
		try {
			const { stdout } = await run("npm", ["view", spec, "version", "dist.integrity", "dist.attestations", "dist-tags", "--json"], { cwd: config });
			return stdout.trim() ? JSON.parse(stdout) : undefined;
		} catch (error) {
			// Anything but "not found", such as a network failure, is not a missing version.
			if (/\bE404\b/.test(error.stderr)) return undefined;
			throw error;
		}
	});
	return {
		packages: names.map((name) => ({ name, version })),
		registryUrl: publicRegistry,
		allPackagesInstall: names.map((name) => `${name}@${version}`),
		installLabel: "published registry install",
	};
}

// The website renders the authoring docs, including the pattern catalogue,
// from the installed package.
function checkAuthoringDocs(consumer) {
	const directory = join(consumer, "node_modules/@spellkave/world-manifest/docs/patterns");
	const patterns = existsSync(directory) ? readdirSync(directory).filter((file) => file.endsWith(".md")) : [];
	if (patterns.length === 0) throw new Error("@spellkave/world-manifest has no docs/patterns/*.md");
	const page = `patterns/${patterns[0]}`;
	execFileSync(process.execPath, ["--input-type=module", "--eval", `
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
const path = fileURLToPath(import.meta.resolve("@spellkave/world-manifest/docs/${page}"));
assert.ok(readFileSync(path, "utf8").length > 0);
`], { cwd: consumer, stdio: "inherit" });
	console.log(`@spellkave/world-manifest: ${patterns.length} docs/patterns pages packed and resolvable`);
}

// The tool pages ship in author-tools; a consumer finds every packaged page's
// file through authoringDocSourcePath, as the website does. Server pages name
// their file in @spellkave/bindings, a dependency of author-tools.
function checkToolPages(consumer) {
	execFileSync(process.execPath, ["--input-type=module", "--eval", `
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
const docs = await import("@spellkave/author-tools/docs");
const require = createRequire(fileURLToPath(import.meta.resolve("@spellkave/author-tools/docs")));
const read = (specifier) => readFileSync(require.resolve(specifier), "utf8");
for (const id of ["first-place", "onramp"]) {
	const metadata = docs.authoringDocMetadata(id);
	const installed = JSON.parse(readFileSync(new URL("../package.json", import.meta.resolve("@spellkave/author-tools")), "utf8"));
	assert.equal(metadata.provenance.package, installed.name);
	assert.equal(metadata.provenance.version, installed.version);
	assert.match(metadata.updated, /^\\d{4}-\\d{2}-\\d{2}T/);
	assert.ok(["tested", "unverified"].includes(metadata.quality));
	const specifier = docs.authoringDocSourcePath(id);
	assert.ok(specifier?.startsWith("@spellkave/author-tools/docs/"), id + ": " + specifier);
	assert.ok(read(specifier).length > 0, specifier);
}
assert.ok(docs.authoringDocSourcePath("topics/first-place")?.startsWith("@spellkave/bindings/docs/client/"));
let packaged = 0;
for (const doc of docs.listAuthoringDocs()) {
	const specifier = docs.authoringDocSourcePath(doc.id);
	if (specifier === undefined) continue;
	packaged += 1;
	assert.ok(read(specifier).length > 0, doc.id + ": " + specifier + " is not installed");
}
assert.ok(packaged > 100, "only " + packaged + " packaged pages");
`], { cwd: consumer, stdio: "inherit" });
	console.log("@spellkave/author-tools: tool pages packed; every page specifier resolves in the install");
}

// author-tools reads data files of @spellkave/bindings through its two reader
// modules. The installed dependency must resolve from the packed dist.
function checkBindingsData(consumer) {
	execFileSync(process.execPath, ["--input-type=module", "--eval", `
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const root = dirname(fileURLToPath(import.meta.resolve("@spellkave/author-tools")));
const data = await import(join(root, "bindings-data.js"));
assert.ok(Object.keys((await data.loadWorldDocs()).reducers).length > 0);
assert.ok(Object.keys((await data.loadWorldSchema()).tables).length > 0);
const docs = await import("@spellkave/author-tools/node");
const topics = await docs.listBindingsTopics();
assert.ok(topics.length > 0);
assert.ok(readFileSync(docs.resolveBindingsDoc(topics[0]), "utf8").length > 0);
assert.ok((await docs.listBindingsDocs("client/topics")).some((file) => file.path.endsWith(".toml")));
`], { cwd: consumer, stdio: "inherit" });
	console.log("@spellkave/author-tools: bindings data files resolve from the installed package");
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
	const playerAssetsSmoke = name === "@spellkave/player-mcp" ? `
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { defaultFontsRoot, defaultMapsDemoPath } from "@spellkave/player-mcp";
assert.ok(existsSync(defaultFontsRoot()));
assert.ok(existsSync(defaultMapsDemoPath()));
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
		"--eval", importStatements(entries) + validatorSmoke + playerAssetsSmoke + testLabSmoke], { cwd: consumer, stdio: "inherit" });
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

// A clean project installs ALL packages together and runs their programs.
async function checkInstalledPrograms(fixture, { allPackagesInstall, installLabel }) {
	const consumer = join(fixture, "installed-programs");
	mkdirSync(consumer);
	writeFileSync(join(consumer, "package.json"), '{"private":true,"type":"module"}\n');
	await npmInstall(consumer, ...allPackagesInstall);
	const bin = join(consumer, "node_modules/.bin/sk");
	const options = { cwd: consumer, encoding: "utf8", timeout: 30000,
		env: { ...process.env, SPELLKAVE_HOME: join(consumer, "home"),
			SPELLKAVE_PLUGIN_MANIFEST: join(consumer, "package.json"),
			SPELLKAVE_AUTHOR_LOCAL_TARGET: "", SPELLKAVE_AUTHOR_BUNDLE: "" } };
	const help = await run(bin, ["--help"], options);
	if (!(help.stdout + help.stderr).includes("sk [global options]")) throw new Error("Installed sk --help did not print CLI usage");
	const installedCli = JSON.parse(readFileSync(join(consumer, "node_modules/@spellkave/cli/package.json"), "utf8"));
	if (target.mode === "packed") {
		const versions = JSON.parse(execFileSync(bin, ["--format", "json", "--version"], options));
		assert.equal(versions.cli.version, installedCli.version);
		assert.equal(versions.cli.commit, installedCli.gitHead);
		const client = JSON.parse(readFileSync(join(consumer, "node_modules/@spellkave/world-client/package.json"), "utf8"));
		assert.equal(versions.bindings.version, client.dependencies["@spellkave/bindings"]);
		assert.ok(versions.docs.revision.length > 0);
		const text = execFileSync(bin, ["--format", "human", "version"], options);
		assert.ok(text.includes(versions.cli.commit));
		assert.ok(text.includes(versions.docs.revision));
		assert.ok(text.includes(versions.bindings.version));
		for (const query of ["empty scene", "player sees nothing", "empty actors", "cannot choose my cell"]) {
			const answer = JSON.parse(execFileSync(bin, ["--no-target", "--format", "json", "docs", "--query", query, "--limit", "3"], options));
			assert.equal(answer.ok, true);
			assert.equal(answer.details.shape, "hits");
			assert.ok(answer.details.ids.slice(0, 3).includes("empty-player-scene"), query + ": missing player diagnosis");
		}
		for (const query of ["multiple accounts", "switch profiles", "login expired"]) {
			const answer = JSON.parse(execFileSync(bin, ["--no-target", "--format", "json", "docs", "--query", query], options));
			assert.equal(answer.ok, true);
			assert.equal(answer.details.shape, "hits");
			assert.ok(answer.details.ids.slice(0, 5).includes("cli/configure"), query + ": missing account guide");
		}
		const configuration = JSON.parse(execFileSync(bin, ["--no-target", "--format", "json", "docs", "cli/configure", "--full"], options));
		assert.equal(configuration.ok, true);
		const publicDocs = await run(process.execPath, ["--input-type=module", "-e", 'import { readPublicDocs } from "@spellkave/host/public-docs"; console.log(JSON.stringify(readPublicDocs({ doc: "cli/configure", full: true }).structuredContent));'], options);
		assert.deepEqual(configuration.details, JSON.parse(publicDocs.stdout));
		for (const text of ["owner-login world add example-world --profile owner-world", "player-login world add example-world --profile player-world", "login.expired", "replaced_identity", "remembered last-used profile"]) {
			assert.ok(JSON.stringify(configuration).includes(text), "Installed account guide missing " + text);
		}
		const diagnosis = JSON.parse(execFileSync(bin, ["--no-target", "--format", "json", "docs", "empty-player-scene", "--full"], options));
		assert.equal(diagnosis.ok, true);
		for (const text of ["query --source live --kind actors", "workspace+live", "read_coverage.row_counts.actors", "actor inventory only", "stop and retain the world"]) {
			assert.ok(JSON.stringify(diagnosis).includes(text), `Installed diagnosis missing ${text}`);
		}
		for (const id of ["empty-player-scene", "playable-seats"]) {
			const rendered = execFileSync(bin, ["--no-target", "docs", id, "--full"], options);
			const boundary = rendered.indexOf("Optional first claim when no seat is held");
			assert.ok(boundary > 0, `${id}: missing optional first-claim branch`);
			const diagnosis = rendered.slice(0, boundary);
			assert.match(diagnosis, /seat held/);
			assert.match(diagnosis, /without claiming/);
			assert.doesNotMatch(diagnosis, /^sk .*seat (?:claim|list)\b/m);
			assert.match(rendered.slice(boundary), /missing, unavailable or already claimed, stop/);
		}
	}

	writeFileSync(join(consumer, "manifest.toml"), '#:schema https://spellkave.dev/schema/world-manifest-1.0.0.json\nschema_version = "1.0.0"\n');
	const result = JSON.parse(execFileSync(bin, ["--format", "jsonl", "validate", "manifest.toml"], options));
	if (result.kind !== "validate_result" || result.valid !== true) {
		throw new Error(`Installed sk validate failed: ${JSON.stringify(result)}`);
	}
	console.log(`@spellkave/cli: ${installLabel}, installed sk --help and offline validate passed`);
	for (const command of ["spellkave-player-mcp", "spellkave-player-mcp-local", "spellkave-player-mcp-health"]) {
		const help = await run(join(consumer, "node_modules/.bin", command), ["--help"], options);
		assert.match(help.stdout, new RegExp(`Usage: ${command}(?:\\s|$)`));
	}
	console.log("@spellkave/player-mcp: all installed bins loaded and printed help offline without a world");
	checkSiblingPlugins(consumer, bin, options);
	checkPackedCliPlugin(consumer, bin, options);
	await checkPackedOidc(consumer, "programs");
	checkInstalledOperations(consumer, bin, options);
	if (target.mode === "packed") checkQueryCoverage(consumer);
	const incompleteBin = join(fixture, "sk-incomplete.mjs");
	writeFileSync(incompleteBin, readFileSync(join(consumer, "node_modules/@spellkave/cli/bin/sk.js")));
	const incomplete = spawnSync(process.execPath, [incompleteBin, "--help"], options);
	assert.equal(incomplete.status, 1);
	assert.match(incomplete.stderr, /sk: CLI installation is incomplete\. Reinstall the matching CLI distribution\./);
	console.log("@spellkave/cli: incomplete install retains the actionable launcher diagnostic");
}

function checkSiblingPlugins(consumer, bin, options) {
	const plugins = ["javascript", "typescript"].map((language) => ({
		package: `./plugins/${language}`, group: `sibling-${language}`,
	}));
	const manifestPath = join(consumer, "package.json");
	const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
	writeFileSync(manifestPath, JSON.stringify({ ...manifest, sk: { plugins } }));
	for (const [index, entry] of plugins.entries()) {
		const typed = index === 1;
		const extension = typed ? "ts" : "js";
		const directory = join(consumer, entry.package);
		mkdirSync(directory, { recursive: true });
		writeFileSync(join(directory, "package.json"), JSON.stringify({
			name: `@example/${entry.group}`, type: "module", main: `./index.${extension}`,
		}));
		writeFileSync(join(directory, `message.${extension}`), `export const message${typed ? ": string" : ""} = "hello";\n`);
		writeFileSync(join(directory, `index.${extension}`), `
import { defineGroup, definePlugin, operationVerb } from "@spellkave/cli-plugin";
import { defineOperation } from "@spellkave/tool-contracts/operation";
import { Type } from "typebox";
import { message } from "./message${typed ? "" : ".js"}";
export default definePlugin({
  package: ${JSON.stringify(entry.package)},
  root: defineGroup({ name: ${JSON.stringify(entry.group)}, description: "Sibling plugin",
    children: [operationVerb(defineOperation({ world: "none", name: "hello", description: "Greet from sibling sources",
      parameters: Type.Object({ name: Type.String() }),
      async run(params) {
        return { kind: "ok", value: { kind: "sibling_greeting", text: message + " " + params.name } };
      },
    }), { render(outcome, ctx) { if (outcome.kind === "ok") ctx.out.record(outcome.value); } })],
  }),
});
`);
	}
	// Declaration discovery loads every configured module before any command runs.
	for (const entry of plugins) {
		const result = spawnSync(bin, ["--format", "jsonl", entry.group, "hello", "--name", entry.group], options);
		assert.equal(result.status, 0, `${entry.group}: ${result.stderr}\n${result.stdout}`);
		assert.deepEqual(JSON.parse(result.stdout), { kind: "sibling_greeting", text: `hello ${entry.group}` });
	}
	console.log("@spellkave/cli: installed sk loaded sibling JavaScript and unbuilt TypeScript plugins outside node_modules");
}
