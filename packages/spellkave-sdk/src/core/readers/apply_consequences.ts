import type { EventApplyConsequenceRow as DbEventApplyConsequenceRow } from "../../binding_rows";
import {
	type RequiredTables,
	registerReaderManifest,
	type SnapshotDb,
} from "../../reader-manifest";
import { asNumber, asString, optString, rows } from "./_helpers";

// `raw_event_apply_consequence` is private (ADR-0120, #915) — subscribe + read
// the per-caller `event_apply_consequence` view instead
// (owner/DM-extent-bounded on target/source body).
export const requiredTables: RequiredTables<["event_apply_consequence"]> = [
	"event_apply_consequence",
];
registerReaderManifest({ requiredTables });

/**
 * Visible consequence application summary with event/template identifiers, optional
 * target/source and write/trace counts.
 */
export interface EventApplyConsequenceEntry {
	event_id: string;
	template_id: string;
	target_entity_id?: string;
	/** ADR-0093 B2: the acting/source entity, denormalised onto the row at emit
	 * time (`EventApplyConsequence.source_entity_ref`). `undefined` for an
	 * ambient/ownerless consequence — the server carries this as an empty
	 * string (`String`, not `Option<u64>`), so an empty value maps to
	 * `undefined` here, never `""`. Was previously dropped by this reader even
	 * though the server has always carried it. */
	source_entity_ref?: string;
	frame_writes_count: number;
	traces_inscribed_count: number;
}

/**
 * Projects consequence applications already present in the caller-visible snapshot view,
 * preserving optional source and target identifiers.
 */
export function readEventApplyConsequences(db: SnapshotDb): EventApplyConsequenceEntry[] {
	return rows<DbEventApplyConsequenceRow>(db, "event_apply_consequence").map((row) => ({
		event_id: asString(row.eventId),
		template_id: row.templateId,
		target_entity_id: optionString(row.targetEntityId),
		source_entity_ref: optString(row.sourceEntityRef),
		frame_writes_count: asNumber(row.frameWritesCount),
		traces_inscribed_count: asNumber(row.tracesInscribedCount),
	}));
}

function optionString(value: DbEventApplyConsequenceRow["targetEntityId"]): string | undefined {
	return value === undefined ? undefined : String(value);
}
