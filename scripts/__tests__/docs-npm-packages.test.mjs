import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { sdkNpmPublishPackages, sdkNpmPublishTarballs } from "../lib/sdk-npm-packages.mjs";

test("the public release set includes both programs in tarball order", () => {
	assert.deepEqual(sdkNpmPublishPackages, [
		"agent-observability", "scenario-kit", "cli-plugin", "play-tools", "world-client", "host",
		"live-test-kit", "author-tools", "tool-contracts", "world-manifest", "world-model", "world-map",
		"cli", "player-mcp",
	]);
	assert.equal(new Set(sdkNpmPublishPackages).size, sdkNpmPublishPackages.length);
	assert.deepEqual(sdkNpmPublishTarballs("0.0.0-ci"), sdkNpmPublishPackages.map((name) => `spellkave-${name}-0.0.0-ci.tgz`));
});

test("publish dry-run rejects missing artifacts and mislabeled embedded versions before npm runs", (t) => {
	const directory = mkdtempSync(join(tmpdir(), "sk-sdk-release-test-"));
	t.after(() => rmSync(directory, { recursive: true, force: true }));
	const script = fileURLToPath(new URL("../dry-run-sdk-npm.mjs", import.meta.url));
	const run = () => spawnSync(process.execPath, [script, "0.1.3", directory], { encoding: "utf8" });
	let result = run();
	assert.notEqual(result.status, 0);
	assert.match(result.stderr, /exactly match the release package set and version/);
	assert.ok(!result.stdout.includes("Dry-run publishing"));

	// All filenames claim the requested version, but the first archive contains an older release.
	const tarballs = sdkNpmPublishTarballs("0.1.3");
	for (const tarball of tarballs) writeFileSync(join(directory, tarball), "");
	const fixture = join(directory, "fixture");
	mkdirSync(join(fixture, "package"), { recursive: true });
	writeFileSync(join(fixture, "package/package.json"), JSON.stringify({
		name: "@spellkave/agent-observability", version: "0.1.2",
	}));
	execFileSync("tar", ["-czf", join(directory, tarballs[0]), "-C", fixture, "package"]);
	result = run();
	assert.notEqual(result.status, 0);
	assert.match(result.stderr, /tarball version must match release version 0.1.3/);
	assert.ok(!result.stdout.includes("Dry-run publishing"));
});

test("every packed workspace runtime dependency is in the pack set", () => {
	const packed = new Set(sdkNpmPublishPackages.map((name) => `@spellkave/${name}`));
	for (const name of sdkNpmPublishPackages) {
		const manifest = JSON.parse(readFileSync(new URL(`../../packages/spellkave-${name}/package.json`, import.meta.url), "utf8"));
		for (const [dependency, range] of Object.entries({
			...manifest.dependencies, ...manifest.optionalDependencies, ...manifest.peerDependencies,
		})) {
			if (range.startsWith("workspace:")) assert.ok(packed.has(dependency), `${manifest.name} needs ${dependency}`);
		}
	}
});
