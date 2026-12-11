import { BUNDLE_FILTER_TEXT } from "./bundle-text";
import { type Static, Type } from "typebox";

const sources = Type.Union(
	[Type.Literal("live"), Type.Literal("workspace"), Type.Literal("local")],
	{
		description:
			"Where to read, never combined: 'live' (default) the connected world, 'workspace' the scratch workspace, 'local' the local folder target or manifest file. 'workspace' and 'local' need a host that reads files.",
	},
);
const collections = Type.Union([
	Type.Literal("places"),
	Type.Literal("definitions"),
	Type.Literal("instances"),
]);
const REF_TEXT = "Copied from the returned reference.";
/**
 * A reference names a row inside one response's source; the source identity is stated once
 * per response (`source.source_id`) and once per request (`source_id`), never per reference.
 * The collection follows from the kind.
 */
export const EXPLORATION_REF = Type.Object(
	{
		kind: Type.String({ description: REF_TEXT }),
		id: Type.String({ description: REF_TEXT }),
		bundle: Type.Optional(
			Type.String({ description: REF_TEXT }),
		),
	},
	{ additionalProperties: false },
);
export const EXPLORE_PARAMS = Type.Object(
	{
		operation: Type.Union(
			[
				Type.Literal("summary"),
				Type.Literal("search"),
				Type.Literal("detail"),
				Type.Literal("neighbors"),
				Type.Literal("references"),
				Type.Literal("field"),
			],
			{
				description:
					"'summary' counts rows; 'search' finds rows; 'detail' shows the declared fields of `ref`; 'neighbors' lists rows linked to `ref` either way; " +
					"'references' its links in one `direction`; 'field' the text of one `field` of `ref`.",
			},
		),
		source: Type.Optional(sources),
		source_id: Type.Optional(
			Type.String({
				maxLength: 64,
				description:
					"`source.source_id` of the answer that returned `ref` or `within`; required with them. One from another source or connection answers reason 'reference_source_changed'.",
			}),
		),
		collection: Type.Optional(
			Type.Union([Type.Literal("places"), Type.Literal("definitions"), Type.Literal("instances")], {
				description:
					"Search only. Omit to take it from `kind`; without `kind`, a non-empty `text` searches all collections, else places. It must agree with `kind`.",
			}),
		),
		facets: Type.Optional(
			Type.Boolean({
				description:
					"Summary only: include definition counts by kind and detailed authored tag facets. Default false; the compact summary offers this as a follow-up.",
			}),
		),
		view: Type.Optional(
			Type.Union([Type.Literal("objects"), Type.Literal("rows")], {
				description:
					"Summary, search and neighbors: 'objects' merges an actor with its entity and drops entity_tag rows; 'rows' keeps every row. Default 'rows' with `kind`, else 'objects'.",
			}),
		),
		text: Type.Optional(
			Type.String({
				maxLength: 512,
				description:
					"Search only: matched in id, label, description and tags, ignoring case; label matches rank first. Text over 256 characters is refused.",
			}),
		),
		tags: Type.Optional(
			Type.Array(Type.String({ maxLength: 256 }), {
				maxItems: 16,
				description:
					"Summary: count these literal tags separately on definitions and distinct objects. Search: require all tags. Tags are never inherited from definitions.",
			}),
		),
		kind: Type.Optional(
			Type.String({
				description:
					"Search only: the row kind to list, e.g. 'capability_definitions' or 'entities'; it sets the collection. An undeclared kind answers reason 'unsupported_family' with `valid`.",
			}),
		),
		bundle: Type.Optional(Type.String({ description: `Search only: ${BUNDLE_FILTER_TEXT}.` })),
		within: Type.Optional(
			Type.Object(EXPLORATION_REF.properties, {
				additionalProperties: false,
				description:
					"Search only: keep rows inside this returned row, at any depth. Needs `source_id`.",
			}),
		),
		ref: Type.Optional(
			Type.Object(EXPLORATION_REF.properties, {
				additionalProperties: false,
				description:
					"Returned row that detail, neighbors, references and field act on; needs `source_id`.",
			}),
		),
		direction: Type.Optional(
			Type.Union([Type.Literal("outbound"), Type.Literal("inbound")], {
				description: "References only: 'outbound' (default) links from `ref`, 'inbound' links to it.",
			}),
		),
		field: Type.Optional(
			Type.String({
				description:
					"Field operation: the declared text field of `ref` to read; long text comes in parts, continued with `cursor`.",
			}),
		),
		offset: Type.Optional(
			Type.Integer({
				minimum: 0,
				description:
					"Field operation: code point to start at, default 0.",
			}),
		),
		fields: Type.Optional(
			Type.Array(Type.String({ maxLength: 256 }), {
				maxItems: 16,
				description:
					"Search and detail only: declared scalar fields to show instead of the defaults, e.g. ['label'].",
			}),
		),
		limit: Type.Optional(
			Type.Integer({
				minimum: 1,
				maximum: 100,
				description:
					"Rows per page, default 5 for search, 20 otherwise; for summary the tag-facet cap (default 12), only with facets.",
			}),
		),
		cursor: Type.Optional(
			Type.String({
				maxLength: 16384,
				description:
					"`page.next_cursor` of the previous answer, with the same request; a changed source answers status 'stale_cursor'.",
			}),
		),
	},
	{
		additionalProperties: false,
		description:
			"Explore mode, without flat fields: paged reads of one source. Answers carry `source.source_id`, `items` with a `ref` each, `page`, and up to four requests in `next` to send as `explore`. " +
			"A refusal is ok false with status, reason and error_class; reason 'reader_unavailable' means this host has no reader for that source: use flat mode or spellkave_get, not a repeat. " +
			"An argument the operation does not take (`fields` with summary or neighbors, `view` 'objects' with `kind`, an undeclared field name) is a thrown argument error naming the valid choices. Only rows this connection may read are shown.",
	},
);
/**
 * Reference to one row inside a response’s admitted source, addressed by kind and id with an
 * optional bundle. Source identity is carried separately from the reference.
 */
