export const docsThemePublishEnabled = true;

// Keep this literal list in sync with contract/npm-publish-packages.json (enforced by a test).
// Release tooling reads the JSON file.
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
