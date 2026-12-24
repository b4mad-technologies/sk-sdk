import { APPLYSET_DEFINITION_TABLES, EXPLAIN_VOCABULARY_TABLES, type ManifestExportRow } from "@spellkave/author-tools";
import {
	defaultReaderManifest, invokeLiveReducer, rethrowReducerRefusal, readManifestExport,
	readActorPrincipals, readActorIdentityBindings, type ReaderManifest,
} from "@spellkave/world-client";
import { openWorldBinding, type WorldBinding, type WorldBindingDeps, type WorldTarget } from "./world-binding";
import { LIVE_STATE_READER_TABLES } from "./authoring/live-author-target";
import { createWorldManifestApplyPort, type WorldManifestApplyResult } from "./world-manifest";

/**
 * The reader manifests of an author connection. Both modes subscribe the
 * world-state tables a live query reads; the server filters what each caller
 * may see, so an empty list means no visible rows rather than no subscription.
 */
export function worldAuthorReaderManifests(publicVocabularyOnly?: boolean): readonly ReaderManifest[] {
	return publicVocabularyOnly
		? [{ requiredTables: [...EXPLAIN_VOCABULARY_TABLES, ...LIVE_STATE_READER_TABLES] }]
		: [defaultReaderManifest(), {
			// Resolve existing bundles rather than sending a scaffolded header over them.
			requiredTables: [...APPLYSET_DEFINITION_TABLES, ...EXPLAIN_VOCABULARY_TABLES, "mod_bundle", ...LIVE_STATE_READER_TABLES],
		}];
}

/** Hydrate the author catalog or only public vocabulary, without attaching an actor. */
export function openWorldAuthorBinding(target: WorldTarget, deps: Omit<WorldBindingDeps, "readerManifests"> & {
	publicVocabularyOnly?: boolean;
}) {
	const { publicVocabularyOnly, ...owner } = deps;
	return openWorldBinding(target, { ...owner, readerManifests: worldAuthorReaderManifests(publicVocabularyOnly) });
}

/** Manifest writes and exports share the authenticated owner's lease and cache. */
export function createWorldAuthorManifestPort(world: WorldBinding, progress?: (phase: "enqueue" | "manifest_result") => void) {
	const session = world.session;
	const apply = createWorldManifestApplyPort(world);
	const applyDelta = async (toml: string): Promise<WorldManifestApplyResult> => {
		const db = world.snapshot();
		return apply({
			digestHandle: db.manifest_apply_digest,
			outcomeHandle: db.manifest_apply_outcome,
			enqueue: async () => {
				progress?.("enqueue");
				await invokeLiveReducer(session.conn, "rApplyManifestDelta", { toml });
				progress?.("manifest_result");
			},
			label: "sk applyDelta",
		});
	};
	const exportManifest = async (bundleId: string): Promise<ManifestExportRow> => {
		if (!session.exportViewSubscribed) {
			throw new Error("manifest export is not available");
		}
		const db = world.snapshot();
		const tickBefore = Number(
			[...(db.worldTime?.iter() ?? db.world_time?.iter() ?? [])][0]?.tick ?? 0,
		);
		await invokeLiveReducer(session.conn, "rExportManifest", { bundleId }).catch(rethrowReducerRefusal);
		const deadline = Date.now() + 5_000;
		while (Date.now() < deadline) {
			world.assertOpen();
			const row = readManifestExport(db, bundleId);
			if (row !== undefined && row.requestedAtTick >= tickBefore) {
				return {
					bundleId: row.bundleId,
					status: row.status,
					rowCount: row.rowCount,
					diagnostics: row.diagnostics,
					manifestJson: row.manifestJson,
				};
			}
			await new Promise((r) => setTimeout(r, 10));
		}
		throw new Error(
			`manifest export: timed out waiting for manifest_export_result row for '${bundleId}' ` +
				`(tickBefore=${tickBefore})`,
		);
	};
	return { applyDelta, exportManifest };
}

function connectedIdentityHex(value: unknown): string {
	if (typeof value === "string") return value.replace(/^0x/i, "").toLowerCase();
	if (value && typeof value === "object" && "toHexString" in value) {
		const hex = (value as { toHexString?: () => string }).toHexString;
		if (typeof hex === "function") return hex.call(value).replace(/^0x/i, "").toLowerCase();
	}
	return "";
}

/** Caller-filtered identity reads; publisher rows must come from the owner's SQL port. */
export function createWorldDisclosurePort(world: WorldBinding, options: {
	publisherInspectionError?: string;
	publisherIdentities: () => Iterable<{ actorId?: unknown; actor_id?: unknown; identity?: unknown }>;
}) {
	const session = world.session;
	return {
		bindingSubjectsAdmitted: session.grantProtocolSupported,
		connectedIdentity: connectedIdentityHex(session.authenticatedIdentity),
		get readsAsPublisher() { return world.session.readsAsPublisher; },
		identitiesForPresence: (body: string) => {
			const db = world.snapshot();
			const actorIds = new Set(
				readActorPrincipals(db)
					.filter((actor) => actor.current_body === body)
					.map((actor) => String(actor.actor_id)),
			);
			if (!session.readsAsPublisher)
				return readActorIdentityBindings(db)
					.filter((binding) => actorIds.has(String(binding.actor_id)))
					.map((binding) => binding.identity);
			if (options.publisherInspectionError)
				throw Object.assign(new Error(options.publisherInspectionError), { code: "reader_unavailable" });
			return [...options.publisherIdentities()]
				.filter((binding) => actorIds.has(String(binding.actorId ?? binding.actor_id)))
				.map((binding) => connectedIdentityHex(binding.identity));
		},
	};
}
