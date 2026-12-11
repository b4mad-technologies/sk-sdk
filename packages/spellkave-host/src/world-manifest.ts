import { enqueueAndWaitManifestApply, applyWorldManifestReducer, manifestApplyHandles, subscribeLiveManifestApplyWait } from "@spellkave/world-client";
import { guardWorldPort } from "./world-ports";
import { createWorldPublisherSqlReader } from "./world-publisher";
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
	| { readonly available: true; readonly keys: Readonly<Record<string, readonly string[]>> }
	| { readonly available: false; readonly reason: string };

type SqlQuery = (sql: string) => Promise<Record<string, unknown>[]>;

function rowText(row: Record<string, unknown>, camel: string, snake: string): string {
	return String(row[camel] ?? row[snake] ?? "");
}

/**
 * Read which authored entities (players, npcs, items) the world holds for each
 * asked bundle. The full mapping is publisher-only, so it is read with one
 * authenticated publisher SQL statement; the caller-filtered view may omit rows.
 * Without that read, a bundle the world does not list in `mod_bundle` holds
 * nothing; any other bundle makes the read unavailable.
 */
export async function readAuthoredEntityKeys(
	world: WorldBinding,
	bundleIds: readonly string[],
	query: () => SqlQuery,
): Promise<AuthoredEntityKeysRead> {
	const keys: Record<string, string[]> = Object.fromEntries(bundleIds.map((id) => [id, []]));
	if (bundleIds.length === 0) return { available: true, keys };
	let reason = "reading authored entities needs publisher access";
	if (world.session.readsAsPublisher === true) {
		try {
			// ci-allow(raw-sql): publisher-only HTTP SQL, never a WebSocket subscription.
			const rows = await query()("SELECT * FROM raw_manifest_authored_entity");
			for (const row of rows) {
				const manifestKey = rowText(row, "manifestKey", "manifest_key");
				const colon = manifestKey.indexOf(":");
				const bundleId = rowText(row, "bundleId", "bundle_id") || (colon < 0 ? "" : manifestKey.slice(0, colon));
				const list = keys[bundleId];
				if (list === undefined) continue;
				list.push(manifestKey.startsWith(`${bundleId}:`) ? manifestKey.slice(bundleId.length + 1) : manifestKey);
			}
			return { available: true, keys };
		} catch (error) {
			reason = error instanceof Error ? error.message : String(error);
		}
	}
	const db = world.snapshot() as Record<string, { iter(): Iterable<unknown> } | undefined>;
	const catalog = db.modBundle ?? db.mod_bundle;
	if (catalog !== undefined) {
		const known = new Set([...catalog.iter()].map((row) => rowText(row as Record<string, unknown>, "bundleId", "bundle_id")));
		if (bundleIds.every((id) => !known.has(id))) return { available: true, keys };
	}
	return { available: false, reason };
}

/** Whole-manifest apply over an actorless owner's guarded cache and update stream.
 * `token` lets the authored-entity read use the publisher SQL route. */
export async function createWorldSeedPort(world: WorldBinding, options: { token?: string } = {}) {
	await observeWorldManifestApply(world);
	const query = () => createWorldPublisherSqlReader(world, {
		url: world.binding.url, db: world.binding.db, token: options.token ?? "",
	});
	return guardWorldPort(world, {
		...seedTargetFromSession({
			conn: world.session.conn, disconnect: () => world.close(),
		}, createWorldManifestApplyPort(world)),
		readAuthoredEntityKeys: (bundleIds: readonly string[]) => readAuthoredEntityKeys(world, bundleIds, query),
	});
}
