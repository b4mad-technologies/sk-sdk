// Waiting for owner go before the first docs-theme npm publish.
export const docsThemePublishEnabled = false;

// Release tooling reads this list as text; keep it a literal JSON-style array.
export const sdkNpmPublishPackages = [
	"docs-theme",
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

export function sdkNpmPackages(includeDocsTheme = docsThemePublishEnabled) {
	return sdkNpmPublishPackages.filter((name) => includeDocsTheme || name !== "docs-theme");
}

export function sdkNpmPublishTarballs(version) {
	return sdkNpmPublishPackages.map((name) => `spellkave-${name}-${version}.tgz`);
}
