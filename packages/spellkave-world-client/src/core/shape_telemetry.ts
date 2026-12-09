// Host-neutral connect-time shape mismatch fields and optional delivery hook.
import type { RuntimeChange } from "./world-contract/index.ts";

export const CONTRACT_SHAPE_MISMATCH = "contract_shape_mismatch";

/** The fields of one mismatch, as the diagnostic line and the OTLP event carry them. */
export interface ShapeMismatchFields {
	readonly shape_mode: "warn";
	readonly shape_database: string;
	readonly shape_item: string;
	readonly shape_detail: string;
	readonly client_epoch: number;
}

/** Longest `shape_detail` carried; a shifted row can list many columns. */
export const SHAPE_DETAIL_MAX = 1000;

/** One entry per mismatched ITEM (its changes joined), not per shifted column. */
export function shapeMismatchFields(
	changes: readonly RuntimeChange[],
	database: string,
	clientEpoch: number,
): ShapeMismatchFields[] {
	const byItem = new Map<string, string[]>();
	for (const c of changes) byItem.set(c.item, [...(byItem.get(c.item) ?? []), c.detail]);
	return [...byItem.entries()].map(([item, details]) => {
		const detail = details.join("; ");
		return {
			shape_mode: "warn",
			shape_database: database,
			shape_item: item,
			shape_detail:
				detail.length > SHAPE_DETAIL_MAX ? `${detail.slice(0, SHAPE_DETAIL_MAX - 1)}…` : detail,
			client_epoch: clientEpoch,
		};
	});
}

const reported = new Set<string>();

/**
 * The mismatches this process has not reported yet. Hosts such as the api and
 * the gateway connect per request; one report per distinct mismatch per
 * process keeps the volume independent of the request rate.
 */
export function unreportedShapeMismatches(
	fields: readonly ShapeMismatchFields[],
): ShapeMismatchFields[] {
	const fresh = fields.filter(
		(f) => !reported.has(JSON.stringify([f.shape_database, f.shape_item, f.shape_detail])),
	);
	for (const f of fresh)
		reported.add(JSON.stringify([f.shape_database, f.shape_item, f.shape_detail]));
	return fresh;
}

/** Test seam: forget what this process reported. */
export function resetReportedShapeMismatches(): void {
	reported.clear();
}

/** A host supplies delivery; SDK diagnostics are always emitted separately. */
export type ShapeMismatchEmitter = (
	fields: readonly ShapeMismatchFields[],
	actorId: string,
) => void | Promise<void>;

/** A telemetry failure must never prevent a connection. */
export async function emitShapeMismatches(
	fields: readonly ShapeMismatchFields[],
	actorId: string,
	emit?: ShapeMismatchEmitter,
): Promise<void> {
	if (!emit || fields.length === 0) return;
	try {
		await emit(fields, actorId);
	} catch {
		// Best effort: delivery never changes connection admission.
	}
}
