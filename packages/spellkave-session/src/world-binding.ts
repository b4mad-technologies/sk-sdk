import { emitShapeMismatchTelemetry } from "./shape-telemetry";
import { connect, snapshotDb, type ReaderManifest, type SpellkaveSession } from "@spellkave/world-client";
import type { SnapshotDb } from "@spellkave/world-client/snapshot";
import { canonicalizeBinding } from "./binding";
import { awaitWithTimeout, SessionClosedError } from "./session-errors";

/**
 * Explains why work on an expired world binding was refused and asks the caller to inspect
 * state before retrying.
 */
export const WORLD_CREDENTIAL_EXPIRED_MESSAGE = "Credential lease expired; reconnect and inspect the world before retrying.";

/**
 * Rejects a missing or invalid explicit credential, an invalid lease, or a missing or
 * unexpected handshake identity. The error code is `authentication_required`.
 */
export class SessionAuthenticationError extends Error {
	readonly code = "authentication_required";
	constructor(message = "An explicit authenticated world credential is required; supply a credential or run spacetime login") {
		super(message);
		this.name = "SessionAuthenticationError";
	}
}

/** No environment/SDK fallback: hosts resolve credentials before crossing the session boundary. */
export function requireSessionCredential(token: string | undefined): string {
	if (typeof token !== "string" || token.trim() === "" || /[\r\n\0]/.test(token)) throw new SessionAuthenticationError();
	return token;
}

/** Expiry is a bound, not authentication. The world still verifies the bearer at handshake. */
export function credentialExpiry(token: string): number | undefined {
	requireSessionCredential(token);
	let expiry: number | undefined;
	const parts = token.split(".");
	if (parts.length === 3) {
		try {
			const base64 = parts[1]!.replace(/-/g, "+").replace(/_/g, "/");
			const claims = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))));
			if (claims.exp !== undefined) {
				if (typeof claims.exp !== "number" || !Number.isFinite(claims.exp)) throw new Error();
				expiry = claims.exp * 1000;
			}
		} catch {
			throw new SessionAuthenticationError("Credential expiry is invalid");
		}
	}
	return expiry;
}

/**
 * Returns the earlier of the bearer’s decoded exp and the host lease, in epoch milliseconds.
 * Requires a finite future deadline and rejects any explicitly invalid host lease. Decoding
 * exp does not authenticate the bearer.
 */
export function credentialDeadline(token: string, leaseExpiresAt?: number, now = Date.now()): number {
	const expiry = credentialExpiry(token);
	if (leaseExpiresAt !== undefined && (!Number.isFinite(leaseExpiresAt) || leaseExpiresAt <= now))
		throw new SessionAuthenticationError("Credential lease is expired or invalid");
	const deadline = Math.min(expiry ?? Infinity, leaseExpiresAt ?? Infinity);
	if (!Number.isFinite(deadline) || deadline <= now) {
		throw new SessionAuthenticationError("Credential needs a future exp or an explicit host lease deadline");
	}
	return deadline;
}

/**
 * World transport address and database name, before authentication or actor selection.
 */
export interface WorldTarget {
	readonly url: string;
	readonly db: string;
}
/**
 * Canonical world address and database paired with the identity returned by the authenticated
 * handshake.
 */
export interface AuthenticatedWorldKey extends WorldTarget {
	readonly identity: string;
}
/**
 * Explicit credential, subscription requirements and connection hooks for opening one
 * authenticated world. A host lease is required when the bearer has no exp.
 */
export interface WorldBindingDeps {
	token?: string;
	/** Epoch milliseconds. May shorten a JWT exp; mandatory for a bearer without exp. */
	leaseExpiresAt?: number;
	expectedIdentity?: string;
	readerManifests?: readonly ReaderManifest[];
	/** SDK provenance bookkeeping for the one actor context; never authentication or authority. */
	connectedActorId?: string;
	onDiagnostic?: (line: object) => void;
	onError?: (error: Error) => void;
	/** Transport loss or credential expiry; never called for owner-initiated close. */
	onDisconnect?: (error: Error | undefined) => void;
	onUpdate?: (table?: string) => void;
	onReady?: (elapsedMs: number) => void;
	readyTimeoutMs?: number;
	connectFn?: typeof connect;
}

