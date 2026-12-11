const stableVersion = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const ciVersion = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)-ci\.[1-9]\d*$/;

export function isSdkNpmVersion(version) {
	return stableVersion.test(version ?? "") || ciVersion.test(version ?? "");
}

export function sdkNpmCiVersion(rootVersion, { GITHUB_REF_TYPE, GITHUB_REF_NAME, GITHUB_RUN_NUMBER }) {
	if (!stableVersion.test(rootVersion)) throw new Error("Root package.json version must be stable");
	if (GITHUB_REF_TYPE === "tag") {
		if (GITHUB_REF_NAME !== `v${rootVersion}`) {
			throw new Error(`Release tag ${GITHUB_REF_NAME} must match root package.json version: expected v${rootVersion}`);
		}
		return rootVersion;
	}
	if (!/^[1-9]\d*$/.test(GITHUB_RUN_NUMBER ?? "")) throw new Error("GITHUB_RUN_NUMBER must be a positive integer");
	return `${rootVersion}-ci.${GITHUB_RUN_NUMBER}`;
}

export function sdkNpmDryRunArguments(version, tarball) {
	return ["publish", tarball, "--dry-run", "--access", "public", ...(ciVersion.test(version) ? ["--tag", "ci"] : [])];
}
