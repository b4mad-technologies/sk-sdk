import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { sdkNpmPublishPackages } from "../lib/sdk-npm-packages.mjs";
import { isSdkNpmVersion, sdkNpmCiVersion, sdkNpmDryRunArguments } from "../lib/sdk-npm-version.mjs";

test("npm publish package contract matches the ordered SDK publish list", () => {
	const contract = JSON.parse(readFileSync(new URL("../../contract/npm-publish-packages.json", import.meta.url), "utf8"));
	assert.equal(contract.schemaVersion, 1);
	assert.deepEqual(contract.packages, sdkNpmPublishPackages);
});

test("PRs and main pushes use a prerelease of the root version", () => {
	for (const env of [
		{ GITHUB_EVENT_NAME: "pull_request", GITHUB_REF_TYPE: "branch", GITHUB_REF_NAME: "240/merge" },
		{ GITHUB_EVENT_NAME: "push", GITHUB_REF_TYPE: "branch", GITHUB_REF_NAME: "main" },
	]) {
		const version = sdkNpmCiVersion("0.10.0", { ...env, GITHUB_RUN_NUMBER: "123" });
		assert.equal(version, "0.10.0-ci.123");
		assert.ok(isSdkNpmVersion(version));
		assert.deepEqual(sdkNpmDryRunArguments(version, "/tmp/package.tgz"), [
			"publish", "/tmp/package.tgz", "--dry-run", "--access", "public", "--tag", "ci",
		]);
	}
	assert.equal(sdkNpmCiVersion("1.12.3", { GITHUB_RUN_NUMBER: "456" }), "1.12.3-ci.456");
});

test("release tags retain the exact stable version and default publish arguments", () => {
	const version = sdkNpmCiVersion("0.10.0", { GITHUB_REF_TYPE: "tag", GITHUB_REF_NAME: "v0.10.0" });
	assert.equal(version, "0.10.0");
	assert.ok(isSdkNpmVersion(version));
	assert.deepEqual(sdkNpmDryRunArguments(version, "/tmp/package.tgz"), [
		"publish", "/tmp/package.tgz", "--dry-run", "--access", "public",
	]);
	for (const tag of ["v0.1.0", "0.10.0", "v0.10.0-ci.123"]) {
		assert.throws(() => sdkNpmCiVersion("0.10.0", { GITHUB_REF_TYPE: "tag", GITHUB_REF_NAME: tag }), /expected v0\.10\.0/);
	}
});

test("invalid root versions and run numbers fail before packing", () => {
	for (const version of ["0.2", "v0.10.0", "01.2.0", "0.10.0-beta.1", "0.10.0+build"]) {
		assert.throws(() => sdkNpmCiVersion(version, { GITHUB_RUN_NUMBER: "123" }), /must be stable/);
	}
	for (const run of [undefined, "", "0", "01", "-1", "1.2", "123\n"]) {
		assert.throws(() => sdkNpmCiVersion("0.10.0", { GITHUB_RUN_NUMBER: run }), /positive integer/);
	}
	for (const version of [undefined, "0.10.0-ci", "0.10.0-ci.01", "0.10.0-ci.0", "0.10.0-beta.1"]) {
		assert.equal(isSdkNpmVersion(version), false);
	}
});
