import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { sdkNpmPackPackages, sdkNpmPublishPackages, sdkNpmPublishTarballs } from "../lib/sdk-npm-packages.mjs";

test("packing the CLI does not expand the public release set", () => {
	assert.deepEqual(sdkNpmPublishPackages, [
		"agent-observability", "scenario-kit", "cli-plugin", "play-tools", "world-client", "host",
		"live-test-kit", "author-tools", "tool-contracts", "world-manifest", "world-model", "world-map",
	]);
	assert.equal(new Set(sdkNpmPackPackages).size, sdkNpmPackPackages.length);
	assert.deepEqual(sdkNpmPackPackages.filter((name) => !sdkNpmPublishPackages.includes(name)), ["cli"]);
	assert.ok(!sdkNpmPublishTarballs("0.0.0-ci").includes("spellkave-cli-0.0.0-ci.tgz"));
	const cli = JSON.parse(readFileSync(new URL("../../packages/spellkave-cli/package.json", import.meta.url), "utf8"));
	assert.equal(cli.private, true);
});

test("every packed workspace runtime dependency is in the pack set", () => {
	const packed = new Set(sdkNpmPackPackages.map((name) => `@spellkave/${name}`));
	for (const name of sdkNpmPackPackages) {
		const manifest = JSON.parse(readFileSync(new URL(`../../packages/spellkave-${name}/package.json`, import.meta.url), "utf8"));
		for (const [dependency, range] of Object.entries({
			...manifest.dependencies, ...manifest.optionalDependencies, ...manifest.peerDependencies,
		})) {
			if (range.startsWith("workspace:")) assert.ok(packed.has(dependency), `${manifest.name} needs ${dependency}`);
		}
	}
});
