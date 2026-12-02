const worldSlugPattern = "([a-z][a-z0-9-]{0,63})";
const worldPath = "/w";
const osmPath = "/api/0.6";
const overpassPath = "/api/interpreter";
const transcriptPath = "/transcripts";
const metadataPath = "/.well-known/oauth-protected-resource";

export const programRoutes = {
	mcp: { path: "/mcp", description: "OAuth-protected, stateless Streamable HTTP MCP transport." },
	health: { path: "/healthz", description: "GET readiness probe." },
	metadata: { path: metadataPath, description: "GET or HEAD OAuth protected-resource metadata." },
	mcpMetadata: { path: `${metadataPath}/mcp`, description: "GET or HEAD MCP-specific alias for the OAuth metadata." },
	transcript: { path: `${transcriptPath}/<slug>`, description: "GET or HEAD a recorded public-world transcript. Requires sign-in." },
	osm: { path: `${worldPath}/<slug>${osmPath}/…`, description: "Read-only OSM API 0.6 for a world snapshot. Requires sign-in." },
	overpass: { path: `${worldPath}/<slug>${overpassPath}`, description: "GET or POST an Overpass query against a world snapshot. Requires sign-in." },
	tiles: { path: `${worldPath}/<slug>[/…]`, description: "GET or HEAD world tiles and map assets, including MapLibre style and tile metadata. Requires sign-in." },
} as const;

export const transcriptPathPattern = new RegExp(`^${transcriptPath}/${worldSlugPattern}$`);
export const worldApiPathPattern = new RegExp(
	String.raw`^${worldPath}/${worldSlugPattern}(?:${osmPath.replace(".", "\\.")}(/.*)?|${overpassPath}/?)$`,
);
export const worldTilesPathPattern = new RegExp(
	String.raw`^${worldPath}/${worldSlugPattern}(?:/(tiles\.json|backdrops\.json|style\.json|satellite\.pmtiles|maps-demo|tiles/(\d+)/(\d+)/(\d+)\.(?:pbf|mvt)|assets/(.+)|fonts/(.+)))?$`,
);
export function isOverpassPath(pathname: string): boolean {
	return pathname.includes(overpassPath);
}
