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

function rowString(row: Record<string, unknown>, camel: string, snake: string): string | undefined {
	const value = row[camel] ?? row[snake];
	return typeof value === "string" ? value : undefined;
}

/**
 * Read which authored entities (players, npcs, items) the world holds for each
 * asked bundle. The full mapping is publisher-only, so it is read with one
 * authenticated publisher SQL statement; the caller-filtered view may omit rows.
 * Any failure, including an answer whose schema lacks the `manifest_key` and
 * `bundle_id` columns (even with no rows), makes the read unavailable. Cancellation rejects with the signal's reason.
 */
export async function readAuthoredEntityKeys(
	world: WorldBinding,
	bundleIds: readonly string[],
	query: () => SqlQuery,
	options: { signal?: AbortSignal } = {},
): Promise<AuthoredEntityKeysRead> {
	options.signal?.throwIfAborted();
	const keys = new Map<string, string[]>(bundleIds.map((id) => [id, []]));
	if (bundleIds.length === 0) return { available: true, keys };
	if (world.session.readsAsPublisher !== true)
		return { available: false, reason: "reading authored entities needs publisher access" };
	let rows: PublisherSqlAnswer;
	try {
		// ci-allow(raw-sql): publisher-only HTTP SQL, never a WebSocket subscription.
		rows = await query()("SELECT * FROM raw_manifest_authored_entity");
	} catch (error) {
		options.signal?.throwIfAborted();
		return { available: false, reason: error instanceof Error ? error.message : String(error) };
	}
	options.signal?.throwIfAborted();
	const shape = "the authored entity read did not return the expected manifest_key and bundle_id columns";
	if (!Array.isArray(rows.columns) || !rows.columns.includes("manifest_key") || !rows.columns.includes("bundle_id"))
		return { available: false, reason: shape };
	for (const row of rows) {
		const manifestKey = rowString(row, "manifestKey", "manifest_key");
		const bundleId = rowString(row, "bundleId", "bundle_id");
		// The key is exactly `<bundle_id>:<row key>`; a bundle id may itself contain ':'.
		if (manifestKey === undefined || bundleId === undefined || !manifestKey.startsWith(`${bundleId}:`))
			return { available: false, reason: shape };
		keys.get(bundleId)?.push(manifestKey.slice(bundleId.length + 1));
	}
	return { available: true, keys };
}

/** Whole-manifest apply over an actorless owner's guarded cache and update stream.
 * `url` is the address the connection was opened with and `token` its credential;
 * the authored-entity read sends its publisher SQL there. */
export async function createWorldSeedPort(world: WorldBinding, options: { url?: string; token?: string } = {}) {
	await observeWorldManifestApply(world);
	const query = () => createWorldPublisherSqlReader(world, {
		url: options.url?.trim() ?? world.binding.url, db: world.binding.db, token: options.token ?? "",
	});
	return guardWorldPort(world, {
		...seedTargetFromSession({
			conn: world.session.conn, disconnect: () => world.close(),
		}, createWorldManifestApplyPort(world)),
		readAuthoredEntityKeys: (bundleIds: readonly string[], read: { signal?: AbortSignal } = {}) =>
			readAuthoredEntityKeys(world, bundleIds, query, read),
	});
}
