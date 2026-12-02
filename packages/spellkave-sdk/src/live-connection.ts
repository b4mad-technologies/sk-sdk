import { DbConnection } from "@spellkave/bindings";
import { subscribeManifestApplyWait, type ManifestApplyHandle } from "./manifest-apply";
import type { SnapshotDb } from "./replay";

// These types support live integration fixtures that receive SDK connections.
export type { DbConnection } from "@spellkave/bindings";

type LiveTables = DbConnection["db"];
type LiveTableName = keyof LiveTables;
type LiveRow<K extends LiveTableName> =
	ReturnType<LiveTables[K]["iter"]> extends Iterable<infer Row> ? Row : never;

/**
 * Collect the rows currently cached for a generated table accessor.
 * The returned array is empty when the local table cache has no rows.
 */
export function readLiveRows<K extends LiveTableName>(
	connection: DbConnection,
	table: K,
): LiveRow<K>[] {
	const handle = connection.db[table] as { iter(): Iterable<LiveRow<K>> };
	return Array.from(handle.iter());
}

/**
 * Expose a connection’s current table handles to snapshot readers.
 * Reads through the returned view see the live cache.
 */
export function readLiveSnapshot(connection: DbConnection): SnapshotDb {
	return connection.db as unknown as SnapshotDb;
}

/** Return the identity negotiated for this connection, or undefined if the handshake has yet to supply one. */
export function connectionIdentity(connection: DbConnection) {
	return connection.identity;
}

/** Report whether the underlying transport is active so callers can reject stale session handles. */
export function connectionIsActive(connection: DbConnection): boolean {
	return connection.isActive;
}

/** Close the underlying transport for a caller-owned connection. */
export function disconnectConnection(connection: DbConnection): void {
	connection.disconnect();
}

type ReducerPorts = DbConnection["reducers"];

/** Invoke a reducer on the supplied caller connection. */
export function invokeLiveReducer<K extends keyof ReducerPorts>(
	connection: DbConnection,
	name: K,
	args: Parameters<ReducerPorts[K]>[0],
): Promise<void> {
	const reducers = connection.reducers;
	const invoke = reducers[name] as (args: Parameters<ReducerPorts[K]>[0]) => Promise<void>;
	return invoke.call(reducers, args);
}

/** Reducer ports for adapters that accept a caller-bound set of operations. */
export function liveReducerPorts<Reducers>(connection: { reducers: Reducers }): Reducers {
	return connection.reducers;
}

/**
 * Lifecycle controls for an active or pending live subscription.
 * Callers can stop it immediately or register a callback for completion of unsubscription.
 */
export interface LiveSubscription {
	isActive(): boolean;
	isEnded(): boolean;
	unsubscribe(): void;
	unsubscribeThen(callback: () => void): void;
}

interface SubscriptionCallbacks {
	onApplied(): void;
	onError(error: Error): void;
}

function subscription(connection: DbConnection, callbacks: SubscriptionCallbacks) {
	return connection
		.subscriptionBuilder()
		.onApplied(() => callbacks.onApplied())
		.onError((ctx) => callbacks.onError(ctx?.event ?? new Error("subscription refused")));
}

/**
 * Subscribe to the supplied SQL queries on the caller’s connection.
 * Returns the subscription handle and reports application or refusal through the callbacks.
 */
export function subscribeLiveQueries(
	connection: DbConnection,
	queries: string[],
	callbacks: SubscriptionCallbacks,
): LiveSubscription {
	return subscription(connection, callbacks).subscribe(queries);
}

/**
 * Subscribe to the caller’s visible scene-source rows for one blueprint.
 * Returns a cancellable subscription and reports refusal through its error callback.
 */
export function subscribeSceneSource(
	connection: DbConnection,
	blueprintId: string,
	callbacks: SubscriptionCallbacks,
): LiveSubscription {
	return subscription(connection, callbacks).subscribe((tables) =>
		tables.sceneSource!.where((row) => row.graphId!.eq(blueprintId)).build(),
	);
}

/**
 * Subscribe to the caller’s grant inventory and visible role bindings.
 * Returns a subscription handle and reports application or refusal through the callbacks.
 */