export type ExplorationRef = Static<typeof EXPLORATION_REF>;
/**
 * Typed discovery request derived from the canonical exploration parameter schema.
 */
export type ExploreRequest = Static<typeof EXPLORE_PARAMS>;
/**
 * Discovery collection: places, definitions or instances.
 */
export type ExplorationCollection = Static<typeof collections>;
/**
 * Explicit discovery source selection: live connection, workspace or local file source.
 */
export type ExplorationSourceKind = Static<typeof sources>;
/** A reader's own full identity and coverage, as a port reports it. The wire form is `ExplorationResultSource`. */
export interface ExplorationSource {
	source: ExplorationSourceKind;
	source_id: string;
	world: string | null;
	world_instance: string | null;
	connection_epoch: string;
	source_epoch: string;
	projection_version: "exploration-v1";
	coverage: Array<{
		family: string;
		state: "complete" | "incomplete" | "unsupported" | "disconnected";
		reason?: string;
	}>;
}
/** Families that are not `complete`, grouped by state and reason; complete families are never listed. */
export interface ExplorationCoverageGroup {
	state: "incomplete" | "unsupported" | "disconnected";
	reason?: string;
	families: string[];
}
/**
 * Wire source identity and coverage for a discovery response. The opaque source token must
 * accompany references used in later requests.
 */
export interface ExplorationResultSource {
	source: ExplorationSourceKind;
	/** Opaque token of source, world instance and connection; echo it as `source_id` with any `ref`/`within`. */
	source_id: string;
	world?: string;
	/**
	 * `"complete"` when every family the request reads is complete; otherwise only those that are
	 * not. A family the request does not read (a place search and the definitions) is never listed.
	 */
	coverage: "complete" | ExplorationCoverageGroup[];
}
/**
 * Scalar display value admitted into exploration fields.
 */
export type ExplorationScalar = string | number | boolean | null;
/**
 * Admitted discovery row with optional scalar fields, context and relationship evidence; field
 * truncation is disclosed separately.
 */
export interface ExplorationItem {
	ref: ExplorationRef;
	label?: string;
	description?: string;
	fields?: Record<string, ExplorationScalar>;
	context?: ExplorationRef[];
	/** Graph occupants are reached through this admitted room, not a fabricated direct edge. */
	via?: ExplorationRef;
	/** All stored links collapsed into this object; the first is also in relationship. */
	relationships?: Array<{ kind: string; key: string; direction: "outbound" | "inbound" }>;
	relationship?: {
		kind: string;
		key: string;
		/** The item is the far end; `via`, when present, otherwise the requested ref is the other end. */
		direction: "outbound" | "inbound";
	};
	/** Fields cut by a preview or byte bound; sizes are raw code points of the admitted value. */
	truncated?: Array<{ field: string; shown_code_points: number; total_code_points: number }>;
}
/**
 * Distinguishes request usage errors, in-world failures and infrastructure failures in
 * discovery results.
 */
