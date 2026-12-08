import manifestCodes from "@spellkave/bindings/manifest-diagnostic-codes.json" with { type: "json" };
import refusalCodes from "@spellkave/bindings/refusal-codes.json" with { type: "json" };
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

/**
 * A fixed refusal fixture from the installed bindings' published catalogues.
 * MF diagnostics use their active catalogue description; world/control codes
 * have no descriptions in their catalogue, so their code is also the message.
 * Unknown or retired codes throw instead of preserving obsolete test fixtures.
 */
export function catalogueRefusal(code: string, details: unknown = null): {
	code: string;
	message: string;
	retryable: false;
	details: unknown;
} {
	const manifest = (manifestCodes as Record<string, { status: string; description: string }>)[code];
	const worldOrControl = [...refusalCodes.world, ...refusalCodes.control].includes(code);
	if (manifest?.status !== "active" && !worldOrControl) {
		throw new Error(`Unknown or retired published refusal code: ${code}`);
	}
	return { code, message: manifest?.description ?? code, retryable: false, details };
}
