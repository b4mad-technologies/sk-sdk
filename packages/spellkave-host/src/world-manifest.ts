import { enqueueAndWaitManifestApply, applyWorldManifestReducer, manifestApplyHandles, subscribeLiveManifestApplyWait } from "@spellkave/world-client";
import { guardWorldPort } from "./world-ports";
import { createWorldPublisherSqlReader, type PublisherSqlAnswer } from "./world-publisher";
import type { WorldBinding } from "./world-binding";

/** Observe an apply inside its owning lease. Closing wakes the observer, whose
 * guarded handles reject and remove the watchdog/listeners; no polling survives.
 * Rejection after dispatch does not prove that the write was not applied. */
export function createWorldManifestApplyPort(world: WorldBinding): typeof enqueueAndWaitManifestApply {
	return (args) => world.run(() => enqueueAndWaitManifestApply({
		...args,
		digestHandle: { iter: () => { world.assertOpen(); return args.digestHandle?.iter() ?? []; } },
		outcomeHandle: { iter: () => { world.assertOpen(); return args.outcomeHandle?.iter() ?? []; } },
		enqueue: () => { world.assertOpen(); return args.enqueue(); },
		onUpdate: (listener) => {
			const unsubscribe = world.onUpdate(listener);
			const abort = () => listener();
			world.signal.addEventListener("abort", abort, { once: true });
			return () => { unsubscribe(); world.signal.removeEventListener("abort", abort); };
		},
	}));
}

/** Observed manifest verdict, including refusal details or the newly sealed digest. */
export type WorldManifestApplyResult = Awaited<ReturnType<typeof enqueueAndWaitManifestApply>>;
export interface SeedApplyOptions { label: string; tolerateAlreadyApplied: boolean; }

/** Add digest/outcome/export observation within the authenticated owner's lease. */
export function observeWorldManifestApply(world: WorldBinding): Promise<void> {
	return world.run(() => subscribeLiveManifestApplyWait(world.session.conn));
}

/** The slice of a connected session that seeding uses. */
export interface SeedSession {
	conn: {
		reducers: { rApplyWorldManifest(args: { toml: string }): Promise<unknown> };
		db: unknown;
	};
	disconnect(): void;
}

/**
 * Build the seed target over a connected session whose cache already follows
 * the apply digest and outcome tables. The reducer only enqueues the apply;
 * the verdict is the new digest row (sealed) or the new outcome row (refused).
 */
export function seedTargetFromSession(session: SeedSession, apply = enqueueAndWaitManifestApply) {
	return {
		applyWorldManifest: (toml: string, options: SeedApplyOptions) =>
			apply({
				...manifestApplyHandles(session.conn),
				enqueue: async () => {
					await applyWorldManifestReducer(session.conn, { toml });
				},
				label: options.label,
				tolerateAlreadyApplied: options.tolerateAlreadyApplied,
			}),
		close: () => session.disconnect(),
	};
}


/** Authored entity keys the world holds per asked bundle, or why they could not be read. */
export type AuthoredEntityKeysRead =
	| { readonly available: true; readonly keys: ReadonlyMap<string, readonly string[]> }
	| { readonly available: false; readonly reason: string };

type SqlQuery = (sql: string) => Promise<PublisherSqlAnswer>;

/** The value of exactly this column, if it is a string. No other spelling counts. */
function columnString(row: Record<string, unknown>, column: string): string | undefined {
	const value = Object.hasOwn(row, column) ? row[column] : undefined;
	return typeof value === "string" ? value : undefined;
}

/** Read refusal when the world URL has a path the SQL route may not share with the websocket. */
export const SEED_READ_PATH_PREFIX_REASON =
	"the world URL has a path prefix; the entity check cannot be sure it reads the same world";

/** Settle with `work`, or reject with the signal's reason as soon as it aborts.
 * Only the wait stops; the work itself keeps its own lifetime. */
function untilAborted<T>(work: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
	if (signal === undefined) return work;
	return new Promise<T>((resolve, reject) => {
		const abort = () => reject(signal.reason);
		work.then(
			(value) => { signal.removeEventListener("abort", abort); resolve(value); },
			(error) => { signal.removeEventListener("abort", abort); reject(error); },
		);
		if (signal.aborted) abort();
		else signal.addEventListener("abort", abort, { once: true });
	});
}