export type ExplorationErrorClass = "usage" | "in_world" | "infra";
/**
 * Bounded discovery response with source, completeness and explicit error evidence, plus
 * operation-specific summaries, items and navigation metadata.
 */
export interface ExplorationResult {
	shape: "exploration";
	operation: ExploreRequest["operation"];
	source: ExplorationResultSource;
	ok: boolean;
	/** Present exactly when `ok` is false. */
	status?: "not_found_in_scope" | "unavailable" | "stale_cursor";
	reason?: string;
	/**
	 * Bounded, single-line diagnosis from the source reader on an unavailable result.
	 * Ordinary live readers use fixed infrastructure diagnostics; publisher readers may give details.
	 */
	cause?: string;
	/** Only with `cause`: the one thing to change, written for the host that ran the call. */
	hint?: string;
	/** Set exactly when `ok` is false; authoritative over any exit code. */
	error_class?: ExplorationErrorClass;
	/** Static declared alternatives for unsupported fields/kinds, never derived from admitted row presence. */
	valid?: string[];
	/** Coverage of the request's reader families; never a function of inaccessible rows. */
	completeness: "complete" | "incomplete";
	/** Inventory of each collection. Exact totals are absent when coverage is incomplete; kind counts state their coverage. */
	summary?: Array<{
		collection: ExplorationCollection;
		unit?: "objects" | "rows";
		row_metadata?: { actor_rows: number; entity_rows: number; tag_memberships: number };
		/** Requested literal tags on admitted definitions or distinct objects; never inherited. */
		tag_counts?: Array<{ tag: string; count: number }>;
		/** Admitted/examined rows or objects, a lower bound when coverage is incomplete. */
		examined?: number;
		/** Authored tags on admitted definition rows or distinct admitted objects (per collection), bounded by limit (default twelve); never on places. */
		tag_facets?: { items: Array<{ tag: string; count: number }>; more: boolean };
		/**
		 * Definitions only, default summary (without --facets): the five most frequent
		 * authored definition tags that do not refine another admitted tag (dot parent),
		 * as content families. Lower bounds when the collection is incomplete.
		 */
		families?: { items: Array<{ tag: string; count: number }>; more: boolean };
		completeness: "complete" | "incomplete";
		total?: number;
		by_kind?: Array<{ kind: string; count: number; completeness?: "complete" | "incomplete" }>;
	}>;
	/**
	 * References only: the declared link families this answer read, from the static
	 * projection topology. `complete` is complete over these; other authored links are not read.
	 */
	links?: string[];
	/**
	 * Summary only: the bundles of admitted rows (plus authored file bundles without
	 * rows), in UTF-8 order, at most twenty. Counts are rows (places, definitions) or
	 * distinct objects (instances); lower bounds when `completeness` is incomplete.
	 * `title` comes only from an authored bundle row of a file source, never guessed.
	 */
	bundles?: {
		items: Array<{
			bundle: string;
			title?: string;
			places: number;
			definitions: number;
			objects: number;
		}>;
		/** Admitted rows without a bundle, so the per-bundle counts add up to the totals. */
		unbundled?: { places: number; definitions: number; objects: number };
		more: boolean;
		completeness: "complete" | "incomplete";
	};
	items: ExplorationItem[];
	/**
	 * `complete` means no further page exists. `total` counts the items paging would
	 * return under this snapshot, only for search/neighbors/references with complete coverage.
	 * A search page that is cut also offers, in `next`, the same request with `limit: 20`.
	 */
	page: {
		complete: boolean;
		/** Admitted rows in the declared read families before matching or paging; not raw server scan counts. */
		examined?: number;
		/** Matching admitted items across all pages; a lower bound, never an exact total. */
		matching?: number;
		/** Unrestricted text matches across all pages, with independent collection coverage. */
		by_collection?: Array<{
			collection: ExplorationCollection;
			count: number;
			completeness: "complete" | "incomplete";
		}>;
		next_cursor?: string;
		total?: {
			count: number;
			unit?: "objects";
			/** Matching representatives by kind across all pages; rows unless unit is objects. */
			by_kind?: Array<{ kind: string; count: number }>;
		};
	};
	/** At most four ready-to-run follow-ups built from this request and response; omitted when empty. */
	next?: ExploreRequest[];
	/** Reserved for unavailable, stale_cursor and incomplete coverage; omitted when empty. */
	recovery?: Array<{ tool: string; params: Record<string, unknown> }>;
}
