import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isolatedNpmEnvironment } from "./sdk-npm-published.mjs";

/** Reuse the installed consumer: no registry, build, world or extra SDK copy. */
export function checkPackedCliPlugin(consumer, bin, options) {
	const started = performance.now();
	const manifestPath = join(consumer, "package.json");
	const originalManifest = readFileSync(manifestPath, "utf8");
	const lockPath = join(consumer, "package-lock.json");
	const originalLock = readFileSync(lockPath, "utf8");
	const cli = JSON.parse(readFileSync(join(consumer, "node_modules/@spellkave/cli/package.json"), "utf8"));
	const [major, minor] = cli.version.split(".").map(Number);
	// Prereleases require opting in to their exact patch tuple in a comparator.
	const minimum = cli.version.includes("-") ? cli.version : `${major}.${minor}.0`;
	const range = `>=${minimum} <${major}.${minor + 1}.0`;
	const peerDependencies = { "@spellkave/cli-plugin": range, "@spellkave/tool-contracts": range };
	const source = join(consumer, "packed-plugin-source");
	const helper = join(source, "node_modules/@example/bundled-helper");
	mkdirSync(helper, { recursive: true });
	writeFileSync(join(helper, "package.json"), JSON.stringify({
		name: "@example/bundled-helper", version: "1.0.0", type: "module", main: "index.js", peerDependencies,
	}));
	writeFileSync(join(helper, "index.js"), "export const bundled = true;\n");
	writeFileSync(join(source, "package.json"), JSON.stringify({
		name: "@example/packed-peer-plugin", version: "1.0.0", type: "module", main: "index.js",
		files: ["index.js"], peerDependencies,
		dependencies: { "@example/bundled-helper": "1.0.0" },
		bundledDependencies: ["@example/bundled-helper"],
	}));
	writeFileSync(join(source, "index.js"), `
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { defineGroup, definePlugin } from "@spellkave/cli-plugin";
import { defineOperation } from "@spellkave/tool-contracts/operation";
import { bundled } from "@example/bundled-helper";
const host = createRequire(import.meta.resolve("@spellkave/cli"));
assert.equal(definePlugin, (await import(pathToFileURL(host.resolve("@spellkave/cli-plugin")).href)).definePlugin);
assert.equal(defineOperation, (await import(pathToFileURL(host.resolve("@spellkave/tool-contracts/operation")).href)).defineOperation);
assert.equal(bundled, true);
export default definePlugin({ package: "@example/packed-peer-plugin",
  root: defineGroup({ name: "packed-peer", description: "Packed peer dependency proof", children: [] }) });
`);
	const home = join(source, "home");
	mkdirSync(home);
	// Keep fresh config and home files, but retain metadata warmed by this run's
	// registry installs. npm revalidates the host's dependencies during install.
	const isolated = { ...options, env: { ...isolatedNpmEnvironment(options.env, home, options.env.npm_config_cache), HOME: home,
		XDG_CONFIG_HOME: join(home, "config"), XDG_STATE_HOME: join(home, "state"),
		XDG_CACHE_HOME: join(home, "cache"), SPELLKAVE_HOME: join(home, "spellkave"),
		SPELLKAVE_PLUGIN_MANIFEST: manifestPath, SPELLKAVE_NO_UPDATE_CHECK: "1" } };
	const npmOptions = { ...isolated, cwd: source };
	try {
		const packed = JSON.parse(execFileSync("npm", ["pack", "--offline", "--ignore-scripts", "--json"], npmOptions));
		execFileSync("npm", ["install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund",
			join(source, packed[0].filename)], isolated);
		const manifest = JSON.parse(originalManifest);
		writeFileSync(manifestPath, JSON.stringify({ ...manifest, sk: { plugins: [
			{ package: "@example/packed-peer-plugin", group: "packed-peer" },
		] } }));
		const versions = JSON.parse(execFileSync(bin, ["--format", "json", "--version"], isolated));
		assert.ok(versions.plugins.some((plugin) => plugin.name === "@example/packed-peer-plugin"));
		const lock = JSON.parse(readFileSync(lockPath, "utf8"));
		for (const name of Object.keys(peerDependencies)) {
			assert.deepEqual(Object.keys(lock.packages).filter((path) => path.endsWith(`node_modules/${name}`)),
				[`node_modules/${name}`], `${name}: expected one host SDK copy`);
		}
		console.log(`@spellkave/cli: packed peer plugin with bundled helper loaded offline with host SDK identity (${((performance.now() - started) / 1000).toFixed(1)}s)`);
	} finally {
		writeFileSync(manifestPath, originalManifest);
		writeFileSync(lockPath, originalLock);
		rmSync(source, { recursive: true, force: true });
	}
}