/** One explicit credential owns this connection. Registry/refresh/transport belong to later stages. */
export interface WorldBinding {
	readonly binding: AuthenticatedWorldKey;
	readonly key: string;
	readonly expiresAt: number;
	readonly generation: number;
	readonly session: SpellkaveSession;
	readonly signal: AbortSignal;
	assertOpen(): void;
	snapshot(): SnapshotDb;
	onUpdate(listener: (table?: string) => void): () => void;
	revision(): number;
	run<T>(work: () => Promise<T>): Promise<T>;
	replaceReaderManifests(manifests: readonly ReaderManifest[]): Promise<void>;
	/** First actor attachment can rebuild an actorless connection for SDK filtered provenance. */
	prepareActor(actorId: string, manifests: readonly ReaderManifest[]): Promise<void>;
	close(): void;
}

/** Open and hydrate an authenticated world without requiring a seat or building an ActorClient.
 * The key uses canonical URL/database and the SDK handshake identity. The caller must pass
 * an explicit bearer: JWT exp bounds the connection, and non-expiring credentials require
 * an explicit leaseExpiresAt. When both exist, the earlier deadline wins. Parsing exp does
 * not authenticate the token; the world handshake does. No environment token is read here.
 * A closed/expired/disconnected binding refuses snapshots and run(), and rejects pending work.
 * Actor attachment can rebuild this same owner for actor-filtered SDK provenance; it cannot
 * change the authenticated identity or share differently pinned actors. Registries, automatic
 * refresh and additional daemon operations are deliberately separate from this core factory.
 */
