export const sdkNpmPublishPackages = [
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
];

// The CLI is distributed locally before its first registry release.
export const sdkNpmPackPackages = [...sdkNpmPublishPackages, "cli"];

export function sdkNpmPublishTarballs(version) {
	return sdkNpmPublishPackages.map((name) => `spellkave-${name}-${version}.tgz`);
}
