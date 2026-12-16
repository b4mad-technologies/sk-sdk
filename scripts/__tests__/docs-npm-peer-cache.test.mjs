import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import { checkPackedCliPlugin } from "../lib/check-packed-cli-plugin.mjs";
import { startPackedSdkRegistry } from "../lib/packed-sdk-registry.mjs";
import { isolatedNpmEnvironment } from "../lib/sdk-npm-published.mjs";

const run = promisify(execFile);

test("offline peer-plugin verification reuses only the run's warmed registry cache", async (t) => {
	const root = mkdtempSync(join(tmpdir(), "sk-sdk-peer-cache-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const config = join(root, "npm");
	mkdirSync(config);
	const env = isolatedNpmEnvironment(process.env, config);
	const tarballs = [];
	// Small SDK doubles exercise real npm registry resolution and the full plugin
	// verifier, including its generated runtime identity assertions.
	for (const name of ["cli-plugin", "tool-contracts", "cli"]) {
		const source = join(root, name);
		mkdirSync(source);
		const manifest = { name: `@spellkave/${name}`, version: "0.7.3", type: "module",
			exports: name === "tool-contracts" ? { "./operation": "./index.js" } : "./index.js" };
		if (name === "cli") manifest.dependencies = { "@spellkave/cli-plugin": "0.7.3", "@spellkave/tool-contracts": "0.7.3" };
		writeFileSync(join(source, "package.json"), JSON.stringify(manifest));
		writeFileSync(join(source, "index.js"), name === "cli-plugin"
			? "export const definePlugin = x => x; export const defineGroup = x => x;\n"
			: "export const defineOperation = x => x;\n");
		const packed = JSON.parse(execFileSync("npm", ["pack", "--offline", "--ignore-scripts", "--json"], { cwd: source, env, encoding: "utf8" }));
		tarballs.push(join(source, packed[0].filename));
	}
	const registry = await startPackedSdkRegistry(tarballs);
	t.after(() => registry.server.close());
	const consumer = join(root, "consumer");
	mkdirSync(consumer);
	writeFileSync(join(consumer, "package.json"), '{"private":true,"type":"module"}');
	writeFileSync(join(consumer, ".npmrc"), `@spellkave:registry=${registry.url}\n`);
	const options = { cwd: consumer, env, encoding: "utf8" };
	await run("npm", ["install", "--save-exact", "--ignore-scripts", "--no-audit", "--no-fund",
		"@spellkave/cli@0.7.3", "@spellkave/cli-plugin@0.7.3", "@spellkave/tool-contracts@0.7.3"], options);
	// Close the only registry before the proof. --offline must use cached
	// metadata even though package.json and the lock refer to registry versions.
	await new Promise((resolve) => registry.server.close(resolve));
	const bin = join(consumer, "sk-test.mjs");
	writeFileSync(bin, `#!${process.execPath}
await import("@example/packed-peer-plugin");
console.log(JSON.stringify({ plugins: [{ name: "@example/packed-peer-plugin" }] }));
`, { mode: 0o755 });
	const before = readFileSync(join(consumer, "package.json"), "utf8");
	const lock = readFileSync(join(consumer, "package-lock.json"), "utf8");
	assert.equal(JSON.parse(before).dependencies["@spellkave/cli-plugin"], "0.7.3");
	// This recreates the original failure: a new cache has no registry metadata.
	const empty = join(root, "empty");
	mkdirSync(empty);
	assert.throws(() => checkPackedCliPlugin(consumer, bin, {
		...options, env: isolatedNpmEnvironment(env, empty),
	}), /Command failed: npm install --offline/);
	checkPackedCliPlugin(consumer, bin, options);
	assert.equal(readFileSync(join(consumer, "package.json"), "utf8"), before);
	assert.equal(readFileSync(join(consumer, "package-lock.json"), "utf8"), lock);

	const incompatible = join(root, "incompatible");
	mkdirSync(incompatible);
	writeFileSync(join(incompatible, "package.json"), JSON.stringify({
		name: "@example/incompatible-peer", version: "1.0.0",
		peerDependencies: { "@spellkave/cli-plugin": ">=0.8.0 <0.9.0" },
	}));
	const packed = JSON.parse(execFileSync("npm", ["pack", "--offline", "--ignore-scripts", "--json"], { ...options, cwd: incompatible }));
	await assert.rejects(run("npm", ["install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund",
		join(incompatible, packed[0].filename)], options), /ERESOLVE|ENOTCACHED/);
});
