import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { sdkNpmPublishPackages, sdkNpmPublishTarballs } from "./lib/sdk-npm-packages.mjs";
import { isSdkNpmVersion, sdkNpmDryRunArguments } from "./lib/sdk-npm-version.mjs";

const [version, directory, ...extra] = process.argv.slice(2);
if (!isSdkNpmVersion(version) || !directory || extra.length) {
	throw new Error("Usage: node scripts/dry-run-sdk-npm.mjs VERSION ARTIFACT_DIRECTORY");
}
const artifacts = resolve(directory);
const expected = sdkNpmPublishTarballs(version);
assert.deepEqual(readdirSync(artifacts).filter((name) => name.endsWith(".tgz")).sort(), [...expected].sort(),
	"Packed tarballs must exactly match the release package set and version");
const names = new Set(sdkNpmPublishPackages.map((name) => `@spellkave/${name}`));

// Validate the entire set before running npm, so stale or mixed-version artifacts fail clearly.
for (const [index, tarball] of expected.entries()) {
	const manifest = JSON.parse(execFileSync("tar", ["-xOf", join(artifacts, tarball), "package/package.json"], { encoding: "utf8" }));
	assert.equal(manifest.name, `@spellkave/${sdkNpmPublishPackages[index]}`, `${tarball}: unexpected package name`);
	assert.equal(manifest.version, version, `${manifest.name}: tarball version must match release version ${version}`);
	assert.notEqual(manifest.private, true, `${manifest.name}: private packages cannot be published`);
	assert.deepEqual(manifest.publishConfig, { access: "public", registry: "https://registry.npmjs.org/" });
	assert.equal(manifest.repository.url, "git+https://github.com/b4mad-technologies/sk-sdk.git");
	for (const [dependency, range] of Object.entries({ ...manifest.dependencies, ...manifest.optionalDependencies, ...manifest.peerDependencies })) {
		assert.ok(!/^(workspace:|file:|link:)/.test(range), `${manifest.name}: local dependency ${dependency}`);
		if (names.has(dependency)) assert.equal(range, version, `${manifest.name}: ${dependency} must use release version ${version}`);
	}
}
for (const tarball of expected) {
	console.log(`Dry-run publishing ${tarball}`);
	execFileSync("npm", sdkNpmDryRunArguments(version, join(artifacts, tarball)), { stdio: "inherit" });
}
