import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { sdkNpmPublishPackages, sdkNpmPublishTarballs } from "../lib/sdk-npm-packages.mjs";
import { checkPublishedVersions, isolatedNpmEnvironment, parseSdkCheckArguments } from "../lib/sdk-npm-published.mjs";

test("the public release set includes docs-theme and both programs in tarball order", () => {
	assert.deepEqual(sdkNpmPublishPackages, [
		"docs-theme", "agent-observability", "scenario-kit", "cli-plugin", "play-tools", "world-client", "host",
		"live-test-kit", "author-tools", "tool-contracts", "world-manifest", "world-model", "world-map",
		"cli", "player-mcp",
	]);
	assert.equal(new Set(sdkNpmPublishPackages).size, sdkNpmPublishPackages.length);
	assert.deepEqual(sdkNpmPublishTarballs("0.0.0-ci"), sdkNpmPublishPackages.map((name) => `spellkave-${name}-0.0.0-ci.tgz`));
});

test("release tooling can parse the ordered publish inventory as text", () => {
	const source = readFileSync(new URL("../lib/sdk-npm-packages.mjs", import.meta.url), "utf8");
	const match = source.match(/export const sdkNpmPublishPackages\s*=\s*(\[[\s\S]*?\]);/);
	assert.ok(match, "publish inventory is a literal array");
	const packages = JSON.parse(match[1].replace(/,\s*\]/g, "]"));
	assert.deepEqual(packages, sdkNpmPublishPackages);
	assert.ok(packages.length > 0);
	for (const name of packages) assert.match(name, /^[a-z][a-z0-9-]*$/);
	assert.equal(new Set(packages).size, packages.length);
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
		name: `@spellkave/${sdkNpmPublishPackages[0]}`, version: "0.1.2",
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

test("the install check takes an artifact directory or one exact published version", () => {
	assert.deepEqual(parseSdkCheckArguments(["artifacts"]), { mode: "packed", artifactDirectory: "artifacts" });
	assert.deepEqual(parseSdkCheckArguments(["--published", "1.2.3"]), { mode: "published", version: "1.2.3" });
	assert.deepEqual(parseSdkCheckArguments(["--published", "0.0.0-stage"]), { mode: "published", version: "0.0.0-stage" });
	for (const version of ["latest", "^1.2.3", "1.2", "v1.2.3"]) {
		assert.throws(() => parseSdkCheckArguments(["--published", version]), /one exact version/);
	}
	for (const args of [[], ["--published"], ["--published", "1.2.3", "extra"], ["--other"], ["one", "two"]]) {
		assert.throws(() => parseSdkCheckArguments(args), /Usage:/);
	}
});

test("the published check names every missing package and only reports metadata", async () => {
	const lines = [];
	const log = (line) => lines.push(line);
	const complete = { version: "1.2.3", "dist.integrity": "sha512-x", "dist.attestations": { provenance: {} }, "dist-tags": { latest: "1.2.3" } };
	const names = await checkPublishedVersions("1.2.3", async () => complete, log);
	assert.equal(names.length, sdkNpmPublishPackages.length);
	assert.ok(names.includes("@spellkave/docs-theme"));
	assert.match(lines[0], /integrity present, provenance present, dist-tag latest 1\.2\.3$/);

	lines.length = 0;
	await checkPublishedVersions("1.2.3", async () => ({ version: "1.2.3" }), log);
	assert.match(lines[0], /integrity not reported, provenance not reported/);

	await assert.rejects(
		checkPublishedVersions("1.2.3", async (spec) => /\/(cli|host)@/.test(spec) ? undefined : complete, log),
		/for 2 of 15 packages:\n  @spellkave\/host\n  @spellkave\/cli$/,
	);
});

test("the published check hides the caller's npm settings and tokens", (t) => {
	const directory = mkdtempSync(join(tmpdir(), "sk-sdk-npm-env-test-"));
	t.after(() => rmSync(directory, { recursive: true, force: true }));
	const environment = isolatedNpmEnvironment({
		PATH: "/bin", NPM_TOKEN: "a", NODE_AUTH_TOKEN: "b", NPM_CONFIG_USERCONFIG: "/home/x/.npmrc",
		"npm_config_//registry.npmjs.org/:_authToken": "c",
	}, directory);
	assert.deepEqual(Object.keys(environment).sort(), [
		"PATH", "npm_config_cache", "npm_config_globalconfig", "npm_config_registry", "npm_config_userconfig",
	]);
	assert.equal(readFileSync(environment.npm_config_userconfig, "utf8"), "");
});