/** Why the SQL read cannot be trusted to reach the connected world, if it cannot. */
function pathPrefixReason(url: string): string | undefined {
	let path: string;
	try {
		path = new URL(url.trim()).pathname;
	} catch {
		return "the world URL could not be read; the entity check cannot be sure it reads the same world";
	}
	return path === "" || path === "/"
		? undefined
		: SEED_READ_PATH_PREFIX_REASON;
}

/**
 * Read which authored entities (players, npcs, items) the world holds for each
 * asked bundle. The full mapping is publisher-only, so it is read with one
 * authenticated publisher SQL statement; the caller-filtered view may omit rows.
 * `url` is the world URL the read would use: with a path prefix the SQL route may
 * reach another world than the websocket, so nothing is read. Any failure, an
 * answer whose schema lacks the `manifest_key` and `bundle_id` columns (even with
 * no rows) or names a column twice makes the read unavailable. Cancellation rejects
 * with the signal's reason and stops waiting for the HTTP request; the request
 * itself ends with the world's lifetime or its own timeout.
 */
export async function readAuthoredEntityKeys(
	world: WorldBinding,
	bundleIds: readonly string[],
	query: () => SqlQuery,
	options: { url: string; signal?: AbortSignal },
): Promise<AuthoredEntityKeysRead> {
	const { signal } = options;
	signal?.throwIfAborted();
	const keys = new Map<string, string[]>(bundleIds.map((id) => [id, []]));
	if (bundleIds.length === 0) return { available: true, keys };
	const prefix = pathPrefixReason(options.url);
	if (prefix !== undefined) return { available: false, reason: prefix };
	if (world.session.readsAsPublisher !== true)
		return { available: false, reason: "reading authored entities needs publisher access" };
	let rows: PublisherSqlAnswer;
	try {
		// ci-allow(raw-sql): publisher-only HTTP SQL, never a WebSocket subscription.
		rows = await untilAborted(Promise.resolve().then(() => query()("SELECT * FROM raw_manifest_authored_entity")), signal);
	} catch (error) {
		signal?.throwIfAborted();
		return { available: false, reason: error instanceof Error ? error.message : String(error) };
	}
	signal?.throwIfAborted();
	const shape = "the authored entity read did not return the expected manifest_key and bundle_id columns";
	const columns = rows.columns;
	if (!Array.isArray(columns) || new Set(columns).size !== columns.length
		|| !columns.includes("manifest_key") || !columns.includes("bundle_id"))
		return { available: false, reason: shape };
	for (const row of rows) {
		const manifestKey = columnString(row, "manifest_key");
		const bundleId = columnString(row, "bundle_id");
		// The key is exactly `<bundle_id>:<row key>`; a bundle id may itself contain ':'.
		if (manifestKey === undefined || bundleId === undefined || !manifestKey.startsWith(`${bundleId}:`))
			return { available: false, reason: shape };
		keys.get(bundleId)?.push(manifestKey.slice(bundleId.length + 1));
	}
	return { available: true, keys };
}

/** Whole-manifest apply over an actorless owner's guarded cache and update stream.
 * `url` must be the exact address the connection was opened with and `token` its
 * credential; the authored-entity read judges that URL and sends its publisher SQL
 * there. Without `url` the read is unavailable: the binding's canonical URL may have
 * lost part of the path the websocket uses. */
export async function createWorldSeedPort(world: WorldBinding, options: { url?: string; token?: string } = {}) {
	await observeWorldManifestApply(world);
	const { url } = options;
	const query = () => createWorldPublisherSqlReader(world, { url: url ?? "", db: world.binding.db, token: options.token ?? "" });
	return guardWorldPort(world, {
		...seedTargetFromSession({
			conn: world.session.conn, disconnect: () => world.close(),
		}, createWorldManifestApplyPort(world)),
		readAuthoredEntityKeys: async (bundleIds: readonly string[], read: { signal?: AbortSignal } = {}): Promise<AuthoredEntityKeysRead> =>
			url === undefined
				? { available: false, reason: "the URL the world connection was opened with is unknown; the entity check cannot be sure it reads the same world" }
				: readAuthoredEntityKeys(world, bundleIds, query, { url, ...read }),
	});
}
