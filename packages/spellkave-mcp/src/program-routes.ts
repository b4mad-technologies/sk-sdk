const worldSlugPattern = "([a-z][a-z0-9-]{0,63})";
const worldPath = "/w";
const osmPath = "/api/0.6";
const overpassPath = "/api/interpreter";
const transcriptPath = "/transcripts";
const metadataPath = "/.well-known/oauth-protected-resource";

const worldRoute = `${worldPath}/<slug>`;
const escapePath = (path: string) => path.replaceAll(".", "\\.");

export const tilesResource = {
	tileJson: "tiles.json",
	backdrops: "backdrops.json",
	style: "style.json",
	satellite: "satellite.pmtiles",
	demo: "maps-demo",
	tile: "tiles",
	assets: "assets",
	fonts: "fonts",
} as const;

export const osmResource = {
	capabilities: "/capabilities",
	map: "/map",
	nodes: "/nodes",
	ways: "/ways",
	relations: "/relations",
} as const;

const osmElementKinds = ["node", "way", "relation"] as const;
export const osmElementPathPattern = new RegExp(
	`^/(${osmElementKinds.join("|")})/([^/]+)(?:/(full))?/?$`,
);

export const programRoutes = {
	mcp: { path: "/mcp", description: "OAuth-protected, stateless Streamable HTTP MCP transport." },
	health: { path: "/healthz", description: "GET readiness probe." },
	metadata: { path: metadataPath, description: "GET or HEAD OAuth protected-resource metadata." },
	mcpMetadata: { path: `${metadataPath}/mcp`, description: "GET or HEAD MCP-specific alias for the OAuth metadata." },
	transcript: { path: `${transcriptPath}/<slug>`, description: "GET or HEAD a recorded public-world transcript. Requires sign-in." },
	osm: { path: `${worldRoute}${osmPath}/…`, description: "Read-only OSM API 0.6 from caller-scoped session map ports. Requires sign-in." },
	overpass: { path: `${worldRoute}${overpassPath}`, description: "GET or POST an Overpass query against the caller-scoped world source. Requires sign-in." },
	tiles: { path: worldRoute, description: "GET or HEAD caller-scoped world metadata. World map resources below also require sign-in." },
} as const;

const osmRoute = `${worldRoute}${osmPath}`;
export const osmResources = [
	`${osmRoute}${osmResource.capabilities}`,
	`${osmRoute}${osmResource.map}?bbox=<left>,<bottom>,<right>,<top>`,
	...Object.entries(osmResource)
		.filter(([name]) => name === "nodes" || name === "ways" || name === "relations")
		.map(([name, path]) => `${osmRoute}${path}?${name}=<ids>`),
	...osmElementKinds.map((kind) =>
		`${osmRoute}/${kind}/<id>${kind === "node" ? "" : "[/full]"}`),
];

const staticTilesResources = [
	tilesResource.tileJson,
	tilesResource.backdrops,
	tilesResource.style,
	tilesResource.satellite,
	tilesResource.demo,
];
const tileExtensions = ["pbf", "mvt"];
export const tilesResources = [
	...staticTilesResources,
	`${tilesResource.tile}/<z>/<x>/<y>.<${tileExtensions.join(" or ")}>`,
	`${tilesResource.assets}/<path>`,
	`${tilesResource.fonts}/<fontstack>/<range>.pbf`,
].map((resource) => `${worldRoute}/${resource}`);

export const transcriptPathPattern = new RegExp(`^${transcriptPath}/${worldSlugPattern}$`);
export const worldApiPathPattern = new RegExp(
	String.raw`^${worldPath}/${worldSlugPattern}(?:${escapePath(osmPath)}(/.*)?|${overpassPath}/?)$`,
);
const tilesPrefix = staticTilesResources.map(escapePath).join("|");
export const worldTilesPathPattern = new RegExp(
	String.raw`^${worldPath}/${worldSlugPattern}(?:/(${tilesPrefix}|${tilesResource.tile}/(\d+)/(\d+)/(\d+)\.(?:${tileExtensions.join("|")})|${tilesResource.assets}/(.+)|${tilesResource.fonts}/(.+)))?$`,
);
export function isOverpassPath(pathname: string): boolean {
	return pathname.includes(overpassPath);
}
