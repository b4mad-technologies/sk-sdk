import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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
