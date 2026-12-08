import { SenderError } from "spacetimedb";
import type { BindingRows } from "./binding_rows";
import { snapshotDbFromFixture, type SnapshotDb } from "./snapshot";

/** A partial binding row: omitted fields stay absent; supplied fields keep their schema types. */
export type FixtureRow<K extends keyof BindingRows> = Partial<BindingRows[K]>;

/** Offline fixtures use public table/view names and the installed bindings' camelCase fields. */
export type RowFixtureTables = {
	[K in keyof BindingRows]?: Iterable<FixtureRow<K>>;
};

/** Build a reader snapshot without filling in omitted fields or copying mutable row arrays. */
export function snapshotDbFromRows(tables: RowFixtureTables): SnapshotDb {
	return snapshotDbFromFixture(tables);
}

/** Build the real server refusal envelope for offline reducer tests. */
export function refusalError(
	code: string,
	options: { message?: string; retryable?: boolean; details?: unknown } = {},
): SenderError {
	return new SenderError(JSON.stringify({
		code,
		message: options.message ?? code,
		retryable: options.retryable ?? false,
		details: options.details ?? null,
	}));
}
