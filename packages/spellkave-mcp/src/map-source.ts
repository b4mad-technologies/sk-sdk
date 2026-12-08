import { createHash } from "node:crypto";
import { setImmediate } from "node:timers/promises";
import { MapBusyError, MapUnavailableError, type createActorlessMapPorts, type BuiltMapExport, type WorldCredential } from "@spellkave/session";
import { buildWorldTilesCacheFromExport } from "@spellkave/world-map/tiles";
import { createStaticWorldOsmCache, TilesModelStore } from "./osm-model";
import { serveOsmApi, osmCorsHeaders, parseWorldApiPath } from "./osm-api";
import { serveOverpass } from "./overpass";
import { handleWorldTilesRequest, parseWorldTilesPath, type WorldTilesHandlerOptions,
	defaultFontsRoot, defaultMapsDemoPath, defaultWorldAssetsRoot } from "./tiles";

export interface GatewayMapOptions {
	ports: ReturnType<typeof createActorlessMapPorts>;
	worldUrl: string;
	worlds: readonly { slug: string; db: string }[];
	worldAssetsRoot?: string;
	fontsRoot?: string;
	mapsDemoPath?: string;
}
export function scopedMapResponse(request: Request, response: Response, scope?: string): Response {
	const headers = new Headers(response.headers);
	headers.set("cache-control", "private, no-store");
	headers.set("vary", "Authorization, Origin");
	headers.set("access-control-expose-headers", "X-Spellkave-Map-Scope, ETag, Retry-After, Accept-Ranges, Content-Length, Content-Range");
	if (scope) headers.set("X-Spellkave-Map-Scope", scope);
	return new Response(request.method === "HEAD" ? null : response.body, { status: response.status, headers });
}
/** Caller identity is established by the session handshake, never by the OAuth subject or slug.
 * Indexes are finite derived caches; every request validates the live session export first. */
export function createGatewayMapSource(options: GatewayMapOptions, publicBaseUrl: string) {
	const indexes = new Map<string, ReturnType<typeof buildWorldTilesCacheFromExport>>();
	const worlds = new Map(options.worlds.map((world) => [world.slug, world]));
	// Discover infrastructure roots once at setup, never before a request's asset admission.
	const assetsRoot = options.worldAssetsRoot ?? defaultWorldAssetsRoot();
	return async (request: Request, credential: WorldCredential): Promise<Response> => {
		const pathname = new URL(request.url).pathname;
		const api = parseWorldApiPath(pathname), tiles = parseWorldTilesPath(pathname);
		const slug = api?.slug ?? tiles?.slug ?? "";
		const world = worlds.get(slug);
		const error = (status: number, message: string, scope?: string) => scopedMapResponse(request,
			new Response(message, { status, headers: { ...osmCorsHeaders(request), ...(status === 503 ? { "retry-after": "1" } : {}) } }), scope);
		if (!world) return error(404, "Not found.");
		let result: BuiltMapExport | undefined;
		try {
			const target = { url: options.worldUrl, db: world.db };
			const exported = await options.ports.mapExport(target, credential);
			if (exported.unchanged) return error(503, "Map export unavailable.");
			result = exported;
			const key = JSON.stringify([target.url, target.db, result.authenticated_identity, result.scope, result.generation, result.revision]);
			const etag = `"${createHash("sha256").update(key).digest("hex")}"`;
			let response: Response;
			if (api) {
				const cache = createStaticWorldOsmCache({ [slug]: { ...result, tick: result.manifest.tick, builtAt: result.built_at } });
				response = api.kind === "interpreter"
					? await serveOverpass(request, { cache, slug, catalogHasSlug: true })
					: await serveOsmApi(request, { cache, slug, rest: api.rest, catalogHasSlug: true });
			} else if (tiles) {
				const access: WorldTilesHandlerOptions["access"] = {
					satelliteAllowed: result.satellite_allowed, validator: etag,
					async assetAdmission(asset) {
						const admitted = await options.ports.assetAdmission(target, credential, asset);
						if (admitted.generation !== exported.generation || admitted.revision !== exported.revision ||
							admitted.scope !== exported.scope || admitted.authenticated_identity !== exported.authenticated_identity) {
							const changed = new MapUnavailableError(); changed.scope = admitted.scope; throw changed;
						}
						return admitted.admitted;
					},
				};
				response = await handleWorldTilesRequest(request, tiles, {
					store: new TilesModelStore(), access,
					async loadCache() {
						let index = indexes.get(key);
						if (!index) {
							await setImmediate();
							index = indexes.get(key);
							if (!index) {
								index = buildWorldTilesCacheFromExport(slug, exported);
								index.etag = etag;
								if (indexes.size >= 64) indexes.delete(indexes.keys().next().value!);
								indexes.set(key, index);
							}
						}
						return index;
					},
					knownSlugs: new Set(worlds.keys()), publicBaseUrl,
					worldAssetsRoot: assetsRoot,
					fontsRoot: options.fontsRoot ?? defaultFontsRoot(), mapsDemoPath: options.mapsDemoPath ?? defaultMapsDemoPath(),
				});
			} else return error(404, "Not found.", result.scope);
			// Retractions/expiry while reading a file or building an index cannot escape as a late response.
			const current = await options.ports.mapExport(target, credential, {
				if_generation: result.generation, if_revision: result.revision,
			});
			if (!current.unchanged || current.authenticated_identity !== result.authenticated_identity || current.scope !== result.scope)
				return error(503, "Map changed; retry shortly.", current.scope);
			return scopedMapResponse(request, response, result.scope);
		} catch (cause) {
			return error(503, cause instanceof MapBusyError ? "Map capacity busy; retry shortly." : "Map export unavailable; retry shortly.", cause instanceof MapBusyError || cause instanceof MapUnavailableError ? cause.scope : undefined);
		}
	};
}