export function subscribeGrantInventory(
	connection: DbConnection,
	callbacks: SubscriptionCallbacks,
): LiveSubscription {
	return subscription(connection, callbacks).subscribe((tables) => [
		tables.grantInventory!.build(),
		tables.visibleRoleBinding!.build(),
	]);
}

/**
 * Subscribe to the caller’s handover context and visible role transfers.
 * Returns a subscription handle and reports application or refusal through the callbacks.
 */
export function subscribeGrantHandover(
	connection: DbConnection,
	callbacks: SubscriptionCallbacks,
): LiveSubscription {
	return subscription(connection, callbacks).subscribe((tables) => [
		tables.roleBindingHandOverContext!.build(),
		tables.visibleRoleBindingTransfer!.build(),
	]);
}

/**
 * Make manifest apply digest and outcome rows available in the connection cache.
 * The promise resolves after the subscription applies and rejects on subscription failure.
 */
export function subscribeLiveManifestApplyWait(connection: DbConnection): Promise<void> {
	return subscribeManifestApplyWait(connection.subscriptionBuilder());
}

/** The structural input supports caller ports and in-memory apply tests. */
export function manifestApplyHandles(connection: { db: unknown }): {
	digestHandle: ManifestApplyHandle;
	outcomeHandle: ManifestApplyHandle;
} {
	const db = connection.db as Record<string, ManifestApplyHandle>;
	return {
		digestHandle: (db.manifest_apply_digest ?? db.manifestApplyDigest)!,
		outcomeHandle: (db.manifest_apply_outcome ?? db.manifestApplyOutcome)!,
	};
}

/**
 * Open a dedicated token-authenticated transport to the given database.
 * Returns the connection immediately and reports the negotiated identity or connection failure through callbacks.
 */
export function openIsolatedConnection(
	endpoint: { url: string; db: string },
	token: string,
	callbacks: {
		onConnect(identity: NonNullable<DbConnection["identity"]>): void;
		onConnectError(error: Error): void;
		onDisconnect(): void;
	},
): DbConnection {
	return DbConnection.builder()
		.withUri(endpoint.url)
		.withDatabaseName(endpoint.db)
		.withToken(token)
		.onConnect((_connection, identity) => callbacks.onConnect(identity))
		.onConnectError((_context, error) => callbacks.onConnectError(error))
		.onDisconnect(() => callbacks.onDisconnect())
		.build();
}

/**
 * Submit manifest TOML under the connection’s authority.
 * The returned promise reports the reducer call, while callers can observe apply bookkeeping for the final verdict.
 */
export function applyWorldManifestReducer(
	connection: { reducers: { rApplyWorldManifest(args: { toml: string }): Promise<unknown> } },
	args: Parameters<ReducerPorts["rApplyWorldManifest"]>[0],
): Promise<unknown> {
	return connection.reducers.rApplyWorldManifest(args);
}

/** Read a named scoped projection, failing closed when the accessor is absent. */
export function readScopedTableRows(
	connection: DbConnection,
	table: string,
): Record<string, unknown>[] {
	const db = readLiveSnapshot(connection);
	const camel = table.replace(/_([a-z])/g, (_, char: string) => char.toUpperCase());
	const handle = db[camel] ?? db[table];
	if (!handle) throw new Error("reader_unavailable: scoped view accessor missing");
	return Array.from(handle.iter());
}

/**
 * Notify the caller when a manifest digest or outcome enters the local cache.
 * Returns a cleanup function that detaches both listeners.
 */
export function onManifestApplyInsert(connection: DbConnection, notify: () => void): () => void {
	const handles = [connection.db.manifestApplyDigest, connection.db.manifestApplyOutcome];
	const inserted = () => notify();
	for (const handle of handles) handle.onInsert(inserted);
	return () => {
		for (const handle of handles) handle.removeOnInsert(inserted);
	};
}

/**
 * Start a subscription to the world clock on the supplied connection.
 * Returns the handle and reports application or refusal through the callbacks.
 */
export function subscribeWorldTime(
	connection: DbConnection,
	callbacks: SubscriptionCallbacks,
): LiveSubscription {
	return subscription(connection, callbacks).subscribe((tables) => tables.worldTime!.build());
}
