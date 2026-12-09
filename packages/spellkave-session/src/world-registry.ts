import type { ReaderManifest, SpellkaveSession } from "@spellkave/world-client";
import { createMapProjector, MapUnavailableError, type MapExportRequest, type MapExportReply, type MapProjectorOptions } from "./map-projector";
import { MAP_READER_MANIFEST } from "./map-rows";
import type { SnapshotDb } from "@spellkave/world-client/snapshot";
import { canonicalizeBinding, webCryptoSha256Hex } from "./binding";
import { SessionClosedError } from "./session-errors";
import {
	credentialDeadline,
	openWorldBinding,
	requireSessionCredential,
	type AuthenticatedWorldKey,
	type WorldBinding,
	type WorldTarget,
} from "./world-binding";

/**
 * Reports that the registry cannot open another credential channel because no idle, hydrated
 * channel can be evicted.
 */
export class WorldRegistryCapacityError extends Error {
	readonly code = "world_capacity";
	constructor() {
		super("All authenticated world bindings are busy");
		this.name = "WorldRegistryCapacityError";
	}
}

/**
 * Reports that the authenticated identity/world has reached its limit of running and queued
 * mutations.
 */
export class WorldMutationCapacityError extends Error {
	readonly code = "world_busy";
	constructor() {
		super("Authenticated world mutation queue is full");
		this.name = "WorldMutationCapacityError";
	}
}

/**
 * Host-resolved bearer and optional absolute lease deadline. The same bearer and deadline
 * identify a reusable credential channel.
 */
export interface WorldCredential {
	/** Explicit bearer resolved by the host; no environment or anonymous fallback. */
	token: string;
	/** Required without exp. Capture one stable absolute deadline per credential lease and reuse it
	 * across acquires; recomputing now()+duration intentionally opens a different channel.
	 * An explicit earlier deadline shortens a JWT lease. */
	leaseExpiresAt?: number;
}

/**
 * A releasable handle to an authenticated credential channel. Reads and mutations reject after
 * release; dispatched writes may still have applied when acknowledgement fails.
 */
export interface WorldLease {
	/** Canonical target and actual identity returned by the world handshake. */
	readonly binding: AuthenticatedWorldKey;
	/** Monotonic channel generation within this registry, including reopen after eviction. */
	readonly generation: number;
	readonly expiresAt: number;
	revision(): number;
	/** Actorless map read, outside the mutation lane. Registry must have a yielding projection port. */
	mapExport(request?: MapExportRequest): Promise<MapExportReply>;
	/** Synchronous projection of live caller-scoped rows; rejects after release, expiry or disconnect. */
	read<T>(project: (snapshot: SnapshotDb) => T): T;
	/** Serializes writes for the authenticated identity/world, using this exact credential.
	 * A rejection after dispatch does not mean the write was not applied. Re-read authoritative
	 * state before deciding the outcome; never retry a write blindly after a lost acknowledgement. */
	mutate<T>(operation: (session: SpellkaveSession) => Promise<T>): Promise<T>;
	/** Idempotent. Invalidates this lease; other leases and in-flight writes stay pinned. */
	release(): void;
}

interface Root {
	entries: Set<Entry>;
	mutations: Promise<unknown>;
	pendingMutations: number;
}
interface Entry {
	key: string;
	generation: number;
	pending?: Promise<WorldBinding>;
	cancel(error?: Error): void;
	world?: WorldBinding;
	root?: Root;
	refs: number;
	touched: number;
	timer?: ReturnType<typeof setTimeout>;
	readers: Set<ReaderManifest["requiredTables"][number]>;
	hydrating: Promise<void>;
	removed: boolean;
	openingSettled: boolean;
	mapProjector?: ReturnType<typeof createMapProjector>;
}

/**
 * Limits, clock and opening/projection ports for the in-process authenticated world registry.
 */
export interface WorldRegistryOptions {
	/** Maximum credential channels, including opening/abandoned transports. Default 64. */
	maxBindings?: number;
	/** Running plus queued mutations per authenticated identity/world. Default 32. */
	maxPendingMutations?: number;
	/** Evict after the last lease/write releases the channel. Default 5 minutes. */
	idleMs?: number;
	/** Caller startup deadline. Late transports close and retain capacity until settled. Default 15 seconds. */
	openTimeoutMs?: number;
	/** Injected registry clock; the world factory still owns credential expiry enforcement. */
	now?: () => number;
	/** Injected world handshake; production always uses the session-owned factory. */
	open?: typeof openWorldBinding;
	/** Opt in to actorless map reads; Node hosts supply projectMapInWorker. */
	map?: MapProjectorOptions;
}

