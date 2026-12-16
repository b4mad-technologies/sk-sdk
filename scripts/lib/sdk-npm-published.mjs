import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { sdkNpmPublishPackages } from "./sdk-npm-packages.mjs";

export const publicRegistry = "https://registry.npmjs.org/";
const usage = "Usage: node scripts/check-packed-sdk-npm.mjs ARTIFACT_DIRECTORY | --published VERSION";
const exactVersion = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-[0-9A-Za-z-]+(\.[0-9A-Za-z-]+)*)?$/;

export function parseSdkCheckArguments(args) {
	if (args[0] === "--published") {
		if (args.length !== 2) throw new Error(usage);
		if (!exactVersion.test(args[1])) throw new Error(`--published needs one exact version, not "${args[1]}"\n${usage}`);
		return { mode: "published", version: args[1] };
	}
	if (args.length !== 1 || !args[0] || args[0].startsWith("-")) throw new Error(usage);
	return { mode: "packed", artifactDirectory: args[0] };
}

// npm must not see the caller's settings or tokens: drop every npm variable
// and point both config files at empty files inside the temporary directory.
export function isolatedNpmEnvironment(environment, directory, cache = join(directory, "cache")) {
	const clean = Object.fromEntries(Object.entries(environment).filter(
		([key]) => !/^(npm_config_|npm_token$|node_auth_token$)/i.test(key),
	));
	const userconfig = join(directory, "userconfig");
	const globalconfig = join(directory, "globalconfig");
	writeFileSync(userconfig, "");
	writeFileSync(globalconfig, "");
	return {
		...clean,
		npm_config_userconfig: userconfig,
		npm_config_globalconfig: globalconfig,
		npm_config_cache: cache,
		npm_config_registry: publicRegistry,
	};
}

/**
 * Looks up every SDK package at `version`. `view(spec)` returns the parsed
 * `npm view` result, or undefined when the registry does not have that version.
 * Missing versions fail; integrity and provenance are only reported.
 */
export async function checkPublishedVersions(version, view, log = console.log) {
	const names = sdkNpmPublishPackages.map((name) => `@spellkave/${name}`);
	const missing = [];
	for (const name of names) {
		const published = await view(`${name}@${version}`);
		if (published?.version !== version) {
			missing.push(name);
			continue;
		}
		const integrity = published["dist.integrity"] ? "present" : "not reported";
		const provenance = published["dist.attestations"]?.provenance ? "present" : "not reported";
		const latest = published["dist-tags"]?.latest ?? "not reported";
		log(`${name}@${version}: integrity ${integrity}, provenance ${provenance}, dist-tag latest ${latest}`);
	}
	if (missing.length > 0) {
		throw new Error(`Version ${version} is not on ${publicRegistry} for ${missing.length} of ${names.length} packages:\n  ${missing.join("\n  ")}`);
	}
	return names;
}
