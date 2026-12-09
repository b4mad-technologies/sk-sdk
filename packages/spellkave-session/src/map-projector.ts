import type { createPublisherSqlReader } from "@spellkave/world-client";
import { createWorldPublisherSqlReader } from "./world-publisher";
import type { WorldOsmInput, ExportWorldResult } from "@spellkave/world-map";
import { admitMapAssets, normalizeMapAsset, type MapAssetReference, type AdmittedMapAsset } from "./map-assets";
import {
	MAP_READER_MANIFEST, PUBLISHER_MAP_TABLES, callerMapStamp, mapStamp,
	publisherMapRows, readCallerMapRows, type PublisherMapTable,
} from "./map-rows";
import type { WorldBinding, WorldTarget } from "./world-binding";
import type { WorldBindingRegistry, WorldCredential } from "./world-registry";

/**
 * Distinguishes publisher-authorized full map input from the authenticated caller’s filtered
 * subscription rows.
 */
export type MapScope = "publisher-full" | "caller-scoped";
/**
 * Public map document, backdrop and manifest fields returned by the host’s map projection
 * port.
 */
export type MapProjection = Pick<ExportWorldResult, "doc" | "backdrops" | "manifest">;
/** Must yield/offload expensive work, honor abort, and return only the public export fields.
 * Node hosts use projectMapInWorker from @spellkave/session/node. */
export type MapProjectionPort = (
	input: WorldOsmInput, stamp: { tick: number; timestamp: string }, signal: AbortSignal,
) => Promise<MapProjection>;
/**
 * Optional cache validators. An unchanged reply requires both generation and revision to match
 * the current cached export.
 */
export interface MapExportRequest { if_generation?: string; if_revision?: number }
/**
 * Scope, handshake identity and cache validators accompanying a map export. lease_expiry is an
 * absolute epoch-millisecond deadline.
 */
export interface MapExportHeader {
	scope: MapScope;
	authenticated_identity: string;
	generation: string;
	revision: number;
	lease_expiry: number;
	/** Policy only; does not reveal whether any archive is installed. */
	satellite_allowed: boolean;
}
/**
 * A complete map projection with admitted asset references, build time and `unchanged: false`.
 */
export interface BuiltMapExport extends MapExportHeader, MapProjection {
	unchanged: false;
	admitted_assets: AdmittedMapAsset[];
	built_at: string;
}
/**
 * Either a complete export or matching cache headers with `unchanged: true` and no projection
 * payload.
 */
export type MapExportReply = BuiltMapExport | (MapExportHeader & { unchanged: true });
/**
 * Reports that a valid map export could not be produced. Resolved projector failures include
 * the current scope while the world channel remains open.
 */
export class MapUnavailableError extends Error {
	scope?: MapScope;
	readonly code = "map_unavailable";
	constructor() { super("Map export unavailable; retry shortly"); this.name = "MapUnavailableError"; }
}
class MapChurnError extends MapUnavailableError {}
/**
 * Reports exhausted shared build capacity or too many waiters for an export; callers may retry
 * later.
 */
export class MapBusyError extends Error {
	scope?: MapScope;
	readonly code = "map_busy";
	constructor() { super("Map export capacity is busy; retry shortly"); this.name = "MapBusyError"; }
}
/**
 * Host-supplied yielding map projection, optional publisher SQL reader and clock used by
 * registry-owned map exports.
 */
export interface MapProjectorOptions {
	project: MapProjectionPort;
	/** Contract-test port, also used to verify handshake-token propagation. No recordings. */
	publisherSql?: typeof createPublisherSqlReader;
	now?: () => number;
}

// Shared across registry instances. No unbounded queue and no work on the mutation lane.
let activeBuilds = 0;
const MAX_BUILDS = 2;
const MAX_ROWS = 25_000;
const MAX_BYTES = 8 * 1024 * 1024;
/**
 * Maximum age in milliseconds of a cached publisher export, also bounded by credential expiry.
 * Caller-scoped caches invalidate on relevant subscription updates.
 */