/** In-process registry. Authentication comes from the handshake, never from a JWT subject.
 * Different bearers of one identity keep separate channels so consent seat pins cannot be
 * widened. Credential fingerprints only deduplicate pending/existing exact-credential opens;
 * authenticated identity/world roots own mutation ordering. No actor context or daemon IPC.
 */
export function createWorldBindingRegistry(options: WorldRegistryOptions = {}) {
	const maxBindings = options.maxBindings ?? 64;
	const maxPendingMutations = options.maxPendingMutations ?? 32;
	const idleMs = options.idleMs ?? 5 * 60_000;
	const openTimeoutMs = options.openTimeoutMs ?? 15_000;
	if (
		!Number.isInteger(maxBindings) || maxBindings < 1 ||
		!Number.isInteger(maxPendingMutations) || maxPendingMutations < 1 ||
		idleMs < 0 || !Number.isFinite(idleMs) ||
		!Number.isFinite(openTimeoutMs) || openTimeoutMs <= 0
	) {
		throw new Error("Invalid world registry limits");
	}
	const now = options.now ?? Date.now;
	const entries = new Map<string, Entry>();
	// Timed-out opens still occupy capacity until their late transport settles.
	const channels = new Set<Entry>();
	const roots = new Map<string, Root>();
	let nextGeneration = 0;
	let closed = false;

	function evict(entry: Entry, error?: Error): void {
		if (entry.removed) return;
		entry.removed = true;
		entry.cancel(error);
		if (entry.openingSettled) channels.delete(entry);
		entries.delete(entry.key);
		clearTimeout(entry.timer);
		if (entry.world) {
			channels.delete(entry);
			entry.root?.entries.delete(entry);
			if (entry.root?.entries.size === 0) roots.delete(entry.world.key);
			entry.world.close();
		}
	}
	function idle(entry: Entry): void {
		if (entry.removed || entry.refs !== 0) return;
		entry.timer = setTimeout(() => evict(entry), idleMs);
		entry.timer.unref?.();
	}
	function makeRoom(): void {
		if (channels.size < maxBindings) return;
		const oldest = [...entries.values()].filter((entry) => entry.refs === 0 && entry.world)
			.sort((a, b) => a.touched - b.touched)[0];
		if (!oldest) throw new WorldRegistryCapacityError();
		evict(oldest);
	}

	async function acquire(
		target: WorldTarget,
		credential: WorldCredential,
		readers: readonly ReaderManifest[] = [],
	): Promise<WorldLease> {
		if (closed) throw new SessionClosedError("World registry is closed");
		const token = requireSessionCredential(credential.token);
		const leaseExpiresAt = credential.leaseExpiresAt;
		const requestedTarget = { url: target.url, db: target.db };
		const requestedTables = [...new Set(readers.flatMap((reader) => [...reader.requiredTables]))].sort();
		const deadline = credentialDeadline(token, leaseExpiresAt, now());
		const canonical = canonicalizeBinding({ ...requestedTarget, identity: "", actorId: "" });
		const fingerprint = await webCryptoSha256Hex(token);
		// An explicit shorter lease cannot acquire a longer-lived existing channel.
		const key = JSON.stringify([canonical.url, canonical.db, fingerprint, deadline]);
		if (closed) throw new SessionClosedError("World registry is closed");
		let entry = entries.get(key);
		if (!entry) {
			makeRoom();
			let cancel!: (error?: Error) => void;
			const cancelled = new Promise<never>((_, reject) => {
				cancel = (error) => reject(error ?? new SessionClosedError("World registry entry closed"));
			});
			const created: Entry = {
				key,
				generation: ++nextGeneration,
				refs: 0,
				touched: now(),
				removed: false,
				openingSettled: false,
				readers: new Set(requestedTables),
				hydrating: Promise.resolve(),
				cancel,
			};
			entries.set(key, created);
			channels.add(created);
			const opening = Promise.resolve().then(() => (options.open ?? openWorldBinding)(requestedTarget, {
				token,
				leaseExpiresAt,
				readerManifests: [{ requiredTables: requestedTables }],
				readyTimeoutMs: openTimeoutMs,
				onError: (error) => evict(created, error),
			})).finally(() => {
				created.openingSettled = true;
				if (created.removed) channels.delete(created);
			});
			let timeout: ReturnType<typeof setTimeout>;
			created.pending = Promise.race([
				opening, cancelled,
				new Promise<never>((_, reject) => {
					timeout = setTimeout(() => reject(new Error("Authenticated world open timed out")), openTimeoutMs);
				}),
			]).then((world) => {
				if (created.removed || closed) {
					world.close();
					throw new SessionClosedError();
				}
				created.world = world;
				world.assertOpen();
				const root = roots.get(world.key) ?? {
					entries: new Set<Entry>(),
					mutations: Promise.resolve(),
					pendingMutations: 0,
				};
				roots.set(world.key, root);
				root.entries.add(created);
				created.root = root;
				world.signal.addEventListener("abort", () => evict(created), { once: true });
				return world;
			}).catch((error) => {
				evict(created);
				throw error;
			}).finally(() => clearTimeout(timeout));
			void opening.then((world) => {
				if (created.removed) world.close();
			}, () => {});
			entry = created;
		}
		const owned = entry;
		owned.refs++;
		clearTimeout(owned.timer);
		try {
			const world = await owned.pending!;
			const wanted = requestedTables;
			owned.hydrating = owned.hydrating.then(async () => {
				if (wanted.every((table) => owned.readers.has(table))) return;
				const union = [...new Set([...owned.readers, ...wanted])].sort();
				await world.replaceReaderManifests([{ requiredTables: union }]);
				owned.readers = new Set(union);
			});
			await owned.hydrating;
			world.assertOpen();
			if (owned.removed) throw new SessionClosedError();
			let released = false;
			function check(): void {
				if (released || owned.removed) throw new SessionClosedError("World lease is closed");
				world.assertOpen();
				owned.touched = now();
			}
			return {
				binding: world.binding,
				generation: owned.generation,
				expiresAt: world.expiresAt,
				revision() {
					check();
					return world.revision();
				},
				async mapExport(request) {
					check();
					if (!options.map || !MAP_READER_MANIFEST.requiredTables.every((table) => owned.readers.has(table)))
						throw new MapUnavailableError();
					owned.mapProjector ??= createMapProjector(world,
						{ ...requestedTarget, token }, options.map);
					owned.refs++;
					clearTimeout(owned.timer);
					try {
						const result = await owned.mapProjector.mapExport(request);
						check();
						return result;
					} finally { owned.refs--; idle(owned); }
				},
				read(project) {
					check();
					const result = project(world.snapshot());
					check();
					return result;
				},
				async mutate<T>(operation: (session: SpellkaveSession) => Promise<T>): Promise<T> {
					check();
					if (owned.root!.pendingMutations >= maxPendingMutations) throw new WorldMutationCapacityError();
					owned.root!.pendingMutations++;
					owned.refs++;
					clearTimeout(owned.timer);
					const pending = owned.root!.mutations.then(() => {
						check();
						return world.run(() => operation(world.session));
					});
					owned.root!.mutations = pending.catch(() => {});
					const settled = () => {
						owned.root!.pendingMutations--;
						owned.refs--;
						idle(owned);
					};
					// Expiry rejects the caller even while queued. Keep its capacity slot
					// until the queued node settles, so aborted callers cannot grow the lane.
					void pending.then(settled, settled);
					const result = await world.run(() => pending);
					check();
					return result;
				},
				release() {
					if (released) return;
					released = true;
					owned.refs--;
					owned.touched = now();
					idle(owned);
				},
			};
		} catch (error) {
			owned.refs--;
			evict(owned);
			throw error;
		}
	}
	return {
		acquire,
		close() {
			closed = true;
			for (const entry of entries.values()) evict(entry);
		},
	};
}

/**
 * Registry that acquires credential-scoped leases and closes all owned channels. Mutation
 * ordering is shared by channels with the same authenticated identity and world.
 */
export type WorldBindingRegistry = ReturnType<typeof createWorldBindingRegistry>;
