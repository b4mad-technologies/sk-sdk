// Host-neutral snapshots over generated 3.1.1 binding rows.
// This entry has no live connection or reducer surface.
import type { WorldEventRow as BindingWorldEventRow } from "./binding_rows";

interface TableHandle {
	iter(): Iterable<Record<string, unknown>>;
	/** Optional host delivery context and inserted row; snapshot-only hosts may omit both. */
	onInsert?: (cb: (context?: unknown, row?: unknown) => void) => void;
	removeOnInsert?: (cb: (context?: unknown, row?: unknown) => void) => void;
	onDelete?: (cb: () => void) => void;
	removeOnDelete?: (cb: () => void) => void;
	onUpdate?: (cb: () => void) => void;
	removeOnUpdate?: (cb: () => void) => void;
}

/**
 * Host-neutral table accessors consumed by readers. Accessors expose iterators over
 * binding-shaped rows and may provide update notifications; absent tables are undefined.
 */
export interface SnapshotDb {
	[accessor: string]: TableHandle | undefined;
}

/**
 * Table/view names mapped to iterable fixture rows. Construction preserves the supplied rows
 * and iterables rather than filling defaults or copying them.
 */
export type SnapshotFixtureTables = Record<string, Iterable<Record<string, unknown>>>;

/**
 * Compact snapshot event projection with a decimal string identifier, numeric tick, kind and
 * optional summary.
 */
export interface WorldEventRow {
	id: string;
	tick: number;
	kind: string;
	summary?: string;
}

/** Build a host-neutral reader snapshot from plain fixture rows. */
export function snapshotDbFromFixture(tables: SnapshotFixtureTables): SnapshotDb {
	const db: SnapshotDb = {};
	for (const [tableName, rows] of Object.entries(tables)) {
		db[tableName] = {
			iter: () => rows,
		};
	}
	return db;
}

/** Return the newest events, breaking equal ticks by descending id. */
export function readRecentEvents(db: SnapshotDb, n: number): WorldEventRow[] {
	if (n <= 0) return [];
	const all = Array.from(db.world_event?.iter() ?? [], (raw): WorldEventRow => {
		const row = raw as BindingWorldEventRow;
		const event: WorldEventRow = {
			id: String(row.id),
			tick: Number(row.tick),
			kind: row.kind.tag,
		};
		if (row.summary !== undefined && row.summary.length > 0) event.summary = row.summary;
		return event;
	});
	all.sort((a, b) => (b.tick !== a.tick ? b.tick - a.tick : b.id.localeCompare(a.id)));
	return all.slice(0, n);
}
