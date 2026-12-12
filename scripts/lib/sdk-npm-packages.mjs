// Waiting for owner go before the first docs-theme npm publish.
export const docsThemePublishEnabled = false;

export function sdkNpmPackages(includeDocsTheme = docsThemePublishEnabled) {
	return [
		...(includeDocsTheme ? ["docs-theme"] : []),
		"agent-observability",
		"scenario-kit",
		"cli-plugin",
		"play-tools",
		"world-client",
		"host",
		"live-test-kit",
		"author-tools",
		"tool-contracts",
		"world-manifest",
		"world-model",
		"world-map",
		"cli",
		"player-mcp",
	];
}

export const sdkNpmPublishPackages = sdkNpmPackages();

export function sdkNpmPublishTarballs(version) {
	return sdkNpmPublishPackages.map((name) => `spellkave-${name}-${version}.tgz`);
}