export const PUBLISHER_MAP_TTL_MS = 30_000;
const BUILD_TIMEOUT_MS = 30_000;
function boundedJson<T>(value: T): T {
	const json = JSON.stringify(value, (_key, item) => {
		if (typeof item === "number" && !Number.isFinite(item)) throw new MapUnavailableError();
		return typeof item === "bigint" ? item.toString() : item;
	});
	if (new TextEncoder().encode(json).byteLength > MAX_BYTES) throw new MapUnavailableError();
	return JSON.parse(json) as T;
}
function freeze<T>(value: T): T {
	if (value && typeof value === "object" && !Object.isFrozen(value)) {
		Object.freeze(value);
		for (const item of Object.values(value)) freeze(item);
	}
	return value;
}

/** Internal channel-owned cache. Never retain a registry lease for a cached export.
 * SQL uses exactly this channel's authenticated token (PR #37), never an operator token.
 * Only the registry constructs this after the MAP reader union has hydrated. */
export function createMapProjector(
	world: WorldBinding, transport: WorldTarget & { token: string }, options: MapProjectorOptions,
) {
	const now = options.now ?? Date.now;
	// Opaque across registry/process restarts: old client validators cannot match a new cache.
	const generation = globalThis.crypto.randomUUID();
	let revision = 0;
	let cached: BuiltMapExport | undefined;
	let validUntil = 0;
	let connectionGeneration = world.generation;
	let pending: Promise<BuiltMapExport> | undefined;
	let waiters = 0;
	let building: AbortController | undefined;
	let closed = false;
	const relevant = new Set<string>(MAP_READER_MANIFEST.requiredTables.filter((name) => name !== "world_time"));
	function invalidate(): void {
		revision++;
		cached = undefined;
		building?.abort();
	}
	const unsubscribe = world.onUpdate((table) => {
		if (table === undefined || table === "__applied" || relevant.has(table) || table === "config") invalidate();
	});
	world.signal.addEventListener("abort", () => {
		closed = true;
		invalidate();
		unsubscribe();
	}, { once: true });
	function publisher(): boolean { return world.session.readsAsPublisher === true; }
	function check(): void {
		world.assertOpen();
		if (closed) throw new MapUnavailableError();
		if (connectionGeneration !== world.generation) {
			connectionGeneration = world.generation;
			invalidate();
		}
	}
	async function build(deadline: number): Promise<BuiltMapExport> {
		if (activeBuilds >= MAX_BUILDS) throw new MapBusyError();
		activeBuilds++;
		const controller = new AbortController();
		building = controller;
		const timeout = setTimeout(() => controller.abort(), Math.max(1, deadline - now()));
		const startedRevision = revision;
		const startedGeneration = world.generation;
		let full = false;
		const started = now();
		function current(): void {
			check();
			if (now() >= deadline) throw new MapUnavailableError();
			if (revision !== startedRevision || world.generation !== startedGeneration) throw new MapChurnError();
			if (controller.signal.aborted || publisher() !== full) throw new MapUnavailableError();
		}
		try {
			full = publisher();
			let input: WorldOsmInput;
			let stamp: { tick: number; timestamp: string };
			if (full) {
				const query = createWorldPublisherSqlReader(world, { ...transport, reader: options.publisherSql });
				const tables = {} as Record<PublisherMapTable, Record<string, unknown>[]>;
				let next = 0, count = 0;
				// Three bounded readers. Each statement is an independent, non-atomic snapshot.
				const reads = await Promise.allSettled(Array.from({ length: 3 }, async () => {
					try {
						while (next < PUBLISHER_MAP_TABLES.length) {
							current();
							const table = PUBLISHER_MAP_TABLES[next++]!;
							// ci-allow(raw-sql): publisher-only HTTP SQL; fixed private/public map allowlist.
							const result = await query(`SELECT * FROM ${table}`);
							current();
							count += result.length;
							if (count > MAX_ROWS) throw new MapUnavailableError();
							tables[table] = result;
						}
					} catch (error) { controller.abort(); throw error; }
				}));
				const failures = reads.filter((read) => read.status === "rejected");
				if (failures.some((read) => !(read.reason instanceof MapChurnError))) throw new MapUnavailableError();
				if (failures.length) throw new MapChurnError();
				input = publisherMapRows(tables);
				stamp = mapStamp(tables.world_time[0], started);
			} else {
				const snapshot = world.snapshot();
				input = readCallerMapRows(snapshot);
				stamp = callerMapStamp(snapshot, started);
			}
			const rowCount = Object.values(input).reduce<number>((count, value) => count + (Array.isArray(value) ? value.length : 0), 0);
			if (rowCount > MAX_ROWS) throw new MapUnavailableError();
			// Copy SDK/SQL values into a bounded JSON-safe worker input; bigint cells/ids stay decimal.
			const admitted = admitMapAssets(boundedJson(input), full);
			current();
			const projection = await options.project(admitted.input, stamp, controller.signal);
			current();
			const result: BuiltMapExport = freeze(boundedJson({
				doc: projection.doc, backdrops: projection.backdrops, manifest: projection.manifest,
				scope: full ? "publisher-full" : "caller-scoped",
				authenticated_identity: world.binding.identity,
				generation, revision: startedRevision, lease_expiry: world.expiresAt,
				satellite_allowed: full, admitted_assets: admitted.assets,
				unchanged: false, built_at: new Date(started).toISOString(),
			}));
			current();
			if (full && now() >= started + PUBLISHER_MAP_TTL_MS) throw new MapUnavailableError();
			cached = result;
			validUntil = Math.min(started + PUBLISHER_MAP_TTL_MS, world.expiresAt);
			return result;
		} catch (error) {
			controller.abort();
			cached = undefined;
			// Never expose SQL response/credential text or fall back from a failed full export.
			if (error instanceof MapBusyError || error instanceof MapChurnError) throw error;
			throw new MapUnavailableError();
		} finally {
			clearTimeout(timeout);
			if (building === controller) building = undefined;
			activeBuilds--;
		}
	}
	const projector = {
		async mapExport(request: MapExportRequest = {}): Promise<MapExportReply> {
			check();
			if (cached && (cached.satellite_allowed !== publisher() || (publisher() && now() >= validUntil))) invalidate();
			if (!cached) {
				if (waiters >= 32) throw new MapBusyError();
				if (!pending) {
					const initialRevision = revision;
					const deadline = now() + BUILD_TIMEOUT_MS;
					pending = build(deadline).catch((error) => {
						// One shared rebuild for all waiters, only for churn, within the original budget.
						if (error instanceof MapChurnError && revision !== initialRevision &&
							!world.signal.aborted && now() < deadline) return build(deadline);
						throw error;
					}).finally(() => { pending = undefined; });
				}
				waiters++;
				try { await world.run(() => pending!); } finally { waiters--; }
			}
			check();
			if (!cached) throw new MapUnavailableError();
			if (request.if_generation === cached.generation && request.if_revision === cached.revision) {
				const { scope, authenticated_identity, generation, revision, lease_expiry, satellite_allowed } = cached;
				return { scope, authenticated_identity, generation, revision, lease_expiry, satellite_allowed, unchanged: true };
			}
			return cached;
		},
	};
	return {
		async mapExport(request?: MapExportRequest): Promise<MapExportReply> {
			try { return await projector.mapExport(request); }
			catch (error) {
				// Report scope on resolved failures, only while the authenticated channel is valid.
				world.assertOpen();
				if (error instanceof MapUnavailableError || error instanceof MapBusyError)
					error.scope = publisher() ? "publisher-full" : "caller-scoped";
				throw error;
			}
		},
	};
}

/** Hosts resolve an explicit credential before entry; no actor selection or tool queue. */
export function createActorlessMapPorts(registry: WorldBindingRegistry) {
	async function mapExport(target: WorldTarget, credential: WorldCredential, request?: MapExportRequest) {
		const lease = await registry.acquire(target, credential, [MAP_READER_MANIFEST]);
		try { return await lease.mapExport(request); }
		finally { lease.release(); }
	}
	return {
		mapExport,
		async assetAdmission(target: WorldTarget, credential: WorldCredential, asset: MapAssetReference) {
			const result = await mapExport(target, credential);
			if (result.unchanged) throw new MapUnavailableError();
			const normalized = normalizeMapAsset(asset.module, asset.path);
			const admitted = normalized !== undefined && result.admitted_assets.some((ref) =>
				ref.module === normalized.module && ref.path === normalized.path);
			return {
				scope: result.scope, authenticated_identity: result.authenticated_identity,
				generation: result.generation, revision: result.revision, lease_expiry: result.lease_expiry,
				satellite_allowed: result.satellite_allowed, admitted,
			};
		},
	};
}