export async function openWorldBinding(target: WorldTarget, deps: WorldBindingDeps): Promise<WorldBinding> {
	const token = requireSessionCredential(deps.token);
	const expiresAt = credentialDeadline(token, deps.leaseExpiresAt);
	const canonical = canonicalizeBinding({ ...target, identity: "", actorId: "" });
	if (!canonical.url || !canonical.db) throw new Error("World URL and database are required");
	const lifetime = new AbortController();
	const listeners = new Set<(table?: string) => void>();
	let session: SpellkaveSession | undefined;
	let identity: string | undefined;
	let actor = deps.connectedActorId ?? "";
	let generation = 0;
	let revision = 0;
	let preparing: Promise<void> | undefined;
	let timer: ReturnType<typeof setTimeout>;
	function close(error?: Error, notify = false): void {
		if (lifetime.signal.aborted) return;
		lifetime.abort(error instanceof SessionClosedError ? error : new SessionClosedError());
		clearTimeout(timer);
		listeners.clear();
		session?.disconnect();
		if (notify) deps.onDisconnect?.(error);
	}
	function assertOpen(): void {
		if (Date.now() >= expiresAt) close(new SessionClosedError(WORLD_CREDENTIAL_EXPIRED_MESSAGE), true);
		if (lifetime.signal.aborted) throw lifetime.signal.reason;
	}
	async function run<T>(work: () => Promise<T>): Promise<T> {
		assertOpen();
		const startedGeneration = generation;
		let onAbort: () => void = () => {};
		try {
			const result = await Promise.race([
				new Promise<never>((_, reject) => {
					onAbort = () => reject(lifetime.signal.reason);
					lifetime.signal.addEventListener("abort", onAbort, { once: true });
				}),
				work(),
			]);
			assertOpen();
			if (startedGeneration !== generation) throw new SessionClosedError("World generation changed");
			return result;
		} finally {
			lifetime.signal.removeEventListener("abort", onAbort);
		}
	}
	function armExpiry(): void {
		timer = setTimeout(() => {
			if (Date.now() >= expiresAt) close(new SessionClosedError(WORLD_CREDENTIAL_EXPIRED_MESSAGE), true);
			else armExpiry(); // Node timers cannot represent more than 2^31-1 ms.
		}, Math.min(expiresAt - Date.now(), 2_147_483_647));
		timer.unref?.();
	}
	armExpiry();
	async function open(connectedActorId: string, readerManifests?: readonly ReaderManifest[]): Promise<void> {
		const attempt = ++generation;
		const previous = session;
		session = undefined;
		previous?.disconnect(); // Its callbacks belong to the previous generation.
		const started = Date.now();
		// Canonicalize the key, while preserving the transport's TLS host spelling.
		const opening = (deps.connectFn ?? connect)({
			url: target.url.trim(), db: canonical.db, token, connectedActorId,
			...(readerManifests === undefined ? {} : { readerManifests }),
			...(deps.onDiagnostic === undefined ? {} : { onDiagnostic: deps.onDiagnostic }),
			onShapeMismatch: emitShapeMismatchTelemetry,
		}, {
			onError: (error) => {
				if (attempt === generation) { try { deps.onError?.(error); } finally { close(error, true); } }
			},
			onDisconnect: (error) => {
				if (attempt !== generation || lifetime.signal.aborted) return;
				close(error, true);
			},
			onUpdate: (table) => {
				if (attempt !== generation || lifetime.signal.aborted) return;
				revision++;
				deps.onUpdate?.(table);
				for (const listener of listeners) listener(table);
			},
		});
		// A connection returning after expiry/close must never escape or remain connected.
		void opening.then((late) => { if (lifetime.signal.aborted) late.disconnect(); }, () => {});
		session = await run(() => opening);
		await awaitWithTimeout(run(() => session!.ready), deps.readyTimeoutMs,
			`openSession: session.ready timed out after ${deps.readyTimeoutMs}ms`, "ready");
		assertOpen();
		const authenticated = session.authenticatedIdentity?.toHexString();
		if (!authenticated || (identity !== undefined && identity !== authenticated) ||
			(deps.expectedIdentity !== undefined && deps.expectedIdentity !== authenticated))
			throw new SessionAuthenticationError("World authenticated identity is missing or changed");
		identity = authenticated;
		deps.onReady?.(Date.now() - started);
	}
	try {
		await open(actor, deps.readerManifests);
	} catch (error) {
		close();
		throw error;
	}
	const binding = Object.freeze({ url: canonical.url, db: canonical.db, identity: identity! });
	return {
		binding, key: JSON.stringify([binding.url, binding.db, binding.identity]), expiresAt,
		get generation() { return generation; },
		get session() {
			assertOpen();
			if (!session) throw new SessionClosedError("World is rebuilding");
			return session;
		},
		signal: lifetime.signal, assertOpen, run, close,
		snapshot() {
			assertOpen();
			if (!session) throw new SessionClosedError("World is rebuilding");
			return snapshotDb(session);
		},
		onUpdate(listener) {
			assertOpen();
			listeners.add(listener);
			return () => { listeners.delete(listener); };
		},
		revision: () => revision,
		replaceReaderManifests: (manifests) => run(() => session!.replaceReaderManifests(manifests)),
		async prepareActor(actorId, manifests) {
			assertOpen();
			if (!actorId.trim()) throw new Error("A controlled actor is required");
			if (actor && actor !== actorId) throw new Error("World binding already belongs to another actor context");
			if (actor === actorId) {
				if (preparing) await preparing;
				return;
			}
			actor = actorId;
			preparing = open(actorId, [...(deps.readerManifests ?? []), ...manifests]);
			try {
				await preparing;
			} catch (error) {
				close();
				throw error;
			} finally {
				preparing = undefined;
			}
		},
	};
}
