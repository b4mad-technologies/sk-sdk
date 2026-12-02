import type { EntityRow } from "../../binding_rows";
import {
	type RequiredTables,
	registerReaderManifest,
	type SnapshotDb,
} from "../../reader-manifest";
import type { EntityRef } from "../ids";
import { asNumber, asString, resolveEntityId, rows } from "./_helpers";

export const requiredTables: RequiredTables<
	["entity", "visible_manifest_authored_entity", "visible_manifest_authored_entity_coverage"]
> = ["entity", "visible_manifest_authored_entity", "visible_manifest_authored_entity_coverage"];
registerReaderManifest({ requiredTables });

/**
 * Cached entity details including quantity and ownership, with IDs represented as strings.
 * The authored key may be absent from the caller’s visible mapping.
 */
export interface BundleEntityRow {
	entity_id: string;
	entity_key: string | null;
	entity_def_id: string;
	name: string;
	kind: string;
	created_at_tick: number;
	quantity: number;
	owned_by_entity_id: string;
}

/** The entity row returned by the item reader after checking the row’s kind. */
export type BundleItemRow = BundleEntityRow & { kind: "item" };

/**
 * Resolve an entity reference against the snapshot and return the matching cached entity, including its authored key when visible.
 * Returns null when the reference or row is missing.
 */
export function readEntity(db: SnapshotDb, entityKey: EntityRef): BundleEntityRow | null {
	const entityId = resolveEntityId(db, entityKey);
	const entityRows = rows<EntityRow>(db, "entity");
	if (entityId === undefined) return null;
	const entity = entityRows.find((r) => r.entityId === entityId);
	return entity ? toEntityRow(db, entity, entityKey) : null;
}

/**
 * Look up an entity by reference and return it only when its cached row is an item.
 * Returns null for a missing entity or another entity kind.
 */
export function readItem(db: SnapshotDb, itemKey: EntityRef): BundleItemRow | null {
	const entity = readEntity(db, itemKey);
	return entity?.kind === "item" ? (entity as BundleItemRow) : null;
}

function toEntityRow(db: SnapshotDb, row: EntityRow, lookupKey: string): BundleEntityRow {
	return {
		entity_id: String(row.entityId),
		entity_key: entityKeyFor(db, row.entityId, lookupKey),
		entity_def_id: asString(row.entityDefId),
		name: asString(row.name),
		kind: asString(row.kind),
		created_at_tick: asNumber(row.createdAtTick),
		quantity: asNumber(row.quantity),
		owned_by_entity_id: String(row.ownedByEntityId),
	};
}

function entityKeyFor(db: SnapshotDb, entityId: bigint, lookupKey: string): string | null {
	const authored = rows<{ manifestKey: string; entityId: bigint }>(
		db,
		"visible_manifest_authored_entity",
	).find((r) => r.entityId === entityId);
	if (!authored) return null;
	const idx = authored.manifestKey.indexOf(":");
	return idx >= 0 ? authored.manifestKey.slice(idx + 1) : lookupKey;
}
