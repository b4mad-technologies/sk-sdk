import type { ReaderManifest, SpellkaveSession } from "@spellkave/sdk";
import type { SnapshotDb } from "@spellkave/sdk/replay";
import { canonicalizeBinding } from "./binding";
import { SessionClosedError } from "./session-errors";
import {
	credentialDeadline,
	openWorldBinding,
	requireSessionCredential,
	type AuthenticatedWorldKey,
	type WorldBinding,
	type WorldTarget,
} from "./world-binding";

export class WorldRegistryCapacityError extends Error {
	readonly code = "world_capacity";
	constructor() { super("All authenticated world bindings are busy"); }
}

export class WorldMutationCapacityError extends Error {
	readonly code = "world_busy";
	constructor() { super("Authenticated world mutation queue is full"); }
}

export interface WorldCredential {
	token: string;
	leaseExpiresAt?: number;
}

export interface WorldLease {
	readonly binding: AuthenticatedWorldKey;
	readonly generation: number;
	readonly expiresAt: number;
	revision(): number;
	read<T>(project: (snapshot: SnapshotDb) => T): T;
	/** Serializes writes for the authenticated identity/world, using this exact credential. */
	mutate<T>(operation: (session: SpellkaveSession) => Promise<T>): Promise<T>;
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
	cancel(): void;
	world?: WorldBinding;
	root?: Root;
	refs: number;
	touched: number;
	timer?: ReturnType<typeof setTimeout>;
	readers: Set<ReaderManifest["requiredTables"][number]>;
	hydrating: Promise<void>;
	removed: boolean;
	openingSettled: boolean;
}

export interface WorldRegistryOptions {
	maxBindings?: number;
	maxPendingMutations?: number;
	idleMs?: number;
	openTimeoutMs?: number;
	now?: () => number;
	/** Injected world handshake; production always uses the session-owned factory. */
	open?: typeof openWorldBinding;
}

/** In-process registry. Authentication comes from the handshake, never from a JWT subject.
 * Different bearers of one identity keep separate channels so consent seat pins cannot be
 * widened. Credential fingerprints only deduplicate pending/existing exact-credential opens;
 * authenticated identity/world roots own mutation ordering. No actor context or daemon IPC.
 */
export function createWorldBindingRegistry(options: WorldRegistryOptions = {}) {
	const maxBindings = options.maxBindings ?? 64;
	const maxPendingMutations = options.maxPendingMutations ?? 32;
	const idleMs = options.idleMs ?? 60_000;
	const openTimeoutMs = options.openTimeoutMs ?? 15_000;
	if (!Number.isInteger(maxBindings) || maxBindings < 1 ||
		!Number.isInteger(maxPendingMutations) || maxPendingMutations < 1 || idleMs < 0 || !Number.isFinite(idleMs) ||
		!Number.isFinite(openTimeoutMs) || openTimeoutMs <= 0) throw new Error("Invalid world registry limits");
	const now = options.now ?? Date.now;
	const entries = new Map<string, Entry>();
	// Timed-out opens still occupy capacity until their late transport settles.
	const channels = new Set<Entry>();
	const roots = new Map<string, Root>();
	let nextGeneration = 0;
	let closed = false;

	function evict(entry: Entry): void {
		if (entry.removed) return;
		entry.removed = true;
		entry.cancel();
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
		const deadline = credentialDeadline(token, credential.leaseExpiresAt, now());
		const canonical = canonicalizeBinding({ ...target, identity: "", actorId: "" });
		const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
		const fingerprint = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
		// An explicit shorter lease cannot acquire a longer-lived existing channel.
		const key = JSON.stringify([canonical.url, canonical.db, fingerprint, deadline]);
		if (closed) throw new SessionClosedError("World registry is closed");
		let entry = entries.get(key);
		if (!entry) {
			makeRoom();
			let cancel!: () => void;
			const cancelled = new Promise<never>((_, reject) => {
				cancel = () => reject(new SessionClosedError("World registry entry closed"));
			});
			const created: Entry = {
				key, generation: ++nextGeneration, refs: 0, touched: now(), removed: false, openingSettled: false,
				readers: new Set(readers.flatMap((reader) => [...reader.requiredTables])),
				hydrating: Promise.resolve(),
				cancel,
			};
			entries.set(key, created);
			channels.add(created);
			const opening = Promise.resolve().then(() => (options.open ?? openWorldBinding)(target, {
				token, leaseExpiresAt: credential.leaseExpiresAt, readerManifests: readers,
				readyTimeoutMs: openTimeoutMs,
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
				const root = roots.get(world.key) ?? { entries: new Set<Entry>(), mutations: Promise.resolve(), pendingMutations: 0 };
				roots.set(world.key, root);
				root.entries.add(created);
				created.root = root;
				world.signal.addEventListener("abort", () => evict(created), { once: true });
				return world;
			}).catch((error) => { evict(created); throw error; }).finally(() => clearTimeout(timeout));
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
			const wanted = readers.flatMap((reader) => [...reader.requiredTables]);
			owned.hydrating = owned.hydrating.then(async () => {
				if (wanted.every((table) => owned.readers.has(table))) return;
				const union = new Set([...owned.readers, ...wanted]);
				await world.replaceReaderManifests([{ requiredTables: [...union] }]);
				owned.readers = union;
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
				binding: world.binding, generation: owned.generation, expiresAt: world.expiresAt,
				revision() { check(); return world.revision(); },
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
					try {
						const result = await pending;
						check();
						return result;
					} finally {
						owned.root!.pendingMutations--;
						owned.refs--;
						idle(owned);
					}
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

export type WorldBindingRegistry = ReturnType<typeof createWorldBindingRegistry>;
