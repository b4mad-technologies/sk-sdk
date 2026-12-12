// Manifest row-kind -> single-column natural-key field.
//
// #1968 R7 (ADR-0087) slice 2: this table is now Rust-owned
// (`crates/spellkave-authoring/src/row_kinds.rs`'s `ROW_KIND_NATURAL_KEY`,
// the single source of truth) — this file is a thin wrapper that reads it
// through the vendored `spellkave-authoring-wasm` nodejs-target package
// (mirrors `manifest.ts`'s direct, synchronous import of
// `spellkave-validate-wasm`; the nodejs wasm-pack target loads its wasm
// module synchronously at `require` time, so a top-level `const` here is
// safe exactly the same way `render_manifest_json_to_toml` already is).
// Browser callers receive the same Rust-owned maps through the conditional
// `@spellkave/world-manifest/tooling` export. `tooling.browser.ts` initializes
// the web WASM and these maps in `loadBrowserAuthorTooling`; scoped instance
// projection imports that port so browser builds never load this Node shim.
//
// Two independent consumers share this SINGLE source of truth rather than
// each carrying its own copy:
//   1. shared tool runtime's workspace idempotency merge (upsert-by-authored-key
//      re-run proofs, `authoring-verbs.ts`'s `commitOrReport`/`clearRowsByKey`
//      callers).
//   2. this package's `AuthorTarget`-facing local-folder driver (`author-
//      target.ts` in shared tool runtime) — resolving/listing rows against a TOML
//      folder needs the SAME natural-key knowledge the workspace merge already
//      has, generically, for ANY row kind present in that folder.
//
// world-author has no dependency on shared tool runtime (see that package's own
// authoring-harness.ts header) — shared tool runtime depends on world-author, so
// this is the correct direction: the generic manifest-shape fact lives here,
// shared tool runtime imports it.
//
// The full provenance/verification history (`commit.rs`'s authored-key
// branches, `spatial_state_definitions`, `actor_identities`, …) now lives on
// the Rust `ROW_KIND_NATURAL_KEY` const's own doc comment — see
// `crates/spellkave-authoring/src/row_kinds.rs`, not duplicated here.
import {
	export_not_round_tripped_json,
	row_kind_composite_key_json,
	row_kind_natural_key_json,
	row_kind_storage_key_json,
} from "@spellkave/authoring-wasm";
import { setExportNotRoundTripped, setRowKindMaps } from "./row-kinds-data";

export const ROW_KIND_NATURAL_KEY: Readonly<Record<string, string>> = Object.freeze(
	JSON.parse(row_kind_natural_key_json()) as Record<string, string>,
);

/**
 * Manifest row-kind -> ordered composite-key fields for uniform `*_tag`
 * satellite rows: parent identity plus tag. Loaded from the validator's
 * canonical metadata. Non-uniform junction rows use storage keys instead.
 */
export const ROW_KIND_COMPOSITE_KEY: Readonly<Record<string, readonly string[]>> = Object.freeze(
	Object.fromEntries(
		Object.entries(JSON.parse(row_kind_composite_key_json()) as Record<string, string[]>).map(
			([kind, fields]) => [kind, Object.freeze(fields)],
		),
	),
);

/**
 * Manifest row-kind -> ordered storage-key fields, loaded from the validator's
 * canonical metadata. Includes junction and satellite rows whose upsert key
 * is wider than a uniform parent/tag pair. For kinds in both maps, this map
 * carries the wider storage identity; composite keys retain the narrower
 * identity used by manifest diffing.
 */
export const ROW_KIND_STORAGE_KEY: Readonly<Record<string, readonly string[]>> = Object.freeze(
	Object.fromEntries(
		Object.entries(JSON.parse(row_kind_storage_key_json()) as Record<string, string[]>).map(
			([kind, fields]) => [kind, Object.freeze(fields)],
		),
	),
);

setRowKindMaps(ROW_KIND_NATURAL_KEY, ROW_KIND_COMPOSITE_KEY);
setExportNotRoundTripped(
	Object.freeze(JSON.parse(export_not_round_tripped_json()) as Record<string, string[]>),
);
