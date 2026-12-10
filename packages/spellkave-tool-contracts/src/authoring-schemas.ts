import { type Static, Type } from "typebox";
import { EXPLORE_PARAMS } from "./exploration";
import { declareTool } from "./declare-tool";

// Appended to the description of every AUTHOR tool whose live answer carries the
// connection attribution built by connectedAuthorAnswer in @spellkave/author-tools.
const CONNECTED_ANSWER_DESCRIPTION =
	" When connected, the answer includes reads_as_publisher and connected_identity. " +
	"reads_as_publisher is true when the authenticated identity matches the configured publisher; ordinary views remain caller-scoped. " +
	"Caller-scoped instance reads use current role grants and report source and coverage. " +
	"An unavailable reader needs an appropriate read grant or connection selection (`sk config view`). Export and entity prune require publisher closure.";

export const PLACE_SUBSTRATE_DEFAULT = "outdoor";

// Used only by spellkave_place.
// Tag grammar is checked by the shared manifest validator when the call is
// saved, not by the tool itself.
export const TAGS_PARAM = Type.Array(Type.String(), {
	description:
		"Instance tags, one entity_tag row per tag on every instance, e.g. ['aoe_blast.leader']; not entity-type " +
		"tags. Re-placing a key replaces its tags; to add tags to an already placed instance use spellkave_tag_entity. " +
		"A tag outside the tag grammar is reported as a diagnostic; a tag with a tag_capability_grant is listed " +
		"under `tag_capability_grants`.",
});

export const DOCS_PARAMS = Type.Object({
	query: Type.Optional(
		Type.String({
			description:
				"Free-text question about how to author something, e.g. 'how do I express object decay over time'. Matched (keyword/heading) against the packaged authoring corpus. Omit to list the bounded corpus index instead of querying it.",
		}),
	),
	doc: Type.Optional(
		Type.String({
			description:
				"Exact corpus id (a `rel` from the index or a hit, e.g. 'dm-oversight') — returns that ONE doc whole: its prose body, the worked-example walkthrough when the id has both halves, and the complete example manifest TOML when `has_example` is true. This is how you get something copyable rather than only readable. Mutually exclusive with `query`; takes precedence if both are set.",
		}),
	),
	section: Type.Optional(
		Type.String({
			description:
				"Optional heading text or anchor within `doc` — returns only that section's markdown instead of the full body. Unknown section fails (does not silently return the whole doc). Ignored without `doc`.",
		}),
	),
	outline: Type.Optional(
		Type.Boolean({
			description:
				"With `doc`, return title + summary + heading list only (no full body). Default for oversized docs when neither `section` nor `full` is set.",
		}),
	),
	full: Type.Optional(
		Type.Boolean({
			description:
				"With `doc`, force the complete body even when oversized (tool-reference, long references). Prefer `section` instead. Default false.",
		}),
	),
	doc_paths: Type.Optional(
		Type.Array(Type.String(), {
			description:
				"Optional corpus-id filter (substring match) restricting the search to specific packaged docs. Only applies with `query` set; can only narrow the corpus, never widen it.",
		}),
	),
	limit: Type.Optional(
		Type.Number({
			description: "Max number of doc slices to return when `query` is set (default 3).",
		}),
	),
});

declareTool({
	name: "spellkave_docs",
	label: "Modding Docs",
	description: "Orient on the packaged authoring corpus (DOCS-ONLY). Index (`shape: \"index\"`): id/title/kind/summary/has_example. Query (`shape: \"hits\"`): ranked summary+excerpt only (not full bodies). Doc (`shape: \"doc\"`): one id — oversized docs default to outline (headings); pass `section` for one heading or `full` for the entire body. Narrow hits with `doc_paths`; `limit` default 3. Reads ONLY the packaged corpus.",
	executionMode: "parallel",
	promptSnippet: "Query the packaged Spellkave authoring corpus or list its bounded index",
	promptGuidelines: [
		"Use spellkave_docs to pull the smallest relevant authoring-doc slice before guessing a manifest row or DSL form.",
		"spellkave_docs: index = summaries; query hits = summary+short excerpt only — never assume hit.body is the full doc.",
		"spellkave_docs: tool-reference defaults to a verb index; open one tool with sk docs tool-reference <name>. Other large docs default to outline + --section.",
		"spellkave_docs: start at onramp for AUTHOR + PLAYER tools.",
	],
	cli: {
		positionals: ["doc", "section"],
		examples: [
			{ command: "sk docs onramp", description: "open the start-here guide" },
			{
				command: "sk docs --query \"how do I author a spell?\"",
				description: "search by authoring question",
			},
			{
				command: "sk docs manifest-format",
				description: "open one exact reference",
			},
			{
				command: "sk docs --doc onramp --section \"AUTHOR path\"",
				description: "open one section of a doc",
			},
			{
				command: "sk docs --query has_item",
				description: "find a troubleshooting repair by symptom",
			},
			{
				command: "sk docs tool-reference",
				description: "AUTHOR verb index (name + label + summary)",
			},
			{
				command: "sk docs tool-reference spellkave_define_session",
				description: "one verb's full parameter reference",
			},
			{
				command: "sk docs --doc tool-reference --full",
				description: "force the complete tool-reference body",
			},
		],
	},
	roles: ["AUTHOR"],
	admission: {
		anyOf: [{ kind: "prefix", prefix: "frontier." }, { kind: "publisher" }],
		ports: [],
	},
	parameters: DOCS_PARAMS,
});

export const INEXPRESSIBLE_PARAMS = Type.Object({
	reason: Type.String({
		description:
			"Precisely why no documented row kind / DSL form can express this intent within the validator's surface.",
	}),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_declare_inexpressible",
	label: "Declare Inexpressible",
	description: "Declare that no documented row kind / DSL form can express this intent within the validator's surface — a runtime/schema gap surfaced through authoring. A well-justified 'I cannot express this' is a SUCCESSFUL finding, not a failure.",
	executionMode: "sequential",
	roles: ["AUTHOR"],
	admission: {
		anyOf: [{ kind: "prefix", prefix: "frontier." }, { kind: "publisher" }],
		ports: [],
	},
	parameters: INEXPRESSIBLE_PARAMS,
});

export const DOC_GAP_PARAMS = Type.Object({
	doc: Type.String({
		description: "Which corpus doc id you were working from, e.g. 'dsl-grammar'.",
	}),
	expected: Type.String({ description: "What the doc led you to expect." }),
	actual: Type.String({ description: "What the validator actually did — the discrepancy." }),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_note_doc_gap",
	label: "Note Doc Gap",
	description: "Record a discrepancy between what the modding docs implied and what the validator actually accepted. Does NOT end your run — keep authoring. Sharpens the docs shipped to other authors.",
	executionMode: "sequential",
	roles: ["AUTHOR"],
	admission: {
		anyOf: [{ kind: "prefix", prefix: "frontier." }, { kind: "publisher" }],
		ports: [],
	},
	parameters: DOC_GAP_PARAMS,
});

export const EXPORT_MANIFEST_PARAMS = Type.Object({
	bundle: Type.String({
		description: "bundle_id to reconstruct via r_export_manifest (ADR-0086).",
	}),
	actor: Type.Optional(
		Type.String({
			description:
				"entity_key of the hero to keep. When set, only that actor and what hangs off it remain.",
		}),
	),
	out: Type.Optional(Type.String({ description: "Write the rendered TOML to this file path." })),
	out_dir: Type.Optional(
		Type.String({
			description: "Write <slug>.toml into this directory (slug from --actor, else the bundle id).",
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_export",
	label: "Export Manifest",
	description: "Reconstruct a live bundle via r_export_manifest (ADR-0086 snapshot semantics, ADR-0149 publisher only) and write TOML. The caller must be the module publisher; any other caller is refused with AUTH-DIRECT-001. Optional actor= keeps only that entity and what hangs off it (containment, owned_by, equipment). Requires a live connection. Pass exactly one of out= or out_dir=." + CONNECTED_ANSWER_DESCRIPTION,
	executionMode: "sequential",
	promptSnippet: "Export a live bundle (optionally one actor) to TOML via r_export_manifest",
	promptGuidelines: [
		"spellkave_export: call with bundle= and out= (or out_dir=) after --live is wired.",
		"spellkave_export: pass actor= to keep only that hero and hanging items/tags/state.",
	],
	cli: {
		positionals: ["bundle"],
		examples: [
			{
				command: "sk --live export kavemouth --actor kavemouth/adventure/hero_1 --out hero.toml",
				description: "export the staged hero as a standalone TOML save",
			},
		],
	},
	roles: ["AUTHOR"],
	admission: {
		anyOf: [{ kind: "publisher" }],
		ports: ["exportManifest", "node"],
		inputModes: ["local"],
		limitations: ["Publisher whole-world export; unavailable on hosted user routes."],
	},
	parameters: EXPORT_MANIFEST_PARAMS,
});

export const GET_PARAMS = Type.Object({
	kind: Type.String({
		description:
			"Instance row kind: entities, actors, actor_spatial_locations, actor_capabilities, actor_equipment_slots, entity_containment, entity_tag, or object_state.",
	}),
	key: Type.Optional(
		Type.String({
			description:
				"Key field values joined with :: in schema natural- or storage-key order. Omit to list.",
		}),
	),
	bundle: Type.Optional(
		Type.String({ description: "bundle_id. Omit when the authored key is unique." }),
	),
	pattern: Type.Optional(
		Type.String({ description: "Substring filter on key fields for listings." }),
	),
	fields: Type.Optional(
		Type.Array(Type.String(), {
			description:
				"Listing columns. Omit for the compact preferred set. Key fields are always kept. Keyed get ignores this (whole row).",
		}),
	),
	limit: Type.Optional(Type.Integer({ minimum: 0, description: "Listing cap (default 50)." })),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_get",
	label: "Get",
	description: "Read running-world instance rows from the publisher HTTP SQL snapshot or a separate caller-scoped reader. Scoped reads support entities, actors, actor_spatial_locations, actor_capabilities, actor_equipment_slots, entity_containment, entity_tag and object_state with binding-held Hidden/Internal read authority. Answers include caller/world source epochs and complete, masked or incomplete coverage; inaccessible keys report not_found_in_scope. Does not read files or workspace scratch." + CONNECTED_ANSWER_DESCRIPTION,
	executionMode: "sequential",
	promptSnippet: "Read instance rows from the running world by kind and authored key",
	cli: {
		positionals: ["kind", "key"],
		examples: [
			{
				command: "sk get entities kavemouth/adventure/item/loft_chest_1",
				description: "read the loft chest by authored key",
			},
			{
				command: "sk get entities --bundle kavemouth",
				description: "list authored entities in the bundle",
			},
		],
	},
	roles: ["AUTHOR"],
	admission: {
		anyOf: [
			{ kind: "all", capabilities: ["frontier.read_hidden"] },
			{ kind: "all", capabilities: ["frontier.read_internal"] },
			{ kind: "publisher" },
		],
		ports: ["readInstance"],
		limitations: ["Only scoped comparable instance kinds; explicit incomplete coverage."],
	},
	parameters: GET_PARAMS,
});

export const DESCRIBE_PARAMS = Type.Object({
	key: Type.String({
		description: "Authored entity_key or numeric id of an authored entity.",
	}),
	bundle: Type.Optional(Type.String({ description: "bundle_id when the key is not unique." })),
	limit: Type.Optional(
		Type.Integer({ minimum: 0, description: "Belonging-list cap (default 50)." }),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_describe",
	label: "Describe",
	description: "Read one admitted authored entity, its place or containment chain and admitted containment, ownership and equipment. Publisher closure and caller-scoped reads use separate sources. Scoped relationships require both endpoints; an outside endpoint is marked outside_scope without its identity or label. Answers carry source and coverage information." + CONNECTED_ANSWER_DESCRIPTION,
	executionMode: "sequential",
	promptSnippet: "Describe one placed authored entity and what belongs to it",
	cli: {
		positionals: ["key"],
		examples: [
			{
				command: "sk describe kavemouth/adventure/item/loft_chest_1",
				description: "describe the loft chest and its contents",
			},
		],
	},
	roles: ["AUTHOR"],
	admission: {
		anyOf: [
			{ kind: "all", capabilities: ["frontier.read_hidden"] },
			{ kind: "all", capabilities: ["frontier.read_internal"] },
			{ kind: "publisher" },
		],
		ports: ["readInstance"],
		limitations: ["Only scoped comparable instance kinds; explicit incomplete coverage."],
	},
	parameters: DESCRIBE_PARAMS,
});

export const CAN_I_PARAMS = Type.Object({
	action: Type.String({ description: "The action id." }),
	as: Type.String({
		description: "The body the question is about, as its authored entity key or its entity id.",
	}),
	target: Type.Union(
		[
			Type.String({ description: "An authored entity key, entity id, or world." }),
			Type.Object({
				kind: Type.Union([
					Type.Literal("entity"),
					Type.Literal("place_node"),
					Type.Literal("place_edge"),
					Type.Literal("location"),
					Type.Literal("world"),
				]),
				id: Type.Optional(Type.String()),
			}, { additionalProperties: false }),
		],
		{
			description: "The target of the attempt, as an authored key, entity id, or target reference.",
		},
	),
	args: Type.Optional(
		Type.Record(Type.String(), Type.Unknown(), {
			description:
				"Literal manipulation arguments for the probe. Supply the same selected items and either fresh expected_participants or participant_context as the intended dispatch; can-i does not compose a participant context.",
		}),
	),
	expect: Type.Optional(
		Type.Union([Type.Literal("admitted"), Type.Literal("refused")], {
			description: "Closed-door expectation. A differing answer is a rejection.",
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_can_i",
	label: "Can I",
	description: "Ask a running world whether one body may perform one action on one target now, and which admission check decides. Calls the world's probe. Does not evaluate a predicate, select a template, or perform the act. admitted and disclosed are reported side by side. A refused caller result carries refusal_code; this distinguishes a broken seat pin from missing manifest authority." + CONNECTED_ANSWER_DESCRIPTION,
	executionMode: "sequential",
	promptSnippet: "Ask the world whether this actor may perform this action, and which check decides",
	cli: {
		positionals: ["action", "as", "target"],
		examples: [
			{
				command: "sk can-i core/cast_mark --as core/hero --target core/mark",
				description: "ask whether the hero may cast mark",
			},
			{
				command: "sk can-i core/cast_mark --as core/bystander --target core/mark --expect refused",
				description: "closed-door: expect a refusal",
			},
		],
	},
	roles: ["AUTHOR"],
	admission: {
		anyOf: [{ kind: "prefix", prefix: "frontier." }, { kind: "publisher" }],
		ports: ["canI"],
	},
	parameters: CAN_I_PARAMS,
});

export const DIFF_MANIFEST_PARAMS = Type.Object({
	left: Type.String({
		description: "Reference manifest TOML (only-left rows are gaps).",
	}),
	right: Type.String({
		description: "Compared manifest TOML (only-right rows are snapshot/play).",
	}),
	ignore_fields: Type.Optional(
		Type.String({
			description:
				"Comma-separated extra field names to ignore on every kind (merged with the default snapshot/enrichment list).",
		}),
	),
	kinds: Type.Optional(
		Type.String({
			description: "Comma-separated row kinds to compare (default: every array-valued kind).",
		}),
	),
	only: Type.Optional(
		Type.Union([Type.Literal("gaps"), Type.Literal("snapshot"), Type.Literal("changed")], {
			description:
				"Restrict the report: gaps = only-left, snapshot = only-right, changed = same key with field diffs.",
		}),
	),
	map_key: Type.Optional(
		Type.Array(Type.String(), {
			description:
				"Repeatable from=to key-prefix maps (sk-0m4.54). Rewrites entity/actor keys and every string field that is or embeds that key before compare, so an export keyed candidate_1 can match a reference keyed hero_1.",
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_diff",
	label: "Diff Manifests",
	description: "Compare two manifest TOML files semantically: rows matched by natural/composite identity, line order ignored. only-left = gaps (in the reference, missing from the export); only-right = snapshot/play; changed = same key, field-level diffs. Offline. Default ignore list drops snapshot/enrichment noise (elevation_class, visibility, expires_at_tick, place_node_id on entities/locations, object_state.bundle_id, value_bool beside value_int/value_text). Repeatable --map-key from=to rewrites entity/actor key prefixes (and fields that carry them) before compare.",
	executionMode: "parallel",
	promptSnippet: "Diff two manifest TOML files by row identity (order-insensitive)",
	promptGuidelines: [
		"spellkave_diff: pass two TOML paths; left is the reference (gaps), right is the export (snapshot/play).",
		"spellkave_diff: a non-empty report is information, not failure — do not retry or treat it as invalid.",
		"spellkave_diff: --map-key from=to (repeatable) rewrites entity/actor keys and reference fields before compare.",
	],
	cli: {
		positionals: ["left", "right"],
		examples: [
			{
				command: "sk diff packages/spellkave-adventure-kavemouth/fixtures/reference/renn.toml packages/spellkave-srd-cc/saves/<name>/kavemouth-adventure-candidate_1.toml --map-key kavemouth/adventure/candidate_1=kavemouth/adventure/hero_1",
				description: "compare a created candidate export to Renn without key-prefix noise",
			},
		],
	},
	roles: ["AUTHOR"],
	admission: {
		anyOf: [{ kind: "prefix", prefix: "frontier." }, { kind: "publisher" }],
		ports: ["node"],
	},
	parameters: DIFF_MANIFEST_PARAMS,
});

const APPLYSET_DIR = Type.String({
	description:
		"The applyset root: a directory holding manifest.toml, or the root manifest file itself. " +
		"Its includes are read too; only the root's own rows are compared and sent.",
});

const APPLYSET_DEPS = Type.Optional(
	Type.Array(Type.String(), {
		description:
			"Repeatable dependency root manifests (or their directories), loaded for validation only and never sent.",
	}),
);

export const PORTABLE_SOURCE_PARAMS = Type.Object(
	{
		root_path: Type.String({
			description:
				"Stable logical relative root name recorded in applyset provenance; never a server file path.",
		}),
		root_toml: Type.String(),
		fragments: Type.Array(
			Type.Object({ path: Type.String(), toml: Type.String() }, { additionalProperties: false }),
		),
	},
	{ additionalProperties: false },
);

export const APPLYSET_DIFF_PARAMS = Type.Object({
	dir: Type.Optional(APPLYSET_DIR),
	source: Type.Optional(PORTABLE_SOURCE_PARAMS),
	dep: APPLYSET_DEPS,
	prune: Type.Optional(
		Type.Boolean({
			description:
				"Preview an apply with pruning: inspect world-added rows on each removed entity, without writing. Requires publisher closure to inspect entity contents; an unreadable candidate is reported as a refusal. Off by default.",
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_applyset_diff",
	label: "Diff Applyset",
	description: "Compare an applyset root (its manifest.toml and includes) with what the world remembers applying from it (the applyset memory, ADR-0145), like kubectl diff. Every row is create (not applied yet), configure (applied with other content), move (same content, other file), prune (applied before, in no file now) or unchanged. Rows the world holds but this applyset never applied are left alone. Publisher export or complete caller-scoped instance projections supply live comparison. Rows whose live value differs from the files carry a drift warning (information only); incomplete, masked, unsupported or unavailable observations are explicit. With prune=true, previews world-added rows on each entity candidate; unreadable contents are refused explicitly, and entity-content inspection requires publisher closure. Sends nothing. Requires a live connection." + CONNECTED_ANSWER_DESCRIPTION,
	executionMode: "sequential",
	promptSnippet: "Show what sk apply would change: files vs the world's applyset memory",
	promptGuidelines: [
		"spellkave_applyset_diff: pass dir= the applyset root (the directory with manifest.toml); it needs a live connection.",
		"spellkave_applyset_diff: differences are information, not failure; a drift warning never changes what spellkave_applyset_apply sends.",
	],
	cli: {
		positionals: ["dir"],
		examples: [
			{
				command: "sk diff -k ./rules/manifest.toml",
				description: "show what sk apply would send to the current context's world",
			},
		],
	},
	roles: ["AUTHOR"],
	admission: {
		anyOf: [
			{ kind: "all", capabilities: ["frontier.apply_manifest"] },
			{ kind: "publisher" },
			{ kind: "prefix", prefix: "frontier.bind." },
			{ kind: "role-capabilities" },
			{ kind: "all", capabilities: ["frontier.escalate"] },
		],
		ports: ["applyset"],
		inputModes: ["source", "local dir"],
		limitations: [
			"Scoped prospective writes require complete comparison; entity prune requires publisher closure.",
		],
		argumentGates: [
			"Binding-only payloads retain D-6 server admission; mixed writes require readable prospective state.",
			"Role widening still checks all-contained capabilities or frontier.escalate on the server; unsupported comparison kinds refuse.",
		],
	},
	parameters: APPLYSET_DIFF_PARAMS,
});

export const APPLYSET_APPLY_PARAMS = Type.Object({
	dir: Type.Optional(APPLYSET_DIR),
	source: Type.Optional(PORTABLE_SOURCE_PARAMS),
	dep: APPLYSET_DEPS,
	prune: Type.Optional(
		Type.Boolean({
			description:
				"Also retract rows the applyset applied before and the files no longer name. Retracting an entity covers its authored containment, state, resource bound, equipment (the wearer side), actor, position, identity, and capability rows (those kinds cannot be removed alone); tag rows stay. Pruning an equipped item together with its slot row while the wearer stays is refused. A containment row the files replace with another containment for the same contained entity needs no retraction. Retracting an entity on which the world holds rows beyond what the files put there, or any entity prune when those rows cannot be read, is refused unless --force. Off by default.",
		}),
	),
	dry_run: Type.Optional(
		Type.Boolean({
			description: "Compute and report the difference; send nothing (same as diff).",
		}),
	),
	force: Type.Optional(
		Type.Boolean({
			description:
				"Let the files win over observed world changes, let this root take over an applyset name recorded under another root path, and retract an entity with world-added rows or unreadable prune contents. The answer reports the meanings used as a force_used list containing world_changed, root_takeover, and/or world_added_rows.",
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_applyset_apply",
	label: "Apply Applyset",
	description: "Apply an applyset root to the world like kubectl apply: compute the same difference as spellkave_applyset_diff, send only the create and configure rows (and, with prune, retractions for rows the files no longer name) in one r_apply_bundle call with the changed part lists and the memory generation it read, and wait for the seal. Refuses before sending when a changed row cannot be updated by a delta or the validator rejects the built root plus retractions. A concurrent apply (stale generation), another root path owning the name (without force) or a world without apply authority is refused by the world. Scoped ordinary writes need a fresh complete comparable observation and a known baseline, or complete authorized Bundle absence for a new row. Force overrides known conflicts only; it cannot supply missing read coverage. Scoped entity-prune and whole-world export require publisher closure. Binding-only deltas retain their separate authority lane; mixed unchecked rows refuse. Comparison remains optimistic against later world changes. Requires a live connection." + CONNECTED_ANSWER_DESCRIPTION,
	executionMode: "sequential",
	promptSnippet: "Apply only the difference between an applyset root and the world",
	promptGuidelines: [
		"spellkave_applyset_apply: pass dir= the applyset root; it sends only changed rows and waits for the seal.",
		"spellkave_applyset_apply: rows the files dropped stay on the world unless prune=true; run spellkave_applyset_diff first to see them.",
		"spellkave_applyset_apply: a stale-generation refusal (MF-APPLY-030) means another apply landed first: diff again, then apply.",
	],
	cli: {
		positionals: ["dir"],
		examples: [
			{
				command: "sk apply -k ./rules/manifest.toml",
				description: "send the changed rows of the SRD root to the current context's world",
			},
		],
	},
	roles: ["AUTHOR"],
	admission: {
		anyOf: [
			{ kind: "all", capabilities: ["frontier.apply_manifest"] },
			{ kind: "publisher" },
			{ kind: "prefix", prefix: "frontier.bind." },
			{ kind: "role-capabilities" },
			{ kind: "all", capabilities: ["frontier.escalate"] },
		],
		ports: ["applyset"],
		inputModes: ["source", "local dir"],
		limitations: [
			"Scoped prospective writes require complete comparison; entity prune requires publisher closure.",
		],
		argumentGates: [
			"Binding-only payloads retain D-6 server admission; mixed writes require readable prospective state.",
			"Role widening still checks all-contained capabilities or frontier.escalate on the server; unsupported comparison kinds refuse.",
		],
	},
	parameters: APPLYSET_APPLY_PARAMS,
});

export const APPLY_MANIFEST_DELTA_PARAMS = Type.Object({
	toml: Type.Optional(
		Type.String({
			description:
				"Optional escape hatch: a full manifest-delta TOML string to flush. " +
				"Omit to commit the active workspace scratch (workspace.readToml) — the normal " +
				"transaction end after write verbs. Pass only when applying an external/ad-hoc delta " +
				"that is not the scratch pad.",
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_apply_manifest_delta",
	label: "Apply Manifest Delta",
	description: "Commit/flush authored rows to the ACTIVE connection-level target (#1968 'connection-level target' decision): default (no params) reads the workspace scratch and flushes it — the transaction end after write verbs (author_place/spawn/define_*). Optional `toml` is an escape hatch for an external delta string. `live` dispatches through r_apply_manifest_delta (upsert semantics, ADR-0085); `local` renders/merges into the target folder's manifest.toml. Falls back to the legacy `context.applyDelta` live port when no `target` is wired (back-compat). Requires EITHER to be wired — throws if neither is (offline authoring with no target has no flush destination). A live apply waits for a subscribed outcome: a new digest seal (ok) or a manifest_apply_outcome row (MF-APPLY code). A mid-segment commit error rolls the world back but may publish no failure row; the waiter then hits the scheduler watchdog, not a short poll." + CONNECTED_ANSWER_DESCRIPTION,
	executionMode: "sequential",
	promptSnippet: "Commit the workspace scratch (or an optional toml escape hatch) to the active live/local authoring target",
	promptGuidelines: [
		"After write verbs have built the scratch you want live, call spellkave_apply_manifest_delta with NO args to commit that scratch — do not re-read or paste the TOML.",
		"spellkave_apply_manifest_delta: pass `toml` only for an external/ad-hoc delta that is not the workspace scratch.",
		"spellkave_apply_manifest_delta: requires an active connection-level target or legacy applyDelta port.",
		"spellkave_apply_manifest_delta: live apply blocks until a digest seal or a failure outcome is pushed; ok means sealed, not merely enqueued.",
		"spellkave_apply_manifest_delta: a mid-write drain crash rolls the world back (one transaction) but may not push a failure row — a long watchdog then means no outcome, not still applying.",
	],
	roles: ["AUTHOR"],
	admission: {
		anyOf: [
			{ kind: "all", capabilities: ["frontier.apply_manifest"] },
			{ kind: "publisher" },
			{ kind: "prefix", prefix: "frontier.bind." },
			{ kind: "role-capabilities" },
			{ kind: "all", capabilities: ["frontier.escalate"] },
		],
		ports: ["applyDelta"],
		inputModes: ["inline TOML", "workspace"],
		limitations: ["Scoped prospective-write preflight; binding-only D-6 lane remains separate."],
		argumentGates: [
			"Binding-only payloads retain D-6 server admission; mixed writes require readable prospective state.",
			"Role widening still checks all-contained capabilities or frontier.escalate on the server; unsupported comparison kinds refuse.",
		],
	},
	parameters: APPLY_MANIFEST_DELTA_PARAMS,
});

export const QUERY_PARAMS = Type.Object({
	explore: Type.Optional(EXPLORE_PARAMS),
	kind: Type.Optional(
		Type.String({
			description:
				"A manifest row-kind name (a ROW_KIND_NATURAL_KEY key — e.g. 'capability_definitions', " +
				"'affordance_templates', 'action_definitions', 'outcome_templates', 'entity_definitions', " +
				"'area_shape_definitions', 'resource_definitions'), the SAME vocabulary spellkave_write_rows " +
				"and every define_* verb already use — not a closed enum. Also accepts a `*_tag` satellite kind " +
				"(e.g. 'resource_definition_tag', 'capability_definition_tag') — these have a TWO-field composite " +
				"key (parent id + tag) instead of a single natural key; see `schema: true` for the field order. " +
				"Omit for a workspace/target summary (bundle ids + a row-kind -> count map) instead of listing " +
				"one kind.",
		}),
	),
	id: Type.Optional(
		Type.String({
			description:
				"An exact natural-key value within `kind` — returns the complete authored row (detail shape), " +
				"its source, and (by default) its refs. For a composite-keyed `*_tag` satellite kind, this is its " +
				"ordered key fields' values joined by '::' (e.g. 'srd/wis::ability_score' for " +
				"resource_definition_tag's `{resource_definition_id, tag}` — get the exact ids from a `kind`-only " +
				"list call first). Mutually exclusive with `pattern`; requires `kind`.",
		}),
	),
	pattern: Type.Optional(
		Type.String({
			description:
				"A substring filter on `kind`'s ids (its natural-key value, or its '::'-joined composite-key " +
				"value for a `*_tag` satellite kind) — returns a filtered list instead of the full catalog. " +
				"Mutually exclusive with `id`; requires `kind`.",
		}),
	),
	bundle: Type.Optional(
		Type.String({
			description: "Restrict to rows stamped with this bundle_id (summary/list shapes only).",
		}),
	),
	fields: Type.Optional(
		Type.Union(
			[Type.Literal("preferred"), Type.Array(Type.String({ minLength: 1 }), { minItems: 1 })],
			{
				description:
					"List shape only (`kind` without `id`; ignored for detail/summary/schema). " +
					"Default (omit): token-safe catalog — each item is only `{ id, bundle_id? }`. " +
					"`preferred`: project a small kind-specific field set (e.g. entities → name, " +
					"place_node_id, kind, entity_def_id) so one list call can answer who-is-where " +
					"without N detail round-trips. Explicit string[]: project exactly those column " +
					"names from each row (unknown/missing names omitted; nested values skipped). " +
					"`id` is always present; `bundle_id` is included when the row has it.",
			},
		),
	),
	refs: Type.Optional(
		Type.Union([Type.Literal("none"), Type.Literal("outbound"), Type.Literal("both")], {
			description:
				"Detail shape only (`kind`+`id`; ignored otherwise). 'outbound': fields on this row pointing " +
				"elsewhere (already-computed string-ref heuristic). 'both' additionally computes inbound_refs — " +
				"every OTHER row anywhere in the resolved source whose own outbound ref points AT this row, " +
				"grouped by referencing kind — so a caller traverses a chain (e.g. capability -> affordance -> " +
				"action -> outcome) by re-calling spellkave_query with a ref's own {kind, id}, no separate " +
				"traversal tool needed. Default: 'both' when `id` is set.",
		}),
	),
	target: Type.Optional(
		Type.Union([Type.Literal("workspace"), Type.Literal("local"), Type.Literal("live")], {
			description:
				"#1968 connection-level target override (READ-only — no write verb offers this): 'workspace' " +
				"reads ONLY the workspace scratch manifest, ignoring any connection-level target/live db this call " +
				"would otherwise consult. 'local' reads ONLY the active local folder target — errors if none is " +
				"configured. 'live' reads ONLY the active live target (or the legacy live db when no target is " +
				"wired at all) — errors if neither is available. Omit for the default union: workspace + whatever " +
				"is configured (result.source says which).",
		}),
	),
	schema: Type.Optional(
		Type.Boolean({
			description:
				"Ask what a row of `kind` may CONTAIN instead of which rows exist (#1983): with `kind`, that " +
				"row kind's required fields, field types, and natural/composite key; without `kind`, the " +
				"row-kind vocabulary itself (every kind the manifest schema defines, flagged for whether this " +
				"tool can also list its rows). Schema covers all 79 manifest row kinds — a superset of the ~53 " +
				"`id`/`pattern` can address: the 40 with a single-column natural key, plus the `*_tag` satellite " +
				"kinds and `tag_capability_grant` with a two-field composite key (finding #9; sk-bwd). Ignores " +
				"`id`/`pattern`/`bundle`/`target`: a " +
				"row kind's shape is the same everywhere, so no source is consulted.",
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_query",
	label: "Query Manifest / Definitions",
	description: "Read the authored world — merges the former spellkave_manifest_inspect + spellkave_lookup, plus the #1968 definition-lookup gap's missing single-row detail/ref-traversal capability, into ONE tool. Dispatch is inferred from which fields you pass (no mode flag): omit `kind` for a workspace/target summary (bundle ids + row-kind -> count map); pass `kind` alone (or with `pattern`) for a bounded catalog list (default ids-only; add fields:'preferred' or fields:[col,…] to project extra scalars — e.g. entities preferred yields name+place_node_id for who-is-where in one call); pass `kind` + `id` for the complete authored row, its source, and (by default) its outbound/inbound refs — chase a ref by re-calling this tool with its own {kind, id} (e.g. a capability -> its affordance_templates -> their action_definitions -> outcome_templates). Sources, in order: the workspace scratch manifest, plus the active connection-level `target` when wired, or the legacy live `context.db` when no target is configured (result.source says which). Offline with neither, this is workspace-only. `target` overrides the source for THIS call only (read-only — write verbs offer no such override).",
	executionMode: "parallel",
	promptSnippet: "Inspect authored/live rows and definitions by kind and id, or list what exists",
	promptGuidelines: [
		"Use spellkave_query before spellkave_write_rows or a define_* verb to confirm an id doesn't already exist, or to check whether a referenced niche_id/capability_id/entity_def is already authored.",
		"Call spellkave_query with kind+id to fetch one row's full detail and inbound/outbound references — chase a reference by re-calling spellkave_query with the ref's own {kind, id}.",
		"Place graph + who-is-where: spellkave_map_graph, then spellkave_query kind=entities fields=preferred (group by place_node_id). Default list is ids-only — request fields when you need columns. Deeper playbook: spellkave_docs doc=place-graph-occupancy (only if needed).",
	],
	roles: ["AUTHOR"],
	admission: {
		anyOf: [{ kind: "prefix", prefix: "frontier." }, { kind: "publisher" }],
		ports: [],
	},
	parameters: QUERY_PARAMS,
});

export const MAP_GRAPH_PARAMS = Type.Object({
	graph: Type.Optional(
		Type.String({
			description:
				"Optional place_graph_id filter — when set, draw that graph (any substrate). " +
				"Omit to compose every outdoor positioned graph (world map).",
		}),
	),
	slice: Type.Optional(
		Type.Union(
			[
				Type.Literal("elevation_band"),
				Type.Literal("all_floors_offset"),
				Type.Literal("topology_only"),
				Type.Literal("metric"),
				Type.Literal("h3_world"),
			],
			{
				description:
					"How to project multi-floor / unpositioned graphs: elevation_band (one floor), " +
					"all_floors_offset (floors side-by-side), topology_only (adjacency layout), metric (all z in one plane), " +
					"h3_world (outdoor multi-graph from cell_res10 — same plane idea as web WorldMapView). " +
					"Omit for auto (indoor multi-z → elevation_band at z=0; outdoor compose uses h3 when cells present).",
			},
		),
	),
	z: Type.Optional(
		Type.Number({
			description: "Elevation for slice=elevation_band (default 0). Matches pose_elevation.",
		}),
	),
	z_tolerance: Type.Optional(
		Type.Number({
			description: "Half-width of elevation_band in elevation units (default 0.5).",
		}),
	),
	lod: Type.Optional(
		Type.Union([Type.Literal("structure"), Type.Literal("furnished")], {
			description:
				"structure = rooms/routes only (no occupancy badges); furnished = + actor counts (default).",
		}),
	),
	output_type: Type.Optional(
		Type.Union(
			[
				Type.Literal("utf8"),
				Type.Literal("ascii"),
				Type.Literal("braille"),
				Type.Literal("inventory"),
				Type.Literal("svg"),
				Type.Literal("jpg"),
			],
			{
				description:
					"Which single artifact to render — the engine computes ONLY this one (bead sk-due: " +
					"the old `terminal` param picked the text body while the engine rendered svg + " +
					"utf8 + ascii + braille + inventory regardless, every call). 'svg' (default) — this " +
					"tool's own interactive picture-first use case: the raw SVG in details.svg plus an " +
					"ImageContent PNG for hosts that render tool images (Pi TUI / Ghostty Kitty). " +
					"'utf8'/'ascii'/'braille' return that text variant in the like-named details field " +
					"instead (no image). 'inventory' skips the graph picture entirely, details.inventory " +
					"only. 'jpg' writes a backdrop-composed JPEG to output_dir/output_name and returns " +
					"its path as details.jpg_path — no svg/ascii/utf8/braille text in the response.",
			},
		),
	),
	output_dir: Type.Optional(
		Type.String({
			minLength: 1,
			description:
				"output_type='jpg' only; ignored otherwise. Directory to write the map-art JPEG into " +
				"— absolute, or RELATIVE to the host process's own cwd. Optional: omit for a fresh " +
				"temp directory (mkdtemp). Resolves this graph's authored [[map_layers]] backdrop " +
				"(unmasked — same drawn-in-full contract every backdrop render in this package " +
				"follows), rasterizes via resvg then encodes JPEG in-process, skipping the rewrite " +
				"when an unchanged render already sits there (deterministic churn guard).",
		}),
	),
	output_name: Type.Optional(
		Type.String({
			minLength: 1,
			description:
				"output_type='jpg' only; ignored otherwise. Base filename (no extension) for the JPEG " +
				"written under output_dir. Optional: omit for a name derived from graph, or 'map' when " +
				"graph itself is also omitted (a world-compose call).",
		}),
	),
	target: Type.Optional(
		Type.Union([Type.Literal("workspace"), Type.Literal("local"), Type.Literal("live")], {
			description:
				"Same read-only source override as spellkave_query (`workspace` | `local` | `live`). Omit for the default workspace+configured-target union.",
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_map_graph",
	label: "Map Graph",
	description: "Render the authored place-graph as the shared spatial-graph view. Sources rows only through the same workspace/target/live resolution as spellkave_query (place_graphs, place_nodes, place_edges, actor_spatial_locations). output_type picks the ONE artifact computed and returned: 'svg' (default) — this tool's picture-first interactive use case: the raw SVG in details.svg plus an ImageContent PNG for hosts that render tool images (Pi TUI / Ghostty Kitty). 'utf8'/'ascii'/'braille' return that text variant in the like-named details field instead (no image). 'inventory' skips the graph picture entirely, details.inventory only. 'jpg' writes a backdrop-composed JPEG to output_dir/output_name and returns its path as details.jpg_path — no svg/ascii/utf8/braille text in the response.",
	executionMode: "parallel",
	promptSnippet: "Draw the place-graph from existing query sources",
	promptGuidelines: [
		"Prefer spellkave_map_graph when you need a picture of place connectivity; badges are occupancy counts only.",
		"Indoor/multi-floor: pass graph= and slice=elevation_band with z= (default auto z=0), or slice=all_floors_offset for side-by-side floors; topology_only when nodes lack positions.",
		"Place graph + people: after spellkave_map_graph, call spellkave_query kind=entities fields=preferred and group by place_node_id (usually two calls). Optional third: place_nodes fields=preferred for labels.",
		"Pass graph=<place_graph_id> to draw one graph; omit to compose every outdoor positioned graph (H3 plane when cell_res10 present). Deeper playbook only if needed: spellkave_docs doc=place-graph-occupancy.",
		"Outdoor world: omit graph (or slice=h3_world) so CLI/agent map_graph matches web outdoor H3 placement methodology.",
		"output_type=jpg to save a map-art file instead of an inline picture; utf8/ascii/braille/inventory are cheaper text-only reads when you don't need a picture at all.",
	],
	roles: ["AUTHOR"],
	admission: {
		anyOf: [{ kind: "prefix", prefix: "frontier." }, { kind: "publisher" }],
		ports: ["node"],
	},
	parameters: MAP_GRAPH_PARAMS,
});

export const PLACE_NODE_PARAMS = Type.Object({
	id: Type.String({
		description:
			"Fully-qualified place-node id '<place_graph_id>/<local_id>' (e.g. 'aoe_blast/arena/center'). " +
			"PoC boundary: bare local ids are not supported.",
	}),
	name: Type.Optional(
		Type.String({ description: "display_name; defaults to a title-cased local id." }),
	),
	x: Type.Optional(
		Type.Integer({
			description:
				"Optional metric graph-local pos_x (integer graph units). When any node omits x/y, " +
				"author_place auto-layouts all nodes on a circle (n>=3) or a line (n=1..2).",
		}),
	),
	y: Type.Optional(
		Type.Integer({
			description: "Optional metric graph-local pos_y (integer graph units). See `x`.",
		}),
	),
	elevation: Type.Optional(
		Type.Number({
			description:
				"Optional graph-local pose_elevation (metres-ish via graph metres_per_unit). Use for floors/cellars " +
				"(e.g. 0 ground, -3 cellar). Omit for 0 with pose_elevation_present=true.",
		}),
	),
	description: Type.Optional(
		Type.String({
			description:
				"Sets THIS node's own `place_nodes.description` column (T5 follow-up, #1968 pattern: a " +
				"first-class field, never a metadata_attachments detour — same shape as the top-level " +
				"`description` param below, which sets the GRAPH's own description instead). Read by " +
				"movement-observation tools (e.g. spellkave_move) as the arrival prose for THIS node; " +
				"falls back to the graph's own description only on a graph-crossing move when omitted.",
		}),
	),
	extent_shape_id: Type.Optional(
		Type.String({
			description:
				"place_nodes.extent_shape_id (place-node-extent D-2, sk-71u): an explicit spatial extent " +
				"for THIS node — one of the KNOWN_AREA_SHAPE_IDS kernel shapes (e.g. 'core/area/sphere', " +
				"'core/area/cube'). Overrides the bundle's own default_extent_shape_id (spellkave_define_bundle) " +
				"for this node only. Pair with `extent_params_json`; omit both to fall back to the bundle default.",
		}),
	),
	extent_params_json: Type.Optional(
		Type.String({
			description:
				"place_nodes.extent_params_json — the params_json paired with `extent_shape_id` (e.g. " +
				"'{\"radius_m\": 2.5}' for core/area/sphere). Only meaningful alongside `extent_shape_id`.",
		}),
	),
}, { additionalProperties: false });

export const AUTHOR_PLACE_PARAMS = Type.Object({
	bundle: Type.Optional(
		Type.String({
			description:
				"bundle_id stamped on every generated row. Omit to fall back to `context.defaultBundle` (#1968 smart default).",
		}),
	),
	substrate: Type.Optional(
		Type.String({
			description:
				"substrate_id for the graph and every node (core: outdoor | indoor | tactical). " +
				`Default '${PLACE_SUBSTRATE_DEFAULT}'. Houses/interiors should use 'indoor'.`,
		}),
	),
	parent_graph_id: Type.Optional(
		Type.String({
			description:
				"Composition parent place_graph_id (ADR-0029 / Item 25). Empty/omit = root. " +
				"Nested outdoor graphs project into the parent frame on the world map.",
		}),
	),
	origin_cell_res10: Type.Optional(
		Type.String({
			description:
				"Root outdoor H3 res10 anchor as decimal u64 string. Only composition roots should set this; " +
				"res7/res4 parents are derived. Nested graphs omit (origin stays 0).",
		}),
	),
	bearing: Type.Optional(
		Type.Number({
			description:
				"Clockwise rotation degrees relative to parent/world frame (ADR-0029). Default 0.",
		}),
	),
	metres_per_unit: Type.Optional(
		Type.Number({
			exclusiveMinimum: 0,
			description: "Graph unit → metres (ADR-0029). Default 1. Outdoor world maps often use >1.",
		}),
	),
	display_name: Type.Optional(
		Type.String({ description: "place_graph display_name; default title-cased graph local id." }),
	),
	nodes: Type.Array(PLACE_NODE_PARAMS, {
		description:
			"One or more place nodes. Every id must share ONE common parent path (one place_graph per call — a " +
			"PoC boundary); the FIRST node becomes the place_graph's anchor_node_id.",
	}),
	// Use min/maxItems array (not Type.Tuple): TypeBox tuples emit draft-04
	// `items: [schema, schema]`, which xAI/OpenAI tool schema validation rejects.
	edges: Type.Array(Type.Array(Type.String(), { minItems: 2, maxItems: 2 }), {
		description:
			"[from_node_id, to_node_id] pairs; both ends must be in `nodes`. Pass [] for disconnected nodes " +
			"(e.g. two same-radius cells with no traversal edge between them, as the worked example does).",
	}),
	description: Type.Optional(
		Type.String({
			description:
				"Sets the generated place_graph's own `description` column (#1968 — a first-class, never " +
				"load-bearing authoring field, not a metadata_attachments row).",
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_author_place",
	label: "Author Place (verb PoC)",
	description: "PoC (#1968): author ONE place_graph + its place_nodes (+ optional place_edges) in a single call, wrapping the existing patchManifest place ops. Self-scaffolds the `[[bundles]]` header if `bundle` has none yet (FIX②b). Nodes get metric positions (explicit x/y or auto circle/line) and optional elevation. substrate defaults to outdoor; pass substrate:'indoor' for buildings. PoC boundary: one place_graph per call. map_graph draws outdoor world-compose by default; pass graph=<id> to draw an indoor plan. Top-level `description` sets the GRAPH's own description; each `nodes[].description` sets that ONE node's own arrival prose instead (T5 follow-up) — author both when a node deserves its own sensory detail beyond the graph-level blurb.",
	executionMode: "sequential",
	promptSnippet: "Author one place_graph with nodes and edges (outdoor or indoor)",
	promptGuidelines: [
		"Use spellkave_author_place for topology (nodes+edges); pass nodes[].x/y for layout or omit for auto circle; nodes[].elevation for floors.",
		"Houses/interiors: substrate:'indoor'. Outdoor regions: omit or substrate:'outdoor'.",
		"Author nodes[].description for a node's own 1-2 sentence arrival prose; it wins over the graph-level description on that node's own moves.",
		"After authoring, spellkave_map_graph shows the picture (pass graph= for indoor); for live worlds call spellkave_apply_manifest_delta with no args to commit the scratch.",
		"Deeper spatial playbook: spellkave_docs doc=place-graph-occupancy (read path) or spatial-minimal-cell (row shape).",
	],
	roles: ["AUTHOR"],
	admission: {
		anyOf: [
			{ kind: "all", capabilities: ["frontier.apply_manifest"] },
			{ kind: "publisher" },
		],
		ports: [],
	},
	parameters: AUTHOR_PLACE_PARAMS,
});

export const RESOURCE_SEED_PARAMS = Type.Object({
	resource: Type.String({
		description:
			"resource_definition_id (or other object_state state_id) to seed, e.g. 'aoe_blast/hp'.",
	}),
	value: Type.Integer({
		description: "Starting value written to object_state.value_int, e.g. 20.",
	}),
}, { additionalProperties: false });

// spellkave_place writes entities rows and, with `as: "actor"`, actors and
// actor_spatial_locations rows (placeToolDef in @spellkave/author-tools).
// `as` is a required switch rather than a union of two object shapes: the CLI
// flag derivation and the generated reference read only a top-level object's
// properties, so `quantity` with `as: "actor"` is refused by the tool instead.
//
// Background (#1968): the self-scaffolded `[[bundles]]` header and the
// key_prefix/anonymous identity rules came from the verb-UX work on that issue;
// `entity_key`, `name`, `name_prefix` and `quantity` were added so placement
// calls could reproduce exact keys, display names and stack sizes that
// previously needed raw spellkave_write_rows chains.
//
// Suspected defect the text steers around instead of describing (reported,
// not fixed here): anonymous numbering counts scratch rows only, never the
// target.
export const PLACE_PARAMS = Type.Object({
	bundle: Type.Optional(
		Type.String({
			description:
				"bundle_id written on every generated row, e.g. 'aoe_blast'. Omit to use the session's default bundle; " +
				"the call fails if there is none. A missing `[[bundles]]` header for it is added.",
		}),
	),
	as: Type.Union([Type.Literal("actor"), Type.Literal("entity")], {
		description:
			"'actor' for bodies that act or are steered, such as player characters or NPCs: each instance also gets " +
			"actors and actor_spatial_locations rows. 'entity' for items and fixed props: no actor rows, and placing an " +
			"existing key removes its actor rows from the scratch workspace, not from the target.",
	}),
	// The open-vocabulary migration of `kind` is tracked by #2066.
	kind: Type.Union(
		[Type.Literal("player"), Type.Literal("npc"), Type.Literal("item"), Type.Literal("place")],
		{
			description:
				"Entity kind written to `entities.kind`. It does not decide whether actor rows are written; `as` " +
				"does. Without `entity_def` it also names keys and display names, e.g. 'npc' gives 'npc_1' and 'Npc 1'.",
		},
	),
	entity_def: Type.Optional(
		Type.String({
			description:
				"Optional catalog entity_def_id containing '/', e.g. 'srd/monster/goblin'; if set, it must exist in the " +
				"workspace or the active target (local folder or live world). Default keys use its last segment " +
				"('goblin_1'), or the whole id ('srd_monster_goblin_1') when an entity with a different or no " +
				"entity_def already uses that stem.",
		}),
	),
	at: Type.String({
		description:
			"Id of an existing place node for every instance, from spellkave_author_place. To place at several nodes, " +
			"make one call per node.",
	}),
	count: Type.Optional(
		Type.Integer({
			minimum: 1,
			description: "Number of instances to place at `at` (default 1).",
		}),
	),
	resources: Type.Optional(
		Type.Array(RESOURCE_SEED_PARAMS, {
			description:
				"Starting values seeded as object_state rows on every instance, e.g. " +
				"[{resource: 'aoe_blast/hp', value: 20}]. Does not define the resource; use spellkave_define_resource " +
				"for that. A re-run of the same key replaces the earlier seeds.",
		}),
	),
	tags: Type.Optional(TAGS_PARAM),
	description: Type.Optional(
		Type.String({
			description:
				"Text written to the `description` column of every placed instance, e.g. 'the guard with the limp'.",
		}),
	),
	key_prefix: Type.Optional(
		Type.String({
			description:
				"Stem for reproducible keys '<bundle>/<key_prefix>_<n>', with n from 1 on every call: a re-run replaces " +
				"those keys' rows, a smaller `count` leaves the higher-numbered ones in place, and a second call that " +
				"should add instances needs another stem. Without `key_prefix` or `entity_key`, keys continue after " +
				"those in the scratch workspace only, so set one when the target may already hold instances. Not with " +
				"`entity_key`.",
		}),
	),
	entity_key: Type.Optional(
		Type.String({
			description:
				"Exact key used as given; no bundle prefix or number is added, and a re-run replaces its rows. One " +
				"instance only (omit `count` or set it to 1); not with `key_prefix` or `name_prefix`.",
		}),
	),
	name: Type.Optional(
		Type.String({
			description:
				"Display name written as given to every instance's `entities.name` (and `actors.name` with " +
				"`as: \"actor\"`); no number is added, and it is never combined with `name_prefix`. Default: the " +
				"title-cased `entity_def` or `kind` plus the instance number, e.g. 'Npc 1', with no number when " +
				"`entity_key` is set.",
		}),
	),
	name_prefix: Type.Optional(
		Type.String({
			description:
				"Display-name stem that keeps the instance number, e.g. 'Caster' gives 'Caster 1'. Not with `name` or " +
				"`entity_key`; not empty.",
		}),
	),
	quantity: Type.Optional(
		Type.Integer({
			minimum: 1,
			description:
				"Stack size written to every instance's `entities.quantity`, e.g. 10 for a purse of ten coins; omitted " +
				"means 1, and more than 1 needs a stackable entity_def. Only with `as: \"entity\"`; with `as: \"actor\"` " +
				"the call is refused naming `quantity`, because actors have no stack.",
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_place",
	label: "Place",
	description:
		"Place instances at one existing place node: per instance an entities row, plus object_state and entity_tag " +
		"rows from `resources` and `tags`, and with `as: \"actor\"` also actors and actor_spatial_locations rows. " +
		"Use `as: \"actor\"` for bodies that act or are steered and `as: \"entity\"` for items and fixed props; make " +
		"one call per node, and bind an actor's identity separately with spellkave_bind_actor. A given `entity_def` " +
		"and `at` must already exist, or the call fails naming the field. On success returns `entity_keys` in " +
		"placement order for later calls such as spellkave_bind_actor, spellkave_tag_entity, spellkave_stow_item, " +
		"spellkave_equip_item or spellkave_define_behavior `grant_to`. Re-placing a key replaces its rows and clears " +
		"the `resources` and `tags` the call omits; without `key_prefix` or `entity_key`, new keys are numbered after " +
		"the scratch workspace only, so name keys when the target may already hold instances. Rows are saved to the " +
		"scratch workspace only; without a target any diagnostic blocks the save, with one only fatal diagnostics do, " +
		"and spellkave_apply_manifest_delta later writes the scratch to the target.",
	// Run against an offline workspace in @spellkave/author-tools' contract-examples test,
	// which also checks the keys each description names. The generated AUTHOR tool
	// reference runs both in order; its later examples use aoe_blast/caster_1 and
	// aoe_blast/lever.
	examples: [
		{
			description:
				"Two actors with starting hp at one node: keys aoe_blast/caster_1 and aoe_blast/caster_2, names 'Caster 1' and 'Caster 2'.",
			args: {
				as: "actor",
				bundle: "aoe_blast",
				kind: "npc",
				at: "aoe_blast/arena/center",
				count: 2,
				key_prefix: "caster",
				name_prefix: "Caster",
				resources: [{ resource: "aoe_blast/hp", value: 20 }],
			},
		},
		{
			description: "One item under an exact key with a display name: key aoe_blast/lever, name 'Brass Lever'.",
			args: {
				as: "entity",
				bundle: "aoe_blast",
				kind: "item",
				at: "aoe_blast/arena/center",
				entity_key: "aoe_blast/lever",
				name: "Brass Lever",
			},
		},
	],
	executionMode: "sequential",
	roles: ["AUTHOR"],
	admission: {
		anyOf: [
			{ kind: "all", capabilities: ["frontier.apply_manifest"] },
			{ kind: "publisher" },
		],
		ports: [],
	},
	parameters: PLACE_PARAMS,
});

export const LINK_PLACES_PARAMS = Type.Object({
	bundle: Type.Optional(
		Type.String({
			description:
				"bundle_id stamped on generated edges. Omit to fall back to `context.defaultBundle`.",
		}),
	),
	from: Type.String({
		description: "Fully-qualified place_node id (must already exist in workspace/target).",
	}),
	to: Type.String({
		description: "Fully-qualified place_node id (must already exist in workspace/target).",
	}),
	bidirectional: Type.Optional(
		Type.Boolean({
			description: "Author reverse edge too (default true).",
		}),
	),
	substrate_crossing: Type.Optional(
		Type.Boolean({
			description:
				"Force substrate_crossing. Omit to auto: true when the two nodes' substrates differ, " +
				"or when they belong to different place_graphs (cross-graph portal).",
		}),
	),
	portal: Type.Optional(
		Type.Boolean({
			description:
				"Attach a place_edge_affordance on each edge (default FALSE, ADR-0101 — ordinary " +
				"edges inherit the bundle/graph movement_default instead, no per-edge row needed). " +
				"Pass true only to attach a special affordance right at creation time; template " +
				"defaults to core/affordance/traverse_open_portal unless affordance_template_id is set.",
		}),
	),
	affordance_template_id: Type.Optional(
		Type.String({
			description:
				"place_edge_affordance.affordance_template_id when portal is true (portal defaults " +
				'to false — see that field). Default "core/affordance/traverse_open_portal" when ' +
				'portal is true and this is omitted. Self-sufficient packs pass e.g. "srd/affordance/step".',
		}),
	),
	bindings_json: Type.Optional(
		Type.String({
			description:
				'place_edge_affordance.bindings_json when portal is true (default ""). ' +
				'e.g. \'{"movement_reach_resource":"srd/speed-walk","long_running_move_session":"srd/long_running_move"}\' for srd Step.',
		}),
	),
	/** E-prep: stamp metadata door=true on edges (no lock mechanics yet). */
	door: Type.Optional(
		Type.Boolean({
			description:
				"If true, attach metadata namespace place.door on each edge_key (inert; locks later).",
		}),
	),
	description: Type.Optional(Type.String({ description: "Optional edge description." })),
	cell_anchor: Type.Optional(
		Type.String({
			description:
				"H3 res10 cell anchor as decimal u64 string for substrate_crossing edges (MF-VAL-102). " +
				"Omit to use dummy 1 (legacy); outdoor portals should pass a real cell.",
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_link_places",
	label: "Link Places",
	description: "Author a portal between two existing place_nodes (same graph or cross-graph). Writes place_edges with place_graph_id \"\" when graphs differ (Stonehill pattern), sets substrate_crossing automatically for outdoor↔indoor. Does NOT attach a place_edge_affordance by default (ADR-0101): an ordinary edge just inherits the bundle/graph movement_default (spellkave_set_movement_default) via place_edges.inherit_movement_default, which defaults to true — zero per-edge rows for ordinary walking. Pass portal:true (+ affordance_template_id / bindings_json) only for a special affordance you want attached to THIS edge at creation time; spellkave_bind_edge_affordance is the preferred (FK-validated) path for that, including after the edge already exists. Use after spellkave_author_place on both sides.",
	executionMode: "sequential",
	promptSnippet: "Link two place nodes with a walkable portal (cross-graph OK)",
	promptGuidelines: [
		"Both from/to node ids must already exist (author_place first).",
		"Cross-graph links leave place_graph_id empty; outdoor↔indoor sets substrate_crossing=true.",
		"door:true only stamps metadata — no lock/secret mechanics yet (E prep).",
		"ADR-0101: ordinary walking needs NO affordance row here — author one spellkave_set_movement_default per bundle/graph instead, once.",
		"portal:true is the exception path — a special per-edge affordance right at creation time (e.g. a template that differs from the bundle default). For an edge that already exists, prefer spellkave_bind_edge_affordance (FK-validated).",
	],
	roles: ["AUTHOR"],
	admission: {
		anyOf: [
			{ kind: "all", capabilities: ["frontier.apply_manifest"] },
			{ kind: "publisher" },
		],
		ports: [],
	},
	parameters: LINK_PLACES_PARAMS,
});

export const BIND_EDGE_AFFORDANCE_PARAMS = Type.Object({
	from: Type.String({
		description:
			"place_edges.from_node_id of an edge that ALREADY exists (workspace, live, or the active " +
			"target) — this call never creates one. Author it first via spellkave_link_places / " +
			"spellkave_author_place.",
	}),
	to: Type.String({
		description: "place_edges.to_node_id of the same already-existing edge.",
	}),
	affordance_template_id: Type.String({
		description:
			"place_edge_affordance.affordance_template_id — must already resolve to an authored " +
			"affordance_templates row (workspace, live, or the active target); this call does not " +
			"auto-create it.",
	}),
	bindings_json: Type.Optional(
		Type.String({
			description:
				'place_edge_affordance.bindings_json (default ""). e.g. \'{"movement_reach_resource":' +
				'"srd/speed-walk"}\' for srd Step.',
		}),
	),
	mode_id: Type.Optional(
		Type.String({
			description:
				'place_edge_affordance.mode_id (ADR-0101 D-1, default "" — the implicit default mode). ' +
				'An open author-chosen id (e.g. "fly", "swim") — rows sharing one (edge_key, mode_id) ' +
				"AND-join (all must pass); distinct mode_ids on the SAME edge OR (the cheapest passing " +
				"mode charges and supplies the long-running-move session). Upserts by " +
				"(edge_key, affordance_template_id, mode_id) — the SAME template under two different " +
				"mode_ids on one edge is a sibling row, not a replace.",
		}),
	),
	bidirectional: Type.Optional(
		Type.Boolean({
			description:
				"Attach to both from->to and to->from edges (default true) — mirrors spellkave_link_places' " +
				"own default. Both edges must already exist when true. Pass false to bind only the from->to " +
				"direction.",
		}),
	),
	inherit_movement_default: Type.Optional(
		Type.Boolean({
			description:
				"place_edges.inherit_movement_default (ADR-0101 D-1, schema default true) — REPLACES " +
				"the flag on every already-existing edge this call targets (from->to, and to->from too " +
				"when bidirectional). false means the edge owns its FULL mode set from its own " +
				"place_edge_affordance rows alone (the fly-only-chasm idiom); true (or omitting this " +
				"param) leaves/restores the resolved bundle/graph movement_default in play. Requires the " +
				"edge to already be an authored [[place_edges]] row IN THIS WORKSPACE (not just live/" +
				"target) — this is a whole-row re-author under the hood, so it needs the edge's other " +
				"columns already in hand to avoid silently dropping them.",
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_bind_edge_affordance",
	label: "Bind Edge Affordance",
	description: "Attach a place_edge_affordance to an edge that ALREADY exists (author it first via spellkave_link_places / spellkave_author_place) — closes the write_rows-only gap where a raw place_edge_affordance write validated nothing against edge_key (sk-9ll.2). Derives edge_key(s) exactly as spellkave_link_places does (from->to), validates the edge AND the affordance_template_id both already resolve (workspace, live, or the active target), then upserts by (edge_key, affordance_template_id, mode_id) — re-authoring the SAME triple REPLACES bindings_json rather than duplicating (mirrors the Rust add-place-edge-affordance patch op; ADR-0101 widened the key with mode_id). Optionally also REPLACES the edge's own inherit_movement_default flag (requires the edge already authored in THIS workspace).",
	executionMode: "sequential",
	promptSnippet: "Attach a place_edge_affordance to an existing edge (edge + template both FK-validated)",
	promptGuidelines: [
		"from/to must already form an edge (author_place / link_places first) — this call never creates one.",
		"bidirectional:true (default) attaches to both from->to and to->from; pass false for a one-way gate.",
		"Idempotent: re-calling with the same (from, to, affordance_template_id, mode_id) replaces bindings_json in place.",
		"mode_id groups AND-joined rows on one edge; a distinct mode_id on the same edge is an alternative (OR) the kernel picks the cheapest passing one from.",
		"inherit_movement_default:false detaches the edge from the bundle/graph movement_default — pair it with an explicit mode_id-tagged row (e.g. a fly-only chasm).",
	],
	roles: ["AUTHOR"],
	admission: {
		anyOf: [
			{ kind: "all", capabilities: ["frontier.apply_manifest"] },
			{ kind: "publisher" },
		],
		ports: [],
	},
	parameters: BIND_EDGE_AFFORDANCE_PARAMS,
});

export const SET_MOVEMENT_DEFAULT_PARAMS = Type.Object({
	bundle: Type.Optional(
		Type.String({
			description:
				"movement_defaults.bundle_id. Omit to fall back to `context.defaultBundle`. ALWAYS the " +
				"scope owner, even when place_graph_id narrows the row to one graph.",
		}),
	),
	place_graph_id: Type.Optional(
		Type.String({
			description:
				'movement_defaults.place_graph_id (default "" — bundle scope, applies to every edge in ' +
				"the bundle with no closer graph default). Set to scope this default to ONE place_graph " +
				"instead (must already exist in workspace/live/target) — a graph-scoped default beats a " +
				"bundle-scoped one for edges in that graph (D-2: edge > graph > bundle).",
		}),
	),
	mode_id: Type.Optional(
		Type.String({
			description:
				'movement_defaults.mode_id (default "" — the implicit default mode, same open ' +
				'author-chosen vocabulary as spellkave_bind_edge_affordance\'s mode_id, e.g. "fly"). ' +
				"Rows sharing one (scope, mode_id) AND-join; a distinct mode_id under the same scope is " +
				"an alternative the kernel OR-picks the cheapest passing one from.",
		}),
	),
	affordance_template_id: Type.String({
		description:
			"movement_defaults.affordance_template_id — must already resolve to an authored " +
			"affordance_templates row (workspace, live, or the active target); this call does not " +
			"auto-create it.",
	}),
	bindings_json: Type.Optional(
		Type.String({
			description:
				'movement_defaults.bindings_json (default ""). e.g. \'{"movement_reach_resource":' +
				'"srd/speed-walk","long_running_move_session":"srd/long_running_move"}\' for srd Step.',
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_set_movement_default",
	label: "Set Movement Default",
	description: "Author a bundle- or graph-scoped default traversal mode (ADR-0101) — the primitive that makes ordinary walking need ZERO per-edge place_edge_affordance rows (A-1). Validates affordance_template_id (and place_graph_id, when given) both already resolve, then upserts by (bundle_id, place_graph_id, mode_id, affordance_template_id) — re-authoring the SAME scope+mode+template REPLACES bindings_json; a second template in the same scope+mode is a sibling row (AND-join); a distinct mode_id is a third alternative (OR, cheapest-mode charges).",
	executionMode: "sequential",
	promptSnippet: "Author a bundle/graph-wide default traversal mode (no per-edge rows needed)",
	promptGuidelines: [
		"Author ONE bundle-scoped default (omit place_graph_id) up front for ordinary walking — every edge inherits it unless its own inherit_movement_default is false.",
		"place_graph_id scopes to one graph and wins over a bundle default there (edge > graph > bundle).",
		"mode_id groups AND-joined rows in one mode; give a fly/swim alternative its own mode_id so the kernel treats it as an OR-alternative, not a conflicting AND-join.",
		"Idempotent: re-calling with the same (bundle, place_graph_id, mode_id, affordance_template_id) replaces bindings_json in place.",
	],
	roles: ["AUTHOR"],
	admission: {
		anyOf: [
			{ kind: "all", capabilities: ["frontier.apply_manifest"] },
			{ kind: "publisher" },
		],
		ports: [],
	},
	parameters: SET_MOVEMENT_DEFAULT_PARAMS,
});

export const ATTACH_MAP_LAYER_PARAMS = Type.Object({
	bundle: Type.Optional(Type.String()),
	place_graph_id: Type.String({
		description: "place_graph this backdrop belongs to.",
	}),
	asset_path: Type.String({
		description: 'Relative path under the asset module, e.g. "maps/hamlet.jpg".',
	}),
	asset_module: Type.String({
		minLength: 1,
		description:
			"Asset module id: the folder that holds the image. Resolves " +
			"SPELLKAVE_MAP_ASSETS_ROOT/<module> and FVTT_DATA_ROOT/<module>. No default.",
	}),
	display_name: Type.Optional(Type.String()),
	map_layer_id: Type.Optional(
		Type.String({ description: "Defaults to <place_graph_id>/backdrop." }),
	),
	posture: Type.String({
		minLength: 1,
		description:
			'License posture stamp of the image, e.g. "cc-by-4.0" or "proprietary". No default.',
	}),
	source_kind: Type.String({
		minLength: 1,
		description:
			'Where the image comes from, e.g. "first-party" or a named map source. No default.',
	}),
	grid_size_px: Type.Optional(Type.Number()),
	grid_distance_m: Type.Optional(Type.Number()),
	image_width_px: Type.Optional(Type.Number()),
	image_height_px: Type.Optional(Type.Number()),
	local_width_cells: Type.Optional(Type.Number()),
	local_height_cells: Type.Optional(Type.Number()),
	image_origin_x: Type.Optional(Type.Number()),
	image_origin_y: Type.Optional(Type.Number()),
	rotation_deg: Type.Optional(Type.Number()),
	state: Type.Optional(
		Type.String({
			description: 'aligned | provisional | unmatched | template (default "template").',
		}),
	),
	/** Provenance metadata on the place_graph (default true). */
	provenance: Type.Optional(Type.Boolean()),
	map_id: Type.Optional(Type.String({ description: "Catalog map id for provenance payload." })),
	license_url: Type.Optional(
		Type.String({ description: "License text URL for the provenance payload. No default." }),
	),
	source_url: Type.Optional(
		Type.String({ description: "Source page URL for the provenance payload. No default." }),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_attach_map_layer",
	label: "Attach Map Layer",
	description: "Author a [[map_layers]] backdrop pointer for a place_graph. Does NOT vendor the image — asset_path resolves at map_graph time via SPELLKAVE_MAP_ASSETS_ROOT/<asset_module> or FVTT_DATA_ROOT. The caller names asset_module, source_kind and posture; nothing is assumed. Optionally stamps provenance metadata on the graph. When the file is present, image_width/height are filled from PNG IHDR if unset.",
	executionMode: "sequential",
	promptSnippet: "Attach an out-of-repo map image layer to a place_graph",
	promptGuidelines: [
		"Use after author_place. Pass asset_module + asset_path maps/<file>, plus source_kind and posture.",
		"Images never go in git; map_graph overlays them when SPELLKAVE_MAP_ASSETS_ROOT/<asset_module> resolves.",
		"just map-font-check is unrelated — this is bitmap backdrops, not terminal fonts.",
	],
	roles: ["AUTHOR"],
	admission: {
		anyOf: [
			{ kind: "all", capabilities: ["frontier.apply_manifest"] },
			{ kind: "publisher" },
		],
		ports: ["node"],
	},
	parameters: ATTACH_MAP_LAYER_PARAMS,
});

export const ANNOTATE_PLACE_PARAMS = Type.Object({
	bundle: Type.Optional(Type.String()),
	target_kind: Type.Union(
		[Type.Literal("place_graph"), Type.Literal("place_node"), Type.Literal("place_edge")],
		{ description: "What the annotation attaches to." },
	),
	target_ref: Type.String({ description: "place_graph_id / node_id / edge_key." }),
	/** terrain.hint payload — free tags for later niche wiring. */
	terrain: Type.Optional(
		Type.Array(Type.String(), {
			description: 'Tags e.g. ["road","difficult","hazard_slime"] → namespace terrain.hint',
		}),
	),
	/** Optional free JSON object merged into payload (advanced). */
	payload: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
	namespace: Type.Optional(
		Type.String({
			description: 'Override namespace (default terrain.hint when terrain set, else "place.note").',
		}),
	),
	/** Set origin_cell_res10 (the geographic datum) on a root place_graph. */
	h3_origin_res10: Type.Optional(
		Type.String({
			description:
				"When target_kind=place_graph, stamp origin_cell_res10 (res7/res4 parents derived) as a " +
				"resolution-10 H3 cell in decimal u64 form (it exceeds Number.MAX_SAFE_INTEGER). " +
				"The server derives node cells from the projected positions.",
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_annotate_place",
	label: "Annotate Place",
	description: "Attach inert metadata (terrain.hint / custom) to a place_graph, place_node, or place_edge, and/or stamp demo H3 origin cells on a graph. Does not create playable niches yet — tags are the authoring vocabulary for later niche wiring (E prep).",
	executionMode: "sequential",
	promptSnippet: "Stamp terrain tags or H3 origin on place rows",
	promptGuidelines: [
		"terrain tags are metadata only until a niche/affordance reads them.",
		"h3_origin_res10 is a safe-int demo stamp — not a full H3 library encode.",
	],
	roles: ["AUTHOR"],
	admission: {
		anyOf: [
			{ kind: "all", capabilities: ["frontier.apply_manifest"] },
			{ kind: "publisher" },
		],
		ports: [],
	},
	parameters: ANNOTATE_PLACE_PARAMS,
});

export const BIND_ACTOR_CAPABILITY_PARAMS = Type.Object({
	capability_id: Type.String({
		description:
			"actor_capabilities.capability_id — must already resolve to an authored capability_definitions " +
			"row (workspace, live, or the active target); this call does not auto-create it. " +
			"Privileged frontier.* ids use spellkave_grant_role with an explicit role and extent.",
	}),
	source: Type.Optional(
		Type.String({
			description:
				"actor_capabilities.source. Omit for the schema default 'manifest' (mirrors `add-capability-grant`'s " +
				"own default). This is grant provenance, not authority over a role or extent.",
		}),
	),
	visibility: Type.Optional(
		Type.String({
			description: "actor_capabilities.visibility (ADR-0120 read-visibility override).",
		}),
	),
	extent_ref: Type.Optional(
		Type.String({ description: "actor_capabilities.extent_ref (ADR-0007 D-4 see-as scope)." }),
	),
	extent_kind_ref: Type.Optional(
		Type.String({ description: "actor_capabilities.extent_kind_ref." }),
	),
}, { additionalProperties: false });

export const BIND_ACTOR_PARAMS = Type.Object({
	bundle: Type.Optional(
		Type.String({
			description:
				"bundle_id stamped on every generated row. Omit to fall back to `context.defaultBundle` (#1968 smart default).",
		}),
	),
	entity_key: Type.String({
		description:
			"entity_key of an already-placed actor (e.g. via spellkave_place) — must already carry an " +
			"actor_spatial_locations row (workspace, live, or the active target); this call does not place one.",
	}),
	identity: Type.Optional(
		Type.String({
			description:
				"actor_identities.identity. Default '$sender' resolves to whoever submits the applying delta. Pass " +
				"a concrete identity hex string only when binding to a KNOWN, fixed identity instead.",
		}),
	),
	role: Type.Optional(
		Type.Union([Type.Literal("primary"), Type.Literal("co-pilot")], {
			description:
				"actor_identities.role: the seat kind, 'primary' (default) or 'co-pilot'. World epoch 3 refuses any other value (MF-VAL-397), including the former 'dm'. A co-pilot binding is the kind r_offer_control grants; releasing the primary binding removes it. Visibility and write authority come from the capability grant alone.",
		}),
	),
	capabilities: Type.Optional(
		Type.Array(BIND_ACTOR_CAPABILITY_PARAMS, {
			description:
				"actor_capabilities grants issued to the SAME entity_key, alongside the identity bind. Default " +
				"`[]` (identity-only bind — no grant). Ordinary capability rows are supported; " +
				"frontier.* capability requests are refused with a pointer to spellkave_grant_role.",
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_bind_actor",
	label: "Bind Actor (verb)",
	description: "#1968 verb-UX round 6: bind an already-placed actor's identity (actor_identities, upsert-by-entity_key) and, optionally, grant it one or more capabilities (actor_capabilities) in a single call — folds the genesis-window self-grant idiom (an identity bind + a `frontier.apply_manifest` grant, the `srd/regdar`/`phandelver/hero` pattern every ad-hoc live-authored actor bundle needs post-core/player-retirement) from 2 spellkave_write_rows calls into 1. `entity_key` must already carry an actor_spatial_locations row (workspace, live, or the active target) — place it first via spellkave_place (mirrors spellkave_define_behavior's own `grant_to` precondition). #1968 workspace idempotency: re-authoring the SAME entity_key's identity bind REPLACES it (never duplicates — the server itself upserts on (actor_id, identity), and every corpus fixture binds one entity_key to exactly one identity); each capabilities[] grant upserts by (actor_entity_key, capability_id, source), mirroring add-capability-grant.",
	executionMode: "sequential",
	roles: ["AUTHOR"],
	admission: {
		anyOf: [
			{ kind: "all", capabilities: ["frontier.apply_manifest"] },
			{ kind: "publisher" },
		],
		ports: [],
	},
	parameters: BIND_ACTOR_PARAMS,
});

export const TAG_ENTITY_PARAMS = Type.Object({
	bundle: Type.Optional(
		Type.String({
			description:
				"bundle_id stamped on every generated entity_tag row. Omit to fall back to " +
				"`context.defaultBundle` (#1968 smart default). NOTE: this is the bundle OWNING the new tag " +
				"row(s), not necessarily the bundle that placed `entity_key` — a cross-bundle caller stamps ITS " +
				"own bundle_id here (the kavemouth idiom this verb replaces: crypt-fight.ts/dm-npc.ts tag " +
				"the hero placed in hero.ts, all three sharing one bundle in that fixture, but nothing requires it).",
		}),
	),
	entity_key: Type.String({
		description:
			"entity_key of an already-placed entity (e.g. via spellkave_place, in " +
			"THIS bundle or another) — must already carry an entities row (workspace or the active target); " +
			"this call does not place one. Use this verb instead of re-invoking the placement tool when the " +
			"entity's placement call lives in a DIFFERENT file/call than the one adding this tag.",
	}),
	tags: Type.Array(Type.String(), {
		minItems: 1,
		description:
			"One INSTANCE-level entity_tag row per tag, mirroring spellkave_place's " +
			"own `tags` param exactly (same row shape, same MF-VAL-300 grammar, same tag_capability_grant " +
			"diagnostic) — the difference is WHEN: this verb runs AFTER the entity already exists, against an " +
			"entity_key placed by a DIFFERENT call/file.",
	}),
	mode: Type.Optional(
		Type.Union([Type.Literal("add"), Type.Literal("replace")], {
			description:
				"Default 'add': upsert the listed tags, leaving every OTHER tag already on this entity_key " +
				"untouched (idempotent — re-listing an already-present tag is a no-op) — the safe default for a " +
				"cross-file caller that does not own the entity's full tag set (this verb's whole reason to exist: " +
				"REPLACING would clobber tags the entity's OWN placement call already authored elsewhere). Set " +
				"'replace' only when THIS call owns the entity's complete tag set: it clears EVERY existing " +
				"entity_tag row for `entity_key` first, then reseeds exactly `tags` (a re-run with fewer tags drops " +
				"the stale ones, mirroring spellkave_place's own clear-and-reseed).",
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_tag_entity",
	label: "Tag Entity (verb)",
	description: "sk-ntz.2: retag an already-placed entity's INSTANCE-level entity_tag rows from a call/file OTHER than the one that placed it (e.g. crypt-fight.ts tagging a hero placed by hero.ts) — the narrow post-placement counterpart to spellkave_place's own `tags` param, for exactly the case those verbs cannot cover: an entity_key placed elsewhere. `entity_key` must already carry an entities row (workspace or the active target) — place it first via spellkave_place (mirrors spellkave_bind_actor's own precondition). Default `mode: 'add'` upserts the listed tags and leaves every OTHER tag on the entity untouched (idempotent); `mode: 'replace'` clears every existing entity_tag row for `entity_key` first, then reseeds exactly `tags` — use `replace` only when THIS call owns the entity's complete tag set, since it WOULD clobber tags authored by the entity's own placement call otherwise. Tag-grammar membership (MF-VAL-300) is enforced by the shared validator at commit, not re-validated here; when a tag carries an authored tag_capability_grant, the result's `tag_capability_grants` reports the capability it live-grants (informational, never blocking).",
	executionMode: "sequential",
	roles: ["AUTHOR"],
	admission: {
		anyOf: [
			{ kind: "all", capabilities: ["frontier.apply_manifest"] },
			{ kind: "publisher" },
		],
		ports: [],
	},
	parameters: TAG_ENTITY_PARAMS,
});

export const EQUIP_ITEM_PARAMS = Type.Object({
	bundle: Type.Optional(
		Type.String({
			description:
				"bundle_id stamped on the generated row. Omit to fall back to `context.defaultBundle` (#1968 smart default).",
		}),
	),
	actor_entity_key: Type.String({
		description:
			"actor_equipment_slots.actor_entity_key — must already carry an actor_spatial_locations row " +
			"(workspace, live, or the active target); place it first via spellkave_place.",
	}),
	item_entity_key: Type.String({
		description:
			"actor_equipment_slots.item_key — an already-authored entities row that entity_containment " +
			"already places inside actor_entity_key (stow it first via spellkave_stow_item).",
	}),
	slot_id: Type.String({
		description:
			"actor_equipment_slots.slot_id — must already resolve to an authored equipment_slot_definitions row.",
	}),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_equip_item",
	label: "Equip Item (verb)",
	description: "sk-9ll.3: equip an already-placed, already-stowed item into a named equipment slot on an actor (actor_equipment_slots, upsert-by-(actor_entity_key, slot_id)) — folds the 'give the hero a starter weapon' idiom's raw actor_equipment_slots write into one checked call. `slot_id` existence and `item_entity_key`'s existence/placeability are enforced by the SAME validator the linter and manifest admission use (no bespoke re-check here); THIS call's own precondition is the one thing only it can see across separate tool calls — a slot already occupied by a DIFFERENT item is a hard rejection (matches the runtime EquipItem affordance's SlotAlreadyOccupied check), while re-equipping the SAME item into the SAME slot is idempotent.",
	executionMode: "sequential",
	roles: ["AUTHOR"],
	admission: {
		anyOf: [
			{ kind: "all", capabilities: ["frontier.apply_manifest"] },
			{ kind: "publisher" },
		],
		ports: [],
	},
	parameters: EQUIP_ITEM_PARAMS,
});

export const STOW_ITEM_PARAMS = Type.Object({
	bundle: Type.Optional(
		Type.String({
			description:
				"bundle_id stamped on the generated row. Omit to fall back to `context.defaultBundle` (#1968 smart default).",
		}),
	),
	actor_entity_key: Type.Optional(
		Type.String({
			description:
				"The actor stowing item_entity_key — must already carry an actor_spatial_locations row (workspace, " +
				"live, or the active target); place it first via spellkave_place. Also the DEFAULT container " +
				"when container_entity_key is omitted. Omit it to put an item into a placed container with no " +
				"actor involved (a potion in a chest): then container_entity_key is required.",
		}),
	),
	item_entity_key: Type.String({
		description:
			"entity_containment.entity_key — an already-placed entity (workspace or the active target) to move " +
			"into container_entity_key (or actor_entity_key when container_entity_key is omitted).",
	}),
	container_entity_key: Type.Optional(
		Type.String({
			description:
				"entity_containment.container_entity_key. Default actor_entity_key — the common 'give the actor this " +
				"item directly' case (a starter weapon straight into the hero's inventory). Pass a DIFFERENT " +
				"already-placed container (e.g. a field kit already stowed on the actor) to nest item_entity_key " +
				"inside IT instead (the torch-inside-the-field-kit idiom).",
		}),
	),
	slot_id: Type.Optional(
		Type.String({
			description:
				"entity_containment.slot_id — machine-port slot id. Default '' (loose carriage — the common " +
				"item-in-backpack/actor-holding-item case, not a machine port).",
		}),
	),
	direction: Type.Optional(
		Type.String({
			description:
				"entity_containment.direction — machine-port direction ('in'/'out'). Default '' (loose carriage).",
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_stow_item",
	label: "Stow Item (verb)",
	description: "sk-9ll.3: place an already-authored entity inside a container (entity_containment, upsert-by-entity_key — a re-authored containment MOVES the entity, mirroring add-entity-containment's own upsert semantics). Folds the 'starter pack straight into the hero' / 'item straight onto its holder' idiom (container_entity_key omitted, defaults to actor_entity_key) AND the nested-container idiom (container_entity_key explicit, e.g. a torch into an already-stowed field kit) into one checked call, replacing a raw spellkave_write_rows entity_containment call.",
	executionMode: "sequential",
	roles: ["AUTHOR"],
	admission: {
		anyOf: [
			{ kind: "all", capabilities: ["frontier.apply_manifest"] },
			{ kind: "publisher" },
		],
		ports: [],
	},
	parameters: STOW_ITEM_PARAMS,
});

export const DEFINE_RESOURCE_PARAMS = Type.Object({
	bundle: Type.Optional(
		Type.String({
			description:
				"bundle_id stamped on the generated row. Omit to fall back to `context.defaultBundle` (#1968 smart default).",
		}),
	),
	id: Type.String({
		description:
			"Local resource stem; the full resource_definition_id is '<bundle>/<id>' (e.g. bundle='aoe_blast', " +
			"id='hp' -> 'aoe_blast/hp').",
	}),
	display_name: Type.Optional(
		Type.String({
			description:
				"resource_definitions.display_name. Omit to derive a title-cased `id` (#1968 smart default).",
		}),
	),
	min_value: Type.Integer({ description: "resource_definitions.min_value." }),
	max_value: Type.Integer({ description: "resource_definitions.max_value." }),
	initial_value: Type.Optional(
		Type.Integer({
			description:
				"resource_definitions.initial_value — the object_state seed for an un-instantiated pool. Omit " +
				"to fall back to min_value at runtime (a charges/gold-shaped pool); set e.g. to max_value for an " +
				"HP-shaped pool that must start full.",
		}),
	),
	recovery_rule: Type.Optional(
		Type.Union(
			[
				Type.Literal("none"),
				Type.Literal("persistent"),
				Type.Literal("long_rest"),
				Type.Literal("short_rest_partial_long_rest_full"),
			],
			{
				description:
					"resource_definitions.recovery_rule (default 'none'). Closed PoC enum over the corpus's own " +
					"observed vocabulary — the field itself is open-string at the schema level (ADR-0018).",
			},
		),
	),
	value_kind: Type.Optional(
		Type.String({
			description:
				"resource_definitions.value_kind (default 'int' — the only value observed corpus-wide).",
		}),
	),
	description: Type.Optional(
		Type.String({
			description:
				"Sets the generated resource_definitions row's own `description` column (#1968).",
		}),
	),
	tags: Type.Optional(
		Type.Array(Type.String(), {
			description:
				"One resource_definition_tag row per tag (#1968 verb-UX round 2 — mirrors " +
				"spellkave_define_entity_type/_condition/_niche's own `tags` fold instead of a separate " +
				"spellkave_write_rows call).",
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_define_resource",
	label: "Define Resource (verb PoC)",
	description: "PoC (#1968 FIX②): author ONE resource_definitions row (a spell-slot/HP/charge-style pool) + its resource_definition_tag satellites (#1968 verb-UX round 2) in a single call — the scaffolding step placement-tool `resources` seeds and spellkave_define_behavior's `effect.resource`/`cost.pool` both need to already resolve against (neither verb fabricates bounds for a pool it didn't create). Self-scaffolds the `[[bundles]]` header if `bundle` has none yet. #1968 workspace idempotency: re-authoring the SAME bundle+id REPLACES the row + EVERY tag satellite wholesale (fewer tags on a re-run means the stale ones are gone, not left behind).",
	executionMode: "sequential",
	roles: ["AUTHOR"],
	admission: {
		anyOf: [
			{ kind: "all", capabilities: ["frontier.apply_manifest"] },
			{ kind: "publisher" },
		],
		ports: [],
	},
	parameters: DEFINE_RESOURCE_PARAMS,
});

export const COST_PARAMS = Type.Object({
	pool: Type.String({
		description:
			"Resource spent, e.g. a spell-slot pool. If it does not exist yet, the call creates it in the scratch " +
			"workspace as an integer resource from 0 to 100, starting at 100, recovered on a long rest.",
	}),
	amount: Type.Integer({ minimum: 1, description: "Amount spent per use." }),
}, {
	additionalProperties: false,
	description:
		"What the caster spends: the call adds `pool` >= `amount` to the affordance's predicate and subtracts " +
		"`amount` in the success consequence.",
});

// `effect` is one object shape per primitive. The literals are not kernel arms
// themselves: ModifyResource/Spawn/Inscribe/ApplyStatus/RemoveCondition map onto
// frame writes and effects directly, EnvState/OutcomeGraph/ScheduledZone/Clock are
// multi-row presets that `clusterRows` decomposes into the same primitives.

// Shared by the arms whose gate lands on the generated affordance.
const AFFORDANCE_GATE_TEXT =
	"Bool DSL expression written to the generated affordance's predicate, not to the effect, e.g. " +
	"\"actor.status('srd/dying') == true\"; it is no per-use roll.";
const EXISTING_CONDITION_TEXT =
	"It must already exist in the scratch workspace, the live world or the active target (create it with " +
	"spellkave_define_condition).";
const REMOVE_SOURCE_TEXT = "Remove only the instance applied by this source key; omit to remove it whatever applied it.";

// The node_ball radius is a hop count and the sphere radius a length; neither
// can be negative, and a hop count is whole.
export const SHAPE_PARAMS = Type.Union([
	Type.Object({
		id: Type.Literal("core/area/node_ball"),
		radius: Type.Integer({
			minimum: 0,
			description: "Place-graph hops from the caster's node; 0 is the caster's node only.",
		}),
	}, { additionalProperties: false }),
	Type.Object({
		id: Type.Literal("core/area/sphere"),
		radius: Type.Number({ minimum: 0, description: "Radius in metres around the caster." }),
	}, { additionalProperties: false }),
], {
	description:
		"Area around the caster: every actor inside that passes `per_target_gate` gets the write. Omit for one " +
		"target. Other area shapes need spellkave_write_rows.",
});

const MODIFY_RESOURCE_EFFECT = Type.Object({
	primitive: Type.Literal("ModifyResource"),
	resource: Type.Optional(Type.String({
		description:
			"Resource the write changes; it must already exist in the scratch workspace, the live world or the " +
			"active target (create it with spellkave_define_resource). Required unless `attacks` is set.",
	})),
	delta: Type.Optional(Type.String({
		description:
			"Int DSL expression added to `resource`, e.g. '0 - 2d6' for damage or '1d8' for healing. Required " +
			"unless `attacks` is set.",
	})),
	// Multiattack: N self-gating ModifyResource(TargetActor, srd/hp) writes in one
	// consequence. compose.ts hardcodes srd/hp for them, so `resource`/`delta` would
	// have no effect; the tool refuses them together with `attacks`.
	attacks: Type.Optional(Type.Array(
		Type.Object({
			delta: Type.String({
				description:
					"This attack's Int DSL expression with its own roll folded in, e.g. " +
					"'cond(d20 >= 11, 0 - (1d8 + 5), 0)'; a miss should come out as 0.",
			}),
			label: Type.Optional(Type.String({ description: "Name of the attack, e.g. 'Rend'; the generated rows do not use it." })),
		}, { additionalProperties: false }),
		{
			minItems: 1,
			description:
				"Several attacks in one action, each changing srd/hp of the one target by its own `delta`, so the " +
				"bundle must be srd or depend on it. Do not combine with `resource`, `delta`, `shape` or " +
				"`per_target_gate`.",
		},
	)),
	shape: Type.Optional(SHAPE_PARAMS),
	per_target_gate: Type.Optional(Type.String({
		description:
			"Bool DSL expression. With `shape` it is each actor's gate for the write, e.g. the save 'd20 < 13'. " +
			"Without `shape` it goes to the affordance's predicate, not the write; for a hit roll fold it into " +
			"`delta`, e.g. 'cond(d20 >= 13, 0 - 1d8, 0)', or use OutcomeGraph.",
	})),
}, {
	additionalProperties: false,
	description:
		"Changes `resource` by `delta` on one target or on every actor in `shape`, or srd/hp once per entry " +
		"of `attacks`: damage, healing or any counter.",
});

const SPAWN_EFFECT = Type.Object({
	primitive: Type.Literal("Spawn"),
	entity_def: Type.String({
		description:
			"Entity definition to instantiate, e.g. 'srd/monster/cat'. It must already exist in the scratch " +
			"workspace, the live world or the active target (create it with spellkave_define_entity_type).",
	}),
}, {
	additionalProperties: false,
	description: "Creates an instance of `entity_def` at the caster's location, e.g. a summoned familiar.",
});

const INSCRIBE_EFFECT = Type.Object({
	primitive: Type.Literal("Inscribe"),
	trace_kind: Type.String({ description: "Kind of the trace, e.g. 'puddle_mark'; it needs no definition row." }),
	content: Type.String({ description: "Trace payload as a JSON string, e.g. '{\"action\":\"relieve\"}'." }),
}, {
	additionalProperties: false,
	description: "Leaves a trace at the caster's location, such as a mark or footprint.",
});

const APPLY_STATUS_EFFECT = Type.Object({
	primitive: Type.Literal("ApplyStatus"),
	condition: Type.String({ description: `Condition put on the target. ${EXISTING_CONDITION_TEXT}` }),
	per_target_gate: Type.Optional(Type.String({ description: AFFORDANCE_GATE_TEXT })),
}, {
	additionalProperties: false,
	description: "Puts a condition on one target, e.g. a hold or a curse.",
});

const REMOVE_CONDITION_EFFECT = Type.Object({
	primitive: Type.Literal("RemoveCondition"),
	condition: Type.String({ description: `Condition removed from the target. ${EXISTING_CONDITION_TEXT}` }),
	remove_source: Type.Optional(Type.String({ description: REMOVE_SOURCE_TEXT })),
	per_target_gate: Type.Optional(Type.String({ description: AFFORDANCE_GATE_TEXT })),
}, {
	additionalProperties: false,
	description: "Removes a condition from one target, e.g. a cure.",
});

const ENV_STATE_EFFECT = Type.Object({
	primitive: Type.Literal("EnvState"),
	env_state_id: Type.String({
		description:
			"Place state to set, e.g. 'srd/darkness'. The call writes its definition as a boolean place state " +
			"but no affordance that reads it.",
	}),
	env_state_value: Type.Optional(Type.Boolean({ description: "Value written; default true." })),
	env_state_center: Type.Optional(Type.Union([Type.Literal("actor"), Type.Literal("target")], {
		description: "'actor' (default) sets the state on the caster's cell, 'target' on the targeted cell.",
	})),
}, {
	additionalProperties: false,
	description: "Sets a boolean place state on a cell, for ambient effects such as darkness or fog.",
});

const OUTCOME_GRAPH_EFFECT = Type.Object({
	primitive: Type.Literal("OutcomeGraph"),
	branches: Type.Array(
		Type.Object({
			node: Type.String({ description: "Branch id, also part of the generated outcome and consequence ids, e.g. 'hit'." }),
			guard: Type.String({ description: "Bool DSL condition for this branch, e.g. 'd20 >= 13'." }),
			delta: Type.String({ description: "Int DSL expression this branch adds to `resource` of `subject`, e.g. '0 - 4d4'." }),
			label: Type.Optional(Type.String({ description: "Name in the display name of this branch's outcome, e.g. 'Hit' gives 'Cast Acid Arrow (Hit)'; default `node`." })),
			subject: Type.Optional(Type.Union([Type.Literal("TargetActor"), Type.Literal("Actor")], {
				description: "Whose resource changes: 'TargetActor' (default) or 'Actor', the caster, e.g. to credit the attacker.",
			})),
			resource: Type.Optional(Type.String({ description: "Resource this branch changes; default 'srd/hp', which needs a bundle that is srd or depends on it." })),
		}, { additionalProperties: false }),
		{
			minItems: 1,
			description:
				"Branches in array order, each a graph edge with `guard` as its condition; end with a '1 == 1' " +
				"fallback.",
		},
	),
}, {
	additionalProperties: false,
	description:
		"Gives the action one outcome and one resource change per branch, e.g. full damage on a hit and half " +
		"on a miss.",
});

const PULSE_PARAMS = Type.Union([
	Type.Object({
		primitive: Type.Literal("ModifyResource"),
		delta: Type.String({
			description:
				"Int DSL expression added to srd/hp of each actor on every pulse, e.g. '0 - 2d8'; the bundle must be " +
				"srd or depend on it.",
		}),
	}, { additionalProperties: false }),
	Type.Object({
		primitive: Type.Literal("ApplyStatus"),
		condition: Type.String({ description: `Condition put on each actor on every pulse. ${EXISTING_CONDITION_TEXT}` }),
	}, { additionalProperties: false }),
], {
	description: "What every pulse does to each actor at the zone's place node that passes `per_target_gate`.",
});

const SCHEDULED_ZONE_EFFECT = Type.Object({
	primitive: Type.Literal("ScheduledZone"),
	zone_state_id: Type.String({
		description: "Integer place state that marks the zone, e.g. 'srd/hazard/cloudkill'; the call writes its definition.",
	}),
	zone_intensity: Type.Optional(Type.Integer({
		description: "Value stored in the zone state, default 0; pulses do not read it.",
	})),
	zone_visibility: Type.Optional(Type.String({ description: "Visibility of the zone state, default 'Public'." })),
	zone_center: Type.Optional(Type.Union([Type.Literal("actor"), Type.Literal("target")], {
		description:
			"'actor' (default) writes the marker on the caster's cell and centres every pulse on the caster; " +
			"'target' uses the targeted cell for both.",
	})),
	schedule: Type.Optional(Type.Object({
		repeats: Type.Optional(Type.Integer({ minimum: 1, description: "Number of pulses, default 10." })),
		frequency_ms: Type.Optional(Type.Integer({
			minimum: 1,
			description: "Game milliseconds between pulses, default 6000.",
		})),
		requires_subject_alive: Type.Optional(Type.Boolean({
			description: "Sets the job's requires_subject_alive flag, the subject being the caster; default false.",
		})),
		source: Type.Optional(Type.String({
			description:
				"Cancel and provenance key of the scheduled job. The default is 'srd/<id>' in every bundle, so set " +
				"your own, e.g. " +
				"'<bundle>/<id>/{Actor}/{tick}'; placeholders are in spellkave_docs doc=lingering-hazard-zones.",
		})),
	}, { additionalProperties: false, description: "How often and how long the zone pulses." })),
	pulse: PULSE_PARAMS,
	per_target_gate: Type.Optional(Type.String({
		description: "Bool DSL expression checked for each actor on every pulse, e.g. the save 'd20 < 13'.",
	})),
}, {
	additionalProperties: false,
	description:
		"Marks a zone with a place state and applies `pulse` to each actor at the zone's place node at every " +
		"pulse, for lingering hazards.",
});

const CLOCK_EFFECT = Type.Object({
	primitive: Type.Literal("Clock"),
	tallies: Type.Array(
		Type.Object({
			resource: Type.String({
				description:
					"Resource changed on the caster. It must already exist in the scratch workspace, the live world " +
					"or the active target (create it with spellkave_define_resource).",
			}),
			predicate: Type.Optional(Type.String({
				description: "Bool DSL expression; when set, the tally adds `delta` (default '1') only while it is true.",
			})),
			delta: Type.Optional(Type.String({
				description:
					"Int DSL expression. Required without `predicate`, then it is the whole change, e.g. " +
					"\"d20 - actor.stat('srd/death_save_last_roll')\" to store a fresh roll.",
			})),
		}, { additionalProperties: false }),
		{ minItems: 1, description: "Changes to the caster's resources, applied in order before `thresholds`." },
	),
	thresholds: Type.Array(
		Type.Union([
			Type.Object({
				when: Type.String({ description: "Bool DSL expression read after the tallies, e.g. \"actor.stat('srd/death_save_failures') >= 3\"." }),
				apply_status: Type.String({ description: `Condition put on the caster. ${EXISTING_CONDITION_TEXT}` }),
			}, { additionalProperties: false }),
			Type.Object({
				when: Type.String({ description: "Bool DSL expression read after the tallies." }),
				remove_condition: Type.String({ description: `Condition removed from the caster. ${EXISTING_CONDITION_TEXT}` }),
				remove_condition_source: Type.Optional(Type.String({ description: REMOVE_SOURCE_TEXT })),
			}, { additionalProperties: false }),
		]),
		{
			minItems: 1,
			description:
				"Checks applied in order after all tallies; each whose `when` is true puts on or removes a condition " +
				"on the caster.",
		},
	),
	per_target_gate: Type.Optional(Type.String({ description: AFFORDANCE_GATE_TEXT })),
}, {
	additionalProperties: false,
	description:
		"A track on the caster itself, such as death saves: `tallies` update the caster's resources, then " +
		"`thresholds` add or remove conditions.",
});

export const DEFINE_BEHAVIOR_EFFECT_PARAMS = Type.Union([
	MODIFY_RESOURCE_EFFECT,
	SPAWN_EFFECT,
	INSCRIBE_EFFECT,
	APPLY_STATUS_EFFECT,
	REMOVE_CONDITION_EFFECT,
	ENV_STATE_EFFECT,
	OUTCOME_GRAPH_EFFECT,
	SCHEDULED_ZONE_EFFECT,
	CLOCK_EFFECT,
], {
	description: "What a successful use does. `primitive` chooses the effect, and each primitive takes only its own fields.",
});

export const DEFINE_BEHAVIOR_PARAMS = Type.Object({
	bundle: Type.Optional(
		Type.String({
			description:
				"Bundle of every generated row and prefix of the derived ids. Omit to use the session's default " +
				"bundle; without one the call fails.",
		}),
	),
	id: Type.String({
		description:
			"Key stem of the generated ids: capability '<bundle>/spell/<id>', action '<bundle>/cast_<id>' and the " +
			"outcome, affordance and consequence ids under the action id.",
	}),
	capability_id: Type.Optional(
		Type.String({
			description: "Capability id to use instead of '<bundle>/spell/<id>'; the action ids still follow `id`.",
		}),
	),
	action_prefix: Type.Optional(
		Type.String({
			description:
				"Prefix in the action id '<bundle>/<action_prefix><id>', default 'cast_'; '' gives '<bundle>/<id>'. " +
				"The outcome, affordance and consequence ids follow the action id.",
		}),
	),
	emit_capability: Type.Optional(
		Type.Boolean({
			description:
				"Default true. false reuses an existing capability instead of writing one; then set `capability_id` " +
				"to its id and call once, as a second call duplicates the grant.",
		}),
	),
	display_name: Type.Optional(
		Type.String({
			description:
				"Display name of the generated capability, action and affordance, default 'Cast ' plus the id in " +
				"title case, e.g. 'Cast Circle Of Death' for circle_of_death.",
		}),
	),
	description: Type.Optional(
		Type.String({
			description:
				"Description of the generated capability row only; text for players goes in `observation`.",
		}),
	),
	observation: Type.Optional(
		Type.String({
			description:
				"What a player is told after a successful use, written to the generated outcome. Up to 500 " +
				"characters; the only placeholders are {target_name}, {actor_name} and {place_name}.",
		}),
	),
	tags: Type.Optional(
		Type.Array(Type.String(), {
			description:
				"Full tag list for both the capability and the action, replacing the single action tag " +
				"`action_class` gives; repeat that tag here to keep it.",
		}),
	),
	communication_speech_act_id: Type.Optional(
		Type.String({
			description:
				"Speech act the generated outcome is marked with, e.g. 'directive'; the effect still applies.",
		}),
	),
	grant_to: Type.Array(Type.String(), {
		minItems: 1,
		description:
			"Entity keys of placed actors that get the capability, each at its own place node; the action is " +
			"built for the first. Each needs an actor_spatial_locations row with a place node, read from the " +
			"scratch workspace before the active target (place it with spellkave_place). Calling again replaces " +
			"the grants, so a key you leave out loses its grant.",
	}),
	offered_when: Type.Optional(
		Type.Object({
			range_m: Type.Optional(
				Type.Number({
					minimum: 0,
					description: "Reach in metres, default 0 (the caster's own place); e.g. 1.524 for 5 feet.",
				}),
			),
			target: Type.Optional(
				Type.Union([Type.Literal("self"), Type.Literal("place")], {
					description:
						"'self' lets the caster target itself. 'place' is accepted only with Spawn and Inscribe, which " +
						"act at the caster's location, and does not let the caster target itself. Spawn and Inscribe " +
						"need one of the two, and 'self' with them needs `cost`; Clock needs 'self'.",
				}),
			),
		}, { additionalProperties: false, description: "Reach and target of the action. Omit for the defaults." }),
	),
	action_class: Type.String({
		pattern: "\\S",
		description:
			"Tag of the generated action, stored as '<bundle>.<action_class>', e.g. 'spell'. Required even when " +
			"`tags` is set, which replaces it.",
	}),
	cost: Type.Optional(COST_PARAMS),
	effect: DEFINE_BEHAVIOR_EFFECT_PARAMS,
	// Def-level capability binding: an entity_definition_initial_capability row, so
	// every instance of the definition is born holding the capability (the server's
	// definition seeds), without a per-instance actor_capabilities grant.
	bind_to_definition: Type.Optional(
		Type.String({
			description:
				"Existing entity definition whose instances also get the capability, through an " +
				"entity_definition_initial_capability row, e.g. 'srd/monster/polar-bear'.",
		}),
	),
	// Proof instance: an actor of `bind_to_definition` with entities, actors and
	// actor_spatial_locations rows but no actor_capabilities row, so it can act only
	// through the inherited capability. Its satellites are cleared and replaced per
	// entity_key on a re-run.
	def_instance: Type.Optional(
		Type.Object({
			entity_key: Type.String({ description: "Key of the instance, e.g. 'srd/actor/polar-bear-def'." }),
			name: Type.String({ description: "Name of the instance." }),
			node: Type.Optional(
				Type.String({ description: "Place node of the instance; default the first `grant_to` actor's node." }),
			),
		}, {
			additionalProperties: false,
			description:
				"Places one actor of `bind_to_definition` without its own grant, to check that the definition " +
				"passes the capability on; requires `bind_to_definition`.",
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_define_behavior",
	label: "Define Behavior",
	description:
		"Write a whole ability in one call: a capability, an action with its affordance, outcome and " +
		"consequence, and the effect chosen by `effect.primitive`, granted to every actor in `grant_to`. Use " +
		"it for spells, attacks and other abilities granted to actors; use spellkave_define_action_verb for an " +
		"action chain on an existing capability with your own frame writes and no grant, " +
		"spellkave_define_affordance for an affordance at an existing niche that holders of an existing " +
		"capability trigger, and spellkave_write_rows for single rows of any kind. Ids derive from `bundle`, " +
		"`id` and `action_prefix`; calling again replaces the earlier rows only while `action_prefix`, " +
		"`capability_id`, `bind_to_definition`, `def_instance.entity_key` and `effect.primitive` stay the " +
		"same. Resources, conditions and entity definitions the effect names must already exist. Rows go to " +
		"the scratch workspace and the result counts them; without a target any diagnostic blocks the save, " +
		"with one only fatal diagnostics do, and spellkave_apply_manifest_delta applies them.",
	executionMode: "sequential",
	roles: ["AUTHOR"],
	admission: {
		anyOf: [
			{ kind: "all", capabilities: ["frontier.apply_manifest"] },
			{ kind: "publisher" },
		],
		ports: [],
	},
	parameters: DEFINE_BEHAVIOR_PARAMS,
	// Run against an offline workspace in @spellkave/author-tools' contract-examples test
	// and, in order, by the generated AUTHOR tool reference after spellkave_place's
	// examples, which create aoe_blast/caster_1.
	examples: [
		{
			description:
				"Area damage with a save: action aoe_blast/cast_firebloom writes '0 - 1d6' to each actor at " +
				"caster_1's node, gated per actor by 'd20 < 13', and creates the cost pool aoe_blast/slot.",
			args: {
				bundle: "aoe_blast",
				id: "firebloom",
				grant_to: ["aoe_blast/caster_1"],
				action_class: "spell",
				cost: { pool: "aoe_blast/slot", amount: 1 },
				effect: {
					primitive: "ModifyResource",
					resource: "aoe_blast/hp",
					delta: "0 - 1d6",
					shape: { id: "core/area/node_ball", radius: 0 },
					per_target_gate: "d20 < 13",
				},
			},
		},
		{
			description:
				"A hit and a miss branch: action aoe_blast/cast_acid_arrow gets one outcome per branch, guarded by " +
				"'d20 >= 13' and the '1 == 1' fallback, writing '0 - 4d4' and '0 - 2d4'.",
			args: {
				bundle: "aoe_blast",
				id: "acid_arrow",
				grant_to: ["aoe_blast/caster_1"],
				action_class: "spell",
				effect: {
					primitive: "OutcomeGraph",
					branches: [
						{ node: "hit", guard: "d20 >= 13", resource: "aoe_blast/hp", delta: "0 - 4d4" },
						{ node: "miss", guard: "1 == 1", resource: "aoe_blast/hp", delta: "0 - 2d4" },
					],
				},
			},
		},
	],
});

export const INITIAL_STATE_PARAMS = Type.Object({
	state: Type.String({
		description:
			"object_state_definitions OR resource_definitions state_id (MF-VAL-253 accepts either catalog) " +
			"seeded as an object_state row onto every placed instance of this entity_def. Visibility " +
			"caveat: a resource-only id has no default_visibility authoring surface, so the seeded row " +
			"falls back to Public — author a parallel object_state_definitions row when Local/Hidden " +
			"visibility is wanted.",
	}),
	value_bool: Type.Optional(
		Type.Boolean({
			description:
				"Bool carrier (schema default true when neither value_int nor value_text is set). Carrier " +
				"precedence at commit: value_int > value_text > value_bool.",
		}),
	),
	value_int: Type.Optional(
		Type.Integer({ description: "Int carrier — highest commit precedence." }),
	),
	value_text: Type.Optional(
		Type.String({
			description: "Text carrier — commit precedence between value_int and value_bool.",
		}),
	),
}, { additionalProperties: false });

export const INITIAL_CAPABILITY_PARAMS = Type.Object({
	capability: Type.String({
		description:
			"capability_definitions capability_id granted unconditionally to every placed instance of this " +
			"entity_def (an entity_definition_initial_capability seed row).",
	}),
	extent_kind_ref: Type.Optional(
		Type.String({
			description:
				"Authored extent kind for this innate grant; preserve the same paired kind/ref contract as actor_capabilities. Omit both fields for an unscoped grant.",
		}),
	),
	extent_ref: Type.Optional(
		Type.String({
			description:
				"Extent reference paired with extent_kind_ref, copied to every spawned instance's innate capability grant.",
		}),
	),
}, { additionalProperties: false });

export const INITIAL_CONDITION_PARAMS = Type.Object({
	condition: Type.String({
		description:
			"condition_definitions condition_definition_id seeded onto every placed instance of this entity_def.",
	}),
	duration_ticks: Type.Optional(
		Type.Integer({
			minimum: 0,
			description: "Ticks until auto-expiry; 0 or omitted = permanent (schema default 0).",
		}),
	),
}, { additionalProperties: false });

export const INITIAL_CONTAINMENT_PARAMS = Type.Object({
	contained_entity_def_id: Type.String({
		description:
			"entity_def_id of the child instance spawned and carried loose (entity_containment, slot_id = '') " +
			"on every placed/spawned instance of this entity_def (an entity_definition_initial_containment " +
			"seed row). Structural, not a flat-value copy: the child's OWN initial_* seeds apply to it first " +
			"(recursion). The containment/equipment graph is cycle-checked server-side (MF-VAL-314) at admission.",
	}),
	quantity: Type.Optional(
		Type.Integer({
			minimum: 0,
			description:
				"Stack-vs-instance-count rule (ADR-0028 D-6): when the contained definition is stackable, ONE " +
				"instance is spawned carrying this as its stack count; otherwise this many separate instances " +
				"are spawned. Default 1.",
		}),
	),
}, { additionalProperties: false });

export const INITIAL_EQUIPMENT_PARAMS = Type.Object({
	equipped_entity_def_id: Type.String({
		description:
			"entity_def_id of the child instance spawned and equipped into `slot_id` on every placed/spawned " +
			"instance of this entity_def (an entity_definition_initial_equipment seed row) — a child, one slot, " +
			"implicit quantity 1. The containment/equipment graph is cycle-checked server-side (MF-VAL-314) at " +
			"admission, and the equipped definition's slot_compatibility_predicate is checked at commit " +
			"(MF-VAL-311/-312/-313).",
	}),
	slot_id: Type.String({
		description: "equipment_slot_definitions slot_id the spawned child is equipped into.",
	}),
}, { additionalProperties: false });

export const DEFINE_ENTITY_TYPE_PARAMS = Type.Object({
	bundle: Type.Optional(
		Type.String({
			description:
				"bundle_id stamped on every generated row. Omit to fall back to `context.defaultBundle` (#1968 smart default).",
		}),
	),
	id: Type.String({
		description:
			"Local entity_def_id stem; the full id is '<bundle>/<id>' (e.g. bundle='core', id='item/sword' -> " +
			"'core/item/sword'). May itself contain '/' for sub-namespacing (matches the corpus convention, e.g. " +
			"'npc/caravan', 'class/barbarian').",
	}),
	display_name: Type.Optional(
		Type.String({
			description:
				"entity_definitions.display_name. Omit to derive a title-cased `id` (#1968 smart default).",
		}),
	),
	description: Type.Optional(
		Type.String({
			description:
				"entity_definitions.description (#1968 first-class column). PLAYER-REACHABLE: " +
				"Item detail reads fall back to this " +
				"column whenever a placed instance has no per-instance `entity_description` row, so " +
				"it must hold only what any observer may plausibly know on sight — never stat-block " +
				"numbers, hidden mechanics, or spoilers. Stat-block/rules prose belongs in an " +
				"`srd.text` `metadata_attachments` row instead, which keeps it out of description-" +
				"reading tool responses — but that is not an access-control boundary today (audience " +
				"enforcement doesn't exist yet, see metadata-attachments.md).",
		}),
	),
	tags: Type.Optional(
		Type.Array(Type.String(), { description: "One entity_definition_tag row per tag." }),
	),
	stackable: Type.Optional(
		Type.Boolean({
			description:
				"entity_definitions.stackable — may authored instances use quantity>1 (default false).",
		}),
	),
	lineage_id: Type.Optional(
		Type.String({ description: "entity_definitions.lineage_id (default '')." }),
	),
	affordance_seed_id: Type.Optional(
		Type.String({ description: "entity_definitions.affordance_seed_id (default '')." }),
	),
	on_consume_consequence_id: Type.Optional(
		Type.String({ description: "entity_definitions.on_consume_consequence_id (default '')." }),
	),
	on_destroy_consequence_id: Type.Optional(
		Type.String({ description: "entity_definitions.on_destroy_consequence_id (default '')." }),
	),
	grants_capability_while_equipped: Type.Optional(
		Type.String({
			description:
				"CSV capability ids granted to the bearer while it equips an entity of this definition (default '').",
		}),
	),
	grants_capability_while_present_in_location: Type.Optional(
		Type.String({
			description:
				"CSV capability ids granted to entities at locations where an entity of this definition is " +
				"present (default '').",
		}),
	),
	slot_compatibility_predicate: Type.Optional(
		Type.String({
			description:
				"Closed three-form slot-compatibility grammar (not spellkave-dsl); '' or 'true' means any slot, 'false' means none, slot_id == <quoted id> means only that slot.",
		}),
	),
	initial_states: Type.Optional(
		Type.Array(INITIAL_STATE_PARAMS, {
			description:
				"entity_definition_initial_state rows — seeded onto every placed instance at admission/spawn.",
		}),
	),
	initial_capabilities: Type.Optional(
		Type.Array(INITIAL_CAPABILITY_PARAMS, {
			description: "entity_definition_initial_capability rows — innate capability grants.",
		}),
	),
	initial_conditions: Type.Optional(
		Type.Array(INITIAL_CONDITION_PARAMS, {
			description:
				"entity_definition_initial_condition rows — conditions born active on every placed instance.",
		}),
	),
	initial_containment: Type.Optional(
		Type.Array(INITIAL_CONTAINMENT_PARAMS, {
			description:
				"entity_definition_initial_containment rows — each spawns a child instance carried loose (no " +
				"equipment slot) on every placed/spawned instance. Structural, not a flat-value copy; MF-VAL-314 " +
				"cycle-checked server-side at admission (not duplicated here).",
		}),
	),
	initial_equipment: Type.Optional(
		Type.Array(INITIAL_EQUIPMENT_PARAMS, {
			description:
				"entity_definition_initial_equipment rows — each spawns a child instance and equips it into the " +
				"named slot on every placed/spawned instance. Structural, not a flat-value copy; MF-VAL-314 " +
				"cycle-checked server-side at admission (not duplicated here).",
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_define_entity_type",
	label: "Define Entity Type (verb)",
	description: "Author ONE entity_definitions catalog blueprint (+ its entity_definition_tag/initial_state/initial_capability/initial_condition/initial_containment/initial_equipment satellites) in a single call — the #1968 53%-of-authored-rows cluster, folding what would otherwise be a per-tag/per-seed spellkave_write_rows call each. Self-scaffolds the [[bundles]] header if `bundle` has none yet. This authors the CATALOG blueprint only (placement tools instantiate entities that may reference it via entity_def). #1968 workspace idempotency: re-authoring the SAME bundle+id REPLACES the row + EVERY satellite wholesale (fewer tags/seeds on a re-run means the stale ones are gone, not left behind). initial_containment/initial_equipment are structural (each spawns a child instance), not a flat-value copy like the other three satellites — the equipment/containment graph is cycle-checked server-side (MF-VAL-314) at admission, not re-validated here.",
	executionMode: "sequential",
	roles: ["AUTHOR"],
	admission: {
		anyOf: [
			{ kind: "all", capabilities: ["frontier.apply_manifest"] },
			{ kind: "publisher" },
		],
		ports: [],
	},
	parameters: DEFINE_ENTITY_TYPE_PARAMS,
});

export const ROLL_TABLE_ENTRY_PARAMS = Type.Object({
	result_ref: Type.String({
		description: "roll_table_entries.result_ref — the drawn value/reference text for this entry.",
	}),
	weight: Type.Optional(
		Type.Integer({ minimum: 0, maximum: 4294967295, description: "roll_table_entries.weight (default 1)." }),
	),
	tags: Type.Optional(
		Type.Array(Type.String(), {
			description: "One roll_table_entry_tag row per tag, for THIS entry.",
		}),
	),
}, { additionalProperties: false });

export const DEFINE_ROLL_TABLE_PARAMS = Type.Object({
	bundle: Type.Optional(
		Type.String({
			description:
				"bundle_id stamped on every generated row (roll_table_entries excepted — that row kind carries no " +
				"bundle_id column). Omit to fall back to `context.defaultBundle` (#1968 smart default).",
		}),
	),
	id: Type.String({
		description:
			"Local roll_table_id stem; the full id is '<bundle>/<id>' (e.g. bundle='core', id='d20' -> 'core/d20').",
	}),
	display_name: Type.Optional(
		Type.String({
			description:
				"roll_tables.display_name. Omit to derive a title-cased `id` (#1968 smart default).",
		}),
	),
	result_kind: Type.String({
		description:
			"roll_tables.result_kind — an open string (the corpus already uses more than one value, e.g. 'int', " +
			"'outcome_graph'); no closed PoC enum.",
	}),
	description: Type.Optional(
		Type.String({ description: "roll_tables.description (#1968 first-class column)." }),
	),
	tags: Type.Optional(
		Type.Array(Type.String(), { description: "One roll_table_tag row per tag." }),
	),
	entries: Type.Array(ROLL_TABLE_ENTRY_PARAMS, {
		description:
			"One row per entry, in AUTHORED order. `authored_order` (1-based) and `roll_table_entry_id` " +
			"('<roll_table_id>:<authored_order>') are BOTH derived from array position + the parent id, matching " +
			"the corpus convention verbatim — never hand-specified.",
	}),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_define_roll_table",
	label: "Define Roll Table (verb)",
	description: "Author ONE roll_tables row + its ordered roll_table_entries (+ roll_table_tag/roll_table_entry_tag satellites) in a single call. Self-scaffolds the [[bundles]] header if `bundle` has none yet. #1968 workspace idempotency: re-authoring the SAME bundle+id REPLACES the row + EVERY satellite wholesale (fewer/reordered entries on a re-run means the stale ones are gone, not left behind).",
	executionMode: "sequential",
	roles: ["AUTHOR"],
	admission: {
		anyOf: [
			{ kind: "all", capabilities: ["frontier.apply_manifest"] },
			{ kind: "publisher" },
		],
		ports: [],
	},
	parameters: DEFINE_ROLL_TABLE_PARAMS,
});

export const CONDITION_HOOK_PARAMS = Type.Object({
	event_kind: Type.String({
		description: "condition_definitions.hooks[].event_kind, e.g. 'Layer2.ApplyConsequence'.",
	}),
	detail_filter_source: Type.Optional(
		Type.String({
			description:
				"Inline-DSL Bool sub-expression gating which event instances this hook fires for. Passed through " +
				"verbatim (single-parse discipline is the server's job, not this verb's).",
		}),
	),
	expression_source: Type.Optional(
		Type.String({
			description:
				"Inline-DSL Int sub-expression evaluated when the hook fires. Passed through verbatim.",
		}),
	),
}, { additionalProperties: false });

export const REMOVE_POLICY_PARAMS = Type.Object({
	id: Type.String({
		description:
			"The FULL condition_remove_policy_definitions policy_id (cross-bundle vocabulary — e.g. " +
			"'core/remove_policy/independent_lifetime'; NOT bundle-prefixed by this verb, unlike `id`).",
	}),
	display_name: Type.Optional(
		Type.String({
			description:
				"condition_remove_policy_definitions.display_name. Omit to derive a title-cased `id` (#1968 smart default).",
		}),
	),
	remove_predicate_source: Type.String({
		description:
			"DSL Bool expression; the removal path evaluates this instead of branching on the policy id.",
	}),
}, { additionalProperties: false });

export const STACKING_PARAMS = Type.Object({
	id: Type.String({
		description:
			"The FULL stacking_discipline_definitions discipline_id (cross-bundle vocabulary — e.g. " +
			"'core/stacking/single'; NOT bundle-prefixed by this verb, unlike `id`).",
	}),
	display_name: Type.Optional(
		Type.String({
			description:
				"stacking_discipline_definitions.display_name. Omit to derive a title-cased `id` (#1968 smart default).",
		}),
	),
	stack_count_outcome_source: Type.String({
		description:
			"Int-valued DSL expression over the existing row state (facts: stack_count, expires_at_tick, world_tick).",
	}),
	expires_at_tick_outcome_source: Type.String({
		description: "Int-valued DSL expression; -1 means 'leave the existing expiry unchanged'.",
	}),
}, { additionalProperties: false });

export const DEFINE_MODIFIER_TARGET_PARAMS = Type.Object({
	bundle: Type.Optional(
		Type.String({ description: "Owning bundle_id. Omit to use context.defaultBundle." }),
	),
	target_id: Type.String({
		minLength: 1,
		description: "Exact modifier_target_definitions.target_id; never bundle-prefixed by this tool.",
	}),
	display_name: Type.Optional(
		Type.String({ description: "Display name; omit to derive a title-cased target_id." }),
	),
	shape: Type.Union([Type.Literal("Numeric"), Type.Literal("Mode"), Type.Literal("Reference")], {
		description:
			"Fold algebra: Numeric adds, multiplies, sets and supports replacement/advantage/disadvantage; Mode combines advantage/disadvantage; Reference accepts Replace naming a consequence template.",
	}),
	roll_axis: Type.Optional(
		Type.Union([Type.Literal("Target"), Type.Literal("Actor")], {
			description:
				"Target selects rolls against the condition bearer, and Actor selects rolls the bearer makes. Omit for no roll routing (including action-specific actor scopes). Reference targets cannot set an axis.",
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_define_modifier_target",
	label: "Define Modifier Target (verb)",
	description: "Author ONE modifier_target_definitions row in the authoring bundle. target_id is exact and never qualified. Choose Numeric, Mode or Reference composition and optionally Target (rolls against bearer) or Actor (rolls by bearer) routing; Reference cannot set roll_axis. Omit roll_axis for no roll routing, including action-specific actor scopes. Repeating the same target_id in the same workspace bundle replaces its row; a visible workspace or target row owned by another bundle is refused, naming its owner and directing the author to add it to depends_on or pick another id. No modifier targets are silently created. Define each target before a condition modifier names it; targets in the transitive depends_on closure may be reused. Self-scaffolds the bundle header if absent.",
	executionMode: "sequential",
	roles: ["AUTHOR"],
	admission: {
		anyOf: [
			{ kind: "all", capabilities: ["frontier.apply_manifest"] },
			{ kind: "publisher" },
		],
		ports: [],
	},
	parameters: DEFINE_MODIFIER_TARGET_PARAMS,
});

export const MODIFIER_PARAMS = Type.Object({
	id: Type.String({ description: "Local modifier_templates id stem; full id '<bundle>/<id>'." }),
	display_name: Type.Optional(
		Type.String({
			description:
				"modifier_templates.display_name. Omit to derive a title-cased `id` (#1968 smart default).",
		}),
	),
	applies_to: Type.String({
		description:
			"modifier_templates.applies_to — the composition-axis vocabulary id (an authored " +
			"modifier_target_definitions row in this bundle or its depends_on closure; define it first with spellkave_define_modifier_target; open string).",
	}),
	modifier_expression_source: Type.String({
		description: "DSL expression producing the modifier's magnitude.",
	}),
	predicate_source: Type.Optional(
		Type.String({ description: "DSL Bool gate; '' (default) means always-active." }),
	),
	priority: Type.Optional(
		Type.Integer({
			minimum: -2147483648,
			maximum: 2147483647,
			description: "modifier_templates.priority (default 0).",
		}),
	),
	delta_kind: Type.Optional(
		Type.Union(
			[
				Type.Literal("Advantage"),
				Type.Literal("Disadvantage"),
				Type.Literal("Plus"),
				Type.Literal("Times"),
				Type.Literal("FlatSet"),
				Type.Literal("Replace"),
			],
			{
				description:
					"modifier_templates.delta_kind (default 'Plus') — the validator's OWN closed vocabulary " +
					"(MF-VAL-243), not a PoC-narrower enum.",
			},
		),
	),
	replace_template_id: Type.Optional(
		Type.String({
			description:
				"Required (by the validator) when delta_kind='Replace' — the modifier_template id this one replaces.",
		}),
	),
	tags: Type.Optional(
		Type.Array(Type.String(), {
			description: "One modifier_template_tag row per tag, for THIS modifier.",
		}),
	),
}, { additionalProperties: false });

export const DEFINE_CONDITION_PARAMS = Type.Object({
	bundle: Type.Optional(
		Type.String({
			description:
				"bundle_id stamped on every generated row. Omit to fall back to `context.defaultBundle` (#1968 smart default).",
		}),
	),
	id: Type.String({ description: "Local condition_definition_id stem; full id '<bundle>/<id>'." }),
	display_name: Type.Optional(
		Type.String({
			description:
				"condition_definitions.display_name. Omit to derive a title-cased `id` (#1968 smart default).",
		}),
	),
	description: Type.Optional(
		Type.String({ description: "condition_definitions.description (#1968 first-class column)." }),
	),
	tags: Type.Optional(
		Type.Array(Type.String(), { description: "One condition_definition_tag row per tag." }),
	),
	gate_predicate_source: Type.Optional(
		Type.String({
			description:
				"DSL Bool expression gating condition-triggered modifier application (default '').",
		}),
	),
	observable: Type.Optional(
		Type.Boolean({ description: "condition_definitions.observable (default true)." }),
	),
	grants_capability_while_active: Type.Optional(
		Type.Array(Type.String(), {
			description:
				"Capability ids GRANTED to the bearer while this condition is active (default []). Enforced in capability_ids_for_actor; use this rather than a status when the thing granted is an ability to act, because affordance_template.capability_id is a structural gate a status cannot reproduce.",
		}),
	),
	suppresses_capability_while_active: Type.Optional(
		Type.Array(Type.String(), {
			description:
				"Capability ids SUPPRESSED on the bearer AS AN ACTOR while this condition is active (default []). Suppression beats a grant of the same id. Applies to the bearer's own attempts to act only — it never makes the bearer an illegal TARGET, so a spell like Speak with Dead stays authorable against a corpse that cannot itself speak.",
		}),
	),
	implies: Type.Optional(
		Type.Array(Type.String(), {
			description:
				"condition_definitions.implies — cascade edges (each id is ALSO applied when this condition is applied).",
		}),
	),
	hooks: Type.Optional(
		Type.Array(CONDITION_HOOK_PARAMS, { description: "condition_definitions.hooks[]." }),
	),
	remove_time_policy: Type.Optional(
		Type.String({
			description:
				"condition_definitions.remove_time_policy — REFERENCE an existing policy id (default " +
				"'core/remove_policy/independent_lifetime'). Pass `remove_policy` instead to ALSO author the row.",
		}),
	),
	remove_policy: Type.Optional(REMOVE_POLICY_PARAMS),
	stacking_rule: Type.Optional(
		Type.String({
			description:
				"condition_definitions.stacking_rule — REFERENCE an existing discipline id (default " +
				"'core/stacking/single'). Pass `stacking` instead to ALSO author the row.",
		}),
	),
	stacking: Type.Optional(STACKING_PARAMS),
	modifier_template_id: Type.Optional(
		Type.String({
			description:
				"condition_definitions.modifier_template_id — REFERENCE an existing modifier (default ''). Omit " +
				"when `modifiers` has EXACTLY one entry (auto-wired to it); REQUIRED when `modifiers` has more " +
				"than one entry (which one is the FK, otherwise ambiguous).",
		}),
	),
	modifiers: Type.Optional(
		Type.Array(MODIFIER_PARAMS, {
			description:
				"modifier_templates rows (+ their modifier_template_tag satellites) authored in this call.",
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_define_condition",
	label: "Define Condition (verb)",
	description: "Author ONE condition_definitions row (+ condition_definition_tag satellites) in a single call, optionally ALSO authoring the condition_remove_policy_definitions/stacking_discipline_definitions vocabulary rows it references (shared cross-condition vocabulary — upserted by their OWN id, never duplicated, mirroring the server's own upsert-in-place discipline for these two kinds, ADR-0085) and any modifier_templates (+ modifier_template_tag) it needs (also upserted by their own modifier_template_id). DSL-bearing fields (gate_predicate_source, hooks[]._source, remove_predicate_source, *_outcome_source, predicate_source, modifier_expression_source) are passed through as free text verbatim — single-parse discipline is the server's job. Nonempty modifiers[].applies_to must name an explicitly authored target in this bundle or its transitive depends_on closure; otherwise refuses before writing and names spellkave_define_modifier_target. Self-scaffolds the [[bundles]] header if `bundle` has none yet. #1968 workspace idempotency: re-authoring the SAME bundle+id REPLACES the condition row + its tag satellites wholesale (fewer tags on a re-run means the stale ones are gone, not left behind).",
	executionMode: "sequential",
	roles: ["AUTHOR"],
	admission: {
		anyOf: [
			{ kind: "all", capabilities: ["frontier.apply_manifest"] },
			{ kind: "publisher" },
		],
		ports: [],
	},
	parameters: DEFINE_CONDITION_PARAMS,
});

export const NICHE_ATTACHMENT_PARAMS = Type.Object({
	node: Type.Optional(
		Type.String({
			description:
				"spatial_niche_attachments.place_node_id — an authored place_node id. EXACTLY ONE of `node`/`edge` " +
				"must be set per attachment (the two authored attachment shapes the corpus actually uses).",
		}),
	),
	edge: Type.Optional(
		Type.Integer({
			minimum: 0,
			description:
				"spatial_niche_attachments.place_edge_id — a place_edge numeric id (0 is the SpacetimeDB 'every " +
				"edge' wildcard convention, e.g. a global passable-portal gate). EXACTLY ONE of `node`/`edge`.",
		}),
	),
	visibility: Type.Optional(
		Type.String({ description: "spatial_niche_attachments.visibility (default 'Public')." }),
	),
	condition_bool: Type.Optional(
		Type.Boolean({ description: "spatial_niche_attachments.condition_bool (default true)." }),
	),
	ecological_invariant: Type.Optional(
		Type.Boolean({
			description: "spatial_niche_attachments.ecological_invariant (default false).",
		}),
	),
}, { additionalProperties: false });

export const DEFINE_NICHE_PARAMS = Type.Object({
	bundle: Type.Optional(
		Type.String({
			description:
				"bundle_id stamped on every generated row. Omit to fall back to `context.defaultBundle` (#1968 smart default).",
		}),
	),
	id: Type.String({ description: "Local niche_id stem; full id '<bundle>/<id>'." }),
	display_name: Type.Optional(
		Type.String({
			description:
				"niche_definitions.display_name. Omit to derive a title-cased `id` (#1968 smart default).",
		}),
	),
	description: Type.String({
		description:
			"niche_definitions.description — REQUIRED (unlike every OTHER verb's optional `description?`): " +
			"NicheDefinitionRow kept its own PRE-EXISTING required description column through the #1968 " +
			"description-column decision (no `#[serde(default)]` in the schema); omitting it would author an " +
			"invalid row, not merely a less-documented one.",
	}),
	tags: Type.Optional(
		Type.Array(Type.String(), { description: "One niche_definition_tag row per tag." }),
	),
	predicate_source: Type.Optional(
		Type.String({
			description:
				"DSL Bool predicate (default '' = trivially-true, matches any candidate target).",
		}),
	),
	attachments: Type.Optional(
		Type.Array(NICHE_ATTACHMENT_PARAMS, {
			description: "spatial_niche_attachments rows binding this niche to place nodes/edges.",
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_define_niche",
	label: "Define Niche (verb)",
	description: "Author ONE niche_definitions row (+ niche_definition_tag satellites, + spatial_niche_attachments binding it to place nodes/edges) in a single call. Self-scaffolds the [[bundles]] header if `bundle` has none yet. NOTE: an attachment referencing a BOOTSTRAP-seeded niche (one with no niche_definitions row of its own in any bundle, e.g. core's 'core/passable_portal') cannot be authored through THIS verb (it always emits a niche_definitions parent row) — use spellkave_write_rows for a standalone spatial_niche_attachments row in that case. #1968 workspace idempotency: re-authoring the SAME bundle+id REPLACES the row + EVERY satellite wholesale (fewer tags/attachments on a re-run means the stale ones are gone, not left behind).",
	executionMode: "sequential",
	roles: ["AUTHOR"],
	admission: {
		anyOf: [
			{ kind: "all", capabilities: ["frontier.apply_manifest"] },
			{ kind: "publisher" },
		],
		ports: [],
	},
	parameters: DEFINE_NICHE_PARAMS,
});

export const DEFINE_AFFORDANCE_PARAMS = Type.Object({
	bundle: Type.Optional(
		Type.String({
			description:
				"bundle_id stamped on every generated row. Omit to fall back to `context.defaultBundle` (#1968 smart default).",
		}),
	),
	id: Type.String({
		description:
			"Local affordance key stem — derives template_id '<bundle>/<id>/affordance' and outcome_template_id " +
			"'<bundle>/<id>/outcome'.",
	}),
	niche_id: Type.String({
		description:
			"affordance_templates.niche_id — an ALREADY-authored niche_definitions id (workspace, live, or the " +
			"active target, e.g. via spellkave_define_niche) this call never creates — the trigger surface (a " +
			"trap/trigger niche, e.g. a pressure plate).",
	}),
	capability_id: Type.String({
		description:
			"affordance_templates.capability_id — an ALREADY-authored capability_definitions id (workspace, live, " +
			"or the active target, e.g. 'core/walk') this call never creates — the pre-existing capability any " +
			"qualifying actor already holds (no NEW grant is authored by this call).",
	}),
	display_name: Type.Optional(
		Type.String({
			description:
				"Overrides the derived title-cased `id` for BOTH the outcome and affordance rows.",
		}),
	),
	predicate_source: Type.Optional(
		Type.String({
			description:
				"affordance_templates.predicate_source — the deterministic ELIGIBILITY gate for whether this " +
				"affordance offers (e.g. a capability/state check like 'target.stat(\"srd/ac\") >= 1'). A " +
				"stochastic comparison here (e.g. 'd20 >= 13') is treated as satisfied at materialise time and " +
				"never gates offer (#1891) — author dice on the action's resolution_predicate_source " +
				"(resolution_mode = 'Stochastic') instead. Omit for an ungated trigger (predicate_bool = true).",
		}),
	),
	range_m: Type.Optional(
		Type.Number({
			description: "affordance_templates.range_m (ADR-0053 metric embedding). Default 0.",
		}),
	),
	outcome_expression_source: Type.Optional(
		Type.String({
			description:
				"outcome_templates.outcome_expression_source — invokes a pre-authored effect (e.g. " +
				"\"invoke_outcome_graph('<bundle>/<id>/graph')\"). Exactly ONE of `outcome_expression_source`/" +
				"`manipulation_action_id` is required — an affordance with neither would trigger nothing.",
		}),
	),
	manipulation_action_id: Type.Optional(
		Type.String({
			description:
				"outcome_templates.manipulation_action_id — executes a pre-authored action_definitions row " +
				"instead (the darkness-consumer idiom, packages/spellkave-srd/src/author/author-darkness.ts's `act_in_dark`). Exactly " +
				"ONE of `outcome_expression_source`/`manipulation_action_id` is required.",
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_define_affordance",
	label: "Define Affordance (verb)",
	description: "#1968 verb-UX round 6: author ONE niche-triggered ENVIRONMENTAL affordance — an outcome_templates row + an affordance_templates row referencing an ALREADY-authored `niche_id`/`capability_id` — in a single call, with NO actor grant (contrast spellkave_define_behavior, which always binds a capability to a `grant_to` caster). The US5-7 live-dungeon pressure-plate trap shape: 'any actor holding an existing capability (e.g. core/walk) that steps onto an existing niche triggers this'. Self-scaffolds the [[bundles]] header if `bundle` has none yet. #1968 workspace idempotency: re-authoring the SAME bundle+id REPLACES both rows wholesale.",
	executionMode: "sequential",
	roles: ["AUTHOR"],
	admission: {
		anyOf: [
			{ kind: "all", capabilities: ["frontier.apply_manifest"] },
			{ kind: "publisher" },
		],
		ports: [],
	},
	parameters: DEFINE_AFFORDANCE_PARAMS,
});

export const DEFINE_CAPABILITY_PARAMS = Type.Object({
	bundle: Type.Optional(
		Type.String({
			description:
				"bundle_id stamped on every generated row. Omit to fall back to `context.defaultBundle` (#1968 smart default).",
		}),
	),
	id: Type.String({
		description:
			"Local capability_id stem; the full id is '<bundle>/<id>' (e.g. bundle='core', id='walk' -> " +
			"'core/walk'). A handful of corpus capability ids are DELIBERATELY cross-namespace (e.g. " +
			"'frontier.apply_manifest' under bundle_id='core') — this verb always derives '<bundle>/<id>', so a " +
			"cross-namespace id stays on spellkave_write_rows (mirrors spellkave_define_entity_type's own " +
			"cross-namespace carve-out).",
	}),
	actor_kind: Type.String({
		description:
			"capability_definitions.actor_kind — an open string (the corpus already uses more than one value, " +
			"e.g. 'entity', 'operator'); no closed PoC enum.",
	}),
	display_name: Type.Optional(
		Type.String({
			description:
				"capability_definitions.display_name. Omit to derive a title-cased `id` (#1968 smart default).",
		}),
	),
	description: Type.String({
		description:
			"capability_definitions.description — REQUIRED (unlike every OTHER verb's optional `description?`): " +
			"CapabilityDefinitionRow kept its own PRE-EXISTING required description column through the #1968 " +
			"description-column decision (no `#[serde(default)]` in the schema); omitting it would author an " +
			"invalid row, not merely a less-documented one (same carve-out as spellkave_define_niche's own " +
			"required `description`).",
	}),
	default_visibility: Type.Optional(
		Type.String({
			description:
				"capability_definitions.default_visibility — the ADR-0120 read-visibility default concrete grants " +
				"inherit unless overridden. Omit to default 'Public' (#1968 smart default — matches the schema's " +
				"own `default_public()` serde default).",
		}),
	),
	tags: Type.Optional(
		Type.Array(Type.String(), { description: "One capability_definition_tag row per tag." }),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_define_capability",
	label: "Define Capability (verb)",
	description: "Author ONE capability_definitions row (+ capability_definition_tag satellites) in a single call — the #1968 verb-UX round's named missing bare-vocabulary verb. Self-scaffolds the [[bundles]] header if `bundle` has none yet. capability_definitions is referenced from MANY affordance_templates/action_definitions rows (not satellite-owned by a single parent) — those stay on spellkave_write_rows/spellkave_define_behavior, whichever fits the calling context. #1968 workspace idempotency: re-authoring the SAME bundle+id REPLACES the row + its tag satellite wholesale (fewer tags on a re-run means the stale ones are gone, not left behind).",
	executionMode: "sequential",
	roles: ["AUTHOR"],
	admission: {
		anyOf: [
			{ kind: "all", capabilities: ["frontier.apply_manifest"] },
			{ kind: "publisher" },
		],
		ports: [],
	},
	parameters: DEFINE_CAPABILITY_PARAMS,
});

export const DEFINE_CONSEQUENCE_PARAMS = Type.Object({
	bundle: Type.Optional(
		Type.String({
			description:
				"bundle_id stamped on the consequence_templates row. Omit to fall back to `context.defaultBundle` " +
				"(#1968 smart default).",
		}),
	),
	id: Type.String({
		description:
			"Local consequence_template_id stem; the full id is '<bundle>/<id>' (e.g. bundle='core', " +
			"id='pickup/success' -> 'core/pickup/success').",
	}),
	effect_ref: Type.Optional(
		Type.String({
			description:
				"consequence_templates.effect_refs_csv — an already-authored effect_definitions id this " +
				"consequence invokes (e.g. a scheduled-zone/summon effect). The corpus never joins more than one " +
				"id here despite the column's '_csv' name — a single ref, not a real CSV list. Omit for a " +
				"consequence with no effect_definitions reference.",
		}),
	),
	description: Type.Optional(
		Type.String({ description: "consequence_templates.description (#1968 first-class column)." }),
	),
	frame_writes: Type.Optional(
		Type.Array(
			Type.Union([Type.Record(Type.String(), Type.Unknown()), Type.Literal("BreakPlaceSeal")]),
			{
				description:
					"consequence_frame_writes rows, in AUTHORED order — each a raw FrameWriteOp body object or the unit string BreakPlaceSeal (e.g. " +
					"{Inscribe: {...}}, {ModifyResource: {...}}, {PickupTargetItem: {...}}), mirroring " +
					"spellkave_write_rows' own untyped row shape (the closed Rust FrameWriteOp enum is never modeled " +
					"in TypeBox here). `ordinal` (0-based) is derived from array position — never hand-specified.",
			},
		),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_define_consequence",
	label: "Define Consequence (verb)",
	description: "Author ONE consequence_templates row (+ its consequence_frame_writes satellites, in authored order) in a single call, with NO actor grant (contrast spellkave_define_behavior, which always binds its generated consequence to a `grant_to` caster's action cluster). Self-scaffolds the [[bundles]] header if `bundle` has none yet. #1968 workspace idempotency: re-authoring the SAME bundle+id REPLACES the row + every consequence_frame_writes row wholesale (fewer frame_writes on a re-run means the stale ones are gone, not left behind).",
	executionMode: "sequential",
	roles: ["AUTHOR"],
	admission: {
		anyOf: [
			{ kind: "all", capabilities: ["frontier.apply_manifest"] },
			{ kind: "publisher" },
		],
		ports: [],
	},
	parameters: DEFINE_CONSEQUENCE_PARAMS,
});

export const DEFINE_ACTION_PARAMS = Type.Object({
	bundle: Type.Optional(
		Type.String({
			description:
				"bundle_id stamped on the action_definitions row. Omit to fall back to `context.defaultBundle` " +
				"(#1968 smart default).",
		}),
	),
	id: Type.String({
		description:
			"Local action_id stem; the full id is '<bundle>/<id>' (e.g. bundle='core', id='pickup' -> " +
			"'core/pickup').",
	}),
	required_capability: Type.String({
		description:
			"action_definitions.required_capability — an ALREADY-authored capability_definitions id (workspace, " +
			"live, or the active target, e.g. via spellkave_define_capability) this call never creates.",
	}),
	on_success: Type.String({
		description:
			"action_definitions.on_success — the consequence_templates id (e.g. via spellkave_define_consequence) " +
			"applied when this action resolves successfully.",
	}),
	on_failure: Type.Optional(
		Type.String({
			description:
				"action_definitions.on_failure — the consequence_templates id applied on failure. Omit for none " +
				"(schema default: empty string).",
		}),
	),
	display_name: Type.Optional(
		Type.String({
			description:
				"action_definitions.display_name. Omit to derive a title-cased `id` (#1968 smart default).",
		}),
	),
	cost_time_ms: Type.Optional(
		Type.Integer({
			minimum: 0,
			description:
				"action_definitions.cost_time_ms in fiction milliseconds. With spends_channel, omit or set 0 to spend one full channel pool; without a channel, 0 is unmetered.",
		}),
	),
	resolution_mode: Type.Optional(
		Type.Union(
			[Type.Literal("Deterministic"), Type.Literal("Stochastic"), Type.Literal("Deferred")],
			{
				description:
					"action_definitions.resolution_mode. Omit for the schema default ('Deterministic').",
			},
		),
	),
	resolution_predicate_source: Type.Optional(
		Type.String({
			description:
				"action_definitions.resolution_predicate_source — authored boolean DSL for Stochastic resolution. Omit for empty (Deterministic/Deferred).",
		}),
	),
	resolution_scope: Type.Optional(
		Type.String({
			description:
				"action_definitions.resolution_scope — open authored id selecting scoped actor-side roll modifiers. Omit for no narrow scope.",
		}),
	),
	non_steering: Type.Optional(
		Type.Boolean({
			description:
				"Explicit author assertion that target effects are cooperative/non-steering and need no target claim. Omit/false for conservative automatic classification; marking a hostile effect true is a content bug.",
		}),
	),
	session_def_id: Type.Optional(
		Type.String({
			description: "action_definitions.session_def_id. Required when the action costs time and promotes to a session (MF-VAL-395); otherwise omit for the schema default (empty string).",
		}),
	),
	resumable: Type.Optional(
		Type.Boolean({
			description:
				"action_definitions.resumable (#2022) — interrupted long-running progress is credited on the next " +
				"matching promotion (same actor, action, target). Omit for the schema default (false).",
		}),
	),
	self_eligible: Type.Optional(
		Type.Boolean({
			description: "action_definitions.self_eligible. Omit for the schema default (false).",
		}),
	),
	self_only: Type.Optional(
		Type.Boolean({
			description: "action_definitions.self_only (ADR-0075). Omit for the schema default (false).",
		}),
	),
	spends_channel: Type.Optional(
		Type.String({
			description:
				"action_definitions.spends_channel — an open FK into economy_channel_definitions.id " +
				"(action-economy budgeting). Omit for unmetered (schema default: absent).",
		}),
	),
	reaction_eligibility: Type.Optional(
		Type.String({
			description:
				"action_definitions.reaction_eligibility — a DSL predicate over a candidate reactor (§8.4 WHO " +
				"axis). Omit for not-a-reaction-candidate (schema default: absent).",
		}),
	),
	reaction_window_ms: Type.Optional(
		Type.Integer({
			minimum: 0,
			description:
				"action_definitions.reaction_window_ms. Omit for an implementation default when " +
				"`reaction_eligibility` is set.",
		}),
	),
	reaction_trigger: Type.Optional(
		Type.String({
			description:
				"action_definitions.reaction_trigger — a DSL predicate over the triggering event (§8.4 WHAT " +
				"axis). Omit to provoke on every co-located trigger (schema default: absent).",
		}),
	),
	description: Type.Optional(
		Type.String({ description: "action_definitions.description (#1968 first-class column)." }),
	),
	tags: Type.Optional(
		Type.Array(Type.String(), { description: "One action_definition_tag row per tag." }),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_define_action",
	label: "Define Action (verb)",
	description: "Author ONE action_definitions row (+ action_definition_tag satellites) in a single call, with NO actor grant (contrast spellkave_define_behavior, which always binds its generated action to a `grant_to` caster). `required_capability` must already resolve (workspace, live, or the active target) — this verb never auto-creates it (use spellkave_define_capability first). Self-scaffolds the [[bundles]] header if `bundle` has none yet. #1968 workspace idempotency: re-authoring the SAME bundle+id REPLACES the row + its tag satellite wholesale.",
	executionMode: "sequential",
	roles: ["AUTHOR"],
	admission: {
		anyOf: [
			{ kind: "all", capabilities: ["frontier.apply_manifest"] },
			{ kind: "publisher" },
		],
		ports: [],
	},
	parameters: DEFINE_ACTION_PARAMS,
});

export const DEFINE_SESSION_PARAMS = Type.Object({
	bundle: Type.Optional(
		Type.String({
			description:
				"bundle_id stamped on the session_definitions row. Omit to fall back to " +
				"`context.defaultBundle` (#1968 smart default).",
		}),
	),
	id: Type.String({
		description:
			"Local session_def_id stem; the full id is '<bundle>/<id>' (e.g. bundle='core', " +
			"id='long_running_action' -> 'core/long_running_action').",
	}),
	turn_rule: Type.Optional(
		Type.String({
			description:
				"session_definitions.turn_rule. Omit for 'Sequential' (smart default — the only rule " +
				"`r_session_open`/`r_advance_turn` schedule today; other values pass through verbatim).",
		}),
	),
	round_duration_ms: Type.Optional(
		Type.Integer({
			minimum: 0,
			description:
				"session_definitions.round_duration_ms (ADR-0037 D-5). Omit for the schema default (0 = " +
				"unbound). Set 6000 for a default-tick-paced session whose termination_pred should be re-evaluated every " +
				"world tick (the `core/long_running_action` shape).",
		}),
	),
	termination_pred: Type.Optional(
		Type.String({
			description:
				"session_definitions.termination_pred — DSL predicate evaluated after every turn advance; on " +
				"match the session terminates 'completed'. For a time-bound session use " +
				"\"world.tick - session.stat('opened_at') >= session.stat('promoted_duration_ticks')\". Omit " +
				"for none (schema default: empty).",
		}),
	),
	winner_predicate: Type.Optional(
		Type.String({
			description: "session_definitions.winner_predicate. Omit for the schema default (empty).",
		}),
	),
	on_terminate: Type.Optional(
		Type.String({
			description:
				"session_definitions.on_terminate — a consequence_templates id applied on 'completed' " +
				"termination, before the originating action's own on_success (#2022 binding order). Omit for " +
				"none (schema default: empty).",
		}),
	),
	participants_pred: Type.Optional(
		Type.String({
			description:
				"session_definitions.participants_pred. Omit for the schema default (empty; currently not " +
				"validated at open — architecture Phase E/F).",
		}),
	),
	busy_allow_pred: Type.Optional(
		Type.String({
			description:
				"session_definitions.busy_allow_pred (#2022) — actions matching this DSL predicate (attempted " +
				"action tags via target.has_tag(...), id via target.text('action_id')) stay ALLOWED while a " +
				"participant is busy in this session. Omit for none (with busy_break_pred also absent: full " +
				"block).",
		}),
	),
	busy_break_pred: Type.Optional(
		Type.String({
			description:
				"session_definitions.busy_break_pred (#2022) — actions matching this predicate ABANDON the " +
				"session (abort semantics: on_failure + progress record), then proceed. Omit for none.",
		}),
	),
	legal_moves_csv: Type.Optional(
		Type.String({
			description:
				"session_definitions.legal_moves_csv — comma-separated move-template ids `r_session_move` " +
				"accepts. Omit for the schema default (empty).",
		}),
	),
	initial_state: Type.Optional(
		Type.String({
			description: "session_definitions.initial_state (JSON). Omit for the schema default (empty).",
		}),
	),
	visibility_policy: Type.Optional(
		Type.String({
			description: "session_definitions.visibility_policy. Omit for 'Public' (smart default).",
		}),
	),
	stakes_required: Type.Optional(
		Type.String({
			description: "session_definitions.stakes_required. Omit for the schema default (empty).",
		}),
	),
	turn_scheduler_id: Type.Optional(
		Type.String({
			description:
				"session_definitions.turn_scheduler_id — FK into an ALREADY-authored turn_scheduler row " +
				"(ADR-0037 D-3/D-4, e.g. a RolledOrder d20 initiative). Omit for the world-active scheduler " +
				"(schema default: empty).",
		}),
	),
	auto_join_on_targeting: Type.Optional(
		Type.Boolean({
			description:
				"session_definitions.auto_join_on_targeting (ADR-0037 D-7). Omit for the schema default " +
				"(false).",
		}),
	),
	combat_grid_blueprint_id: Type.Optional(
		Type.String({
			description:
				"session_definitions.combat_grid_blueprint_id — FK into an ALREADY-authored " +
				"combat_grid_blueprint row (ADR-0045/0052 tactical grid). Omit for no automatic grid (schema " +
				"default: empty).",
		}),
	),
	turn_eligibility_pred: Type.Optional(
		Type.String({
			description:
				"session_definitions.turn_eligibility_pred (ADR-0143) — Bool DSL predicate evaluated per " +
				"participant as `actor` when the turn advances; a false result skips that participant " +
				"without removing it (it stays targetable and counted). Actor-subject reads only " +
				"(MF-VAL-334), e.g. \"actor.status('<condition_id>') == false\" or a Bool macro. Omit to " +
				"hand every participant the turn.",
		}),
	),
	description: Type.Optional(
		Type.String({ description: "session_definitions.description (#1968 first-class column)." }),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_define_session",
	label: "Define Session (verb)",
	description: "Author ONE session_definitions row in a single call — the first-class shape for #2022 sessions: a long-running/timed solo session (smart defaults: turn_rule 'Sequential', visibility 'Public'; set round_duration_ms=6000 + a termination_pred for tick-paced expiry) or a combat encounter (point turn_scheduler_id / combat_grid_blueprint_id at already-authored rows — this verb never creates or ref-checks them; the validator's cross-row pass judges FKs at validate/apply). Busy policy (busy_allow_pred / busy_break_pred) governs what a busy participant may attempt; both absent = full block. Self-scaffolds the [[bundles]] header if `bundle` has none yet. #1968 workspace idempotency: re-authoring the SAME bundle+id REPLACES the row wholesale.",
	executionMode: "sequential",
	roles: ["AUTHOR"],
	admission: {
		anyOf: [
			{ kind: "all", capabilities: ["frontier.apply_manifest"] },
			{ kind: "publisher" },
		],
		ports: [],
	},
	parameters: DEFINE_SESSION_PARAMS,
});

export const DEFINE_ACTION_VERB_CONSEQUENCE_PARAMS = Type.Object({
	effect_ref: Type.Optional(
		Type.String({
			description:
				"consequence_templates.effect_refs_csv — an already-authored effect_definitions id this " +
				"consequence invokes. Omit for a consequence with no effect_definitions reference (the common case " +
				"for a check-shaped action).",
		}),
	),
	description: Type.Optional(
		Type.String({ description: "consequence_templates.description (#1968 first-class column)." }),
	),
	frame_writes: Type.Optional(
		Type.Array(
			Type.Union([Type.Record(Type.String(), Type.Unknown()), Type.Literal("BreakPlaceSeal")]),
			{
				description:
					"consequence_frame_writes rows, in AUTHORED order — each a raw FrameWriteOp body object or the unit string BreakPlaceSeal, mirroring " +
					"spellkave_define_consequence's own `frame_writes` param verbatim. Omit entirely for MF-VAL-222's " +
					"own documented no-op shape: a manipulation-dispatchable action needs a non-empty `on_success`, and " +
					"a consequence_templates row with NO frame_writes at all is the validator-sanctioned way to satisfy " +
					"that with no actual effect (both this verb's grounding call sites use exactly this shape for most " +
					"of their generated checks).",
			},
		),
	),
}, { additionalProperties: false });

export const DEFINE_ACTION_VERB_PARAMS = Type.Object({
	bundle: Type.Optional(
		Type.String({
			description:
				"bundle_id stamped on every generated row. Omit to fall back to `context.defaultBundle` (#1968 smart default).",
		}),
	),
	id: Type.String({
		description:
			"Local id stem every derived id qualifies against '<bundle>/<id>': action_id itself, plus " +
			"'<action_id>/outcome' (outcome_templates), '<action_id>/affordance' (affordance_templates), and " +
			"'<action_id>/success' (consequence_templates, also `action_definitions.on_success`) — matches both " +
			"grounding call sites' own naming convention verbatim, never a caller override.",
	}),
	required_capability: Type.Optional(
		Type.String({
			description:
				"An ALREADY-authored capability_definitions id (workspace, live, or the active target, e.g. via " +
				"spellkave_define_capability) this call never creates — reused for BOTH " +
				"action_definitions.required_capability AND affordance_templates.capability_id (this verb's own " +
				"grounding call sites always use the SAME id in both places), UNLESS `affordance_capability_id` " +
				"overrides the affordance half (see that param). sk-9ll.6: omit (or pass '') for an UNGATED verb — " +
				"some authored chains (e.g. an always-hit attack with no gating capability at all) need no capability " +
				"row, matching the schema's own empty-string default; an empty value is never existence-checked — " +
				"only a non-empty value still requires a matching capability_definitions row.",
		}),
	),
	affordance_capability_id: Type.Optional(
		Type.String({
			description:
				"actor-carried-verbs D6: overrides affordance_templates.capability_id independently of " +
				"action_definitions.required_capability — for the creature-carried-statblock shape, where the " +
				"ACTION stays keyed on a shared discriminator (e.g. 'srd/action/attack', an initiative-watch " +
				"read site) while the AFFORDANCE's actual admission gate is a per-creature capability " +
				"(e.g. 'srd/creature/black-bear/action') granted only to that creature. An ALREADY-authored " +
				"capability_definitions id (workspace, live, or the active target) this call never creates — " +
				"same existence-check posture as `required_capability` (a non-empty value is checked; '' is not). " +
				"Omit for the verb's original single-id posture (default: `required_capability`'s own value).",
		}),
	),
	niche_id: Type.String({
		description:
			"affordance_templates.niche_id. NOT existence-checked against niche_definitions (see this verb's own " +
			"file-header note) — a bare entity_definition_tag value (e.g. 'creature') or the " +
			"'capability:<capability_id>' synthetic-niche convention are both LEGAL here despite authoring no " +
			"niche_definitions row of their own, but a bare entity_definition_tag with no niche_definitions row " +
			"resolves to the 'place' provider's fail-closed default (requires_spatial_attachment: true) and " +
			"REJECTS every dispatch with attachment_presence — an actor-carried tag has no place attachment to " +
			"satisfy it. Pair the tag with an explicit spellkave_write_rows niche_definitions " +
			"row (provider = 'entity') whenever the niche is entity-provided, not place-attached. An authored " +
			"niche_definitions id (via spellkave_define_niche) works too.",
	}),
	display_name: Type.Optional(
		Type.String({
			description:
				"Overrides the derived title-cased `id` for the action/outcome/affordance rows alike (mirrors " +
				"spellkave_define_affordance's own shared display_name). Omit for the smart default (#1968).",
		}),
	),
	description: Type.Optional(
		Type.String({ description: "action_definitions.description (#1968 first-class column)." }),
	),
	predicate_source: Type.Optional(
		Type.String({
			description:
				"affordance_templates.predicate_source — the deterministic ELIGIBILITY gate for whether this " +
				"affordance offers. A stochastic comparison here (e.g. 'd20 >= 13') is treated as satisfied at " +
				"materialise time and never gates offer (#1891) — use this verb's own resolution_predicate_source " +
				"(with resolution_mode = 'Stochastic') for dice instead. Omit for an ungated trigger " +
				"(predicate_bool = true) — mirrors spellkave_define_affordance's identical omit-for-ungated " +
				"convention.",
		}),
	),
	range_m: Type.Optional(
		Type.Number({
			description: "affordance_templates.range_m (ADR-0053 metric embedding). Default 0.",
		}),
	),
	accepts_global_storm: Type.Optional(
		Type.Boolean({
			description:
				"affordance_templates.accepts_global_storm — modder opt-in acknowledging this template's predicate " +
				"classifies as Global. Default false.",
		}),
	),
	cost_time_ms: Type.Optional(
		Type.Integer({
			minimum: 0,
			description:
				"action_definitions.cost_time_ms in fiction milliseconds. With spends_channel, omit or set 0 to spend one full channel pool; without a channel, 0 is unmetered.",
		}),
	),
	on_failure: Type.Optional(
		Type.String({
			description:
				"action_definitions.on_failure — the consequence_templates id applied on failure. Omit for none " +
				"(schema default: empty string) — this verb only ever AUTHORS the on_success consequence, never an " +
				"on_failure one (neither grounding call site needs one; author it separately, e.g. via " +
				"spellkave_define_consequence, if wanted).",
		}),
	),
	outcome_expression_source: Type.Optional(
		Type.String({
			description:
				"outcome_templates.outcome_expression_source (playable-fighter-l1-20 D-1) — e.g. " +
				"\"invoke_outcome_graph('<bundle>/<id>/graph')\" to ALSO fire a pre-authored outcome graph, in " +
				"addition to this action's own `consequence` (independent, sequential — " +
				"the action runs first, followed by the expression in the same binding context). " +
				"Every prior corpus example (`srd/acid_arrow`, `srd/outcome_guard_state_branch`) sets this INSTEAD of " +
				"`consequence` (an empty-consequence, graph-only action) — setting BOTH on this verb's own generated " +
				"outcome row is new with this field, structurally supported (no validator or runtime exclusivity " +
				"found), used to bolt a defeat-consequence (e.g. an XP credit) onto an action whose own damage/ " +
				"condition writes are unchanged. Omit for '' (schema default) — today's byte-identical behavior.",
		}),
	),
	resolution_mode: Type.Optional(
		Type.Union(
			[Type.Literal("Deterministic"), Type.Literal("Stochastic"), Type.Literal("Deferred")],
			{
				description:
					"action_definitions.resolution_mode. Omit for the schema default ('Deterministic').",
			},
		),
	),
	resolution_predicate_source: Type.Optional(
		Type.String({
			description:
				"action_definitions.resolution_predicate_source — authored boolean DSL for Stochastic resolution. Omit for empty (Deterministic/Deferred).",
		}),
	),
	resolution_scope: Type.Optional(
		Type.String({
			description:
				"action_definitions.resolution_scope — open authored id selecting scoped actor-side roll modifiers. Omit for no narrow scope.",
		}),
	),
	non_steering: Type.Optional(
		Type.Boolean({
			description:
				"Explicit author assertion that target effects are cooperative/non-steering and need no target claim. Omit/false for conservative automatic classification; marking a hostile effect true is a content bug.",
		}),
	),
	session_def_id: Type.Optional(
		Type.String({
			description: "action_definitions.session_def_id. Required when the action costs time and promotes to a session (MF-VAL-395); otherwise omit for the schema default (empty string).",
		}),
	),
	self_eligible: Type.Optional(
		Type.Boolean({
			description: "action_definitions.self_eligible. Omit for the schema default (false).",
		}),
	),
	self_only: Type.Optional(
		Type.Boolean({
			description: "action_definitions.self_only (ADR-0075). Omit for the schema default (false).",
		}),
	),
	spends_channel: Type.Optional(
		Type.String({
			description:
				"action_definitions.spends_channel — an open FK into economy_channel_definitions.id " +
				"(action-economy budgeting). Omit for unmetered (schema default: absent).",
		}),
	),
	reaction_eligibility: Type.Optional(
		Type.String({
			description:
				"action_definitions.reaction_eligibility — a DSL predicate over a candidate reactor (§8.4 WHO " +
				"axis). Omit for not-a-reaction-candidate (schema default: absent).",
		}),
	),
	reaction_window_ms: Type.Optional(
		Type.Integer({
			minimum: 0,
			description:
				"action_definitions.reaction_window_ms. Omit for an implementation default when " +
				"`reaction_eligibility` is set.",
		}),
	),
	reaction_trigger: Type.Optional(
		Type.String({
			description:
				"action_definitions.reaction_trigger — a DSL predicate over the triggering event (§8.4 WHAT " +
				"axis). Omit to provoke on every co-located trigger (schema default: absent).",
		}),
	),
	tags: Type.Optional(
		Type.Array(Type.String(), { description: "One action_definition_tag row per tag." }),
	),
	consequence: Type.Optional(DEFINE_ACTION_VERB_CONSEQUENCE_PARAMS),
	outcome_id_suffix: Type.Optional(
		Type.String({
			description:
				"sk-9ll.6: the local suffix qualifying the generated outcome_templates id as " +
				"'<action_id>/<outcome_id_suffix>' (also `affordance_templates.outcome_template_id`). Omit for the " +
				"legacy default 'outcome'. Raw write_rows chains this verb is meant to fold use several different " +
				"suffixes here (e.g. 'hit') — set this to match an existing convention instead of falling back to " +
				"spellkave_write_rows.",
		}),
	),
	consequence_id_suffix: Type.Optional(
		Type.String({
			description:
				"sk-9ll.6: the local suffix qualifying the generated consequence_templates id (and " +
				"`action_definitions.on_success`) as '<action_id>/<consequence_id_suffix>'. Omit for the legacy " +
				"default 'success'. Raw write_rows chains this verb is meant to fold use several different suffixes " +
				"here (e.g. 'consequence') — set this to match an existing convention instead of falling back to " +
				"spellkave_write_rows.",
		}),
	),
	spends_channel_placement: Type.Optional(
		Type.Union([Type.Literal("affordance"), Type.Literal("action"), Type.Literal("both")], {
			description:
				"sk-9ll.6: where a set `spends_channel` value is written. Default 'both' (this verb's original " +
				"mirrored behavior) — the server reads `spends_channel` off BOTH rows for DIFFERENT purposes: an " +
				"on-turn action reads the resolved affordance template, while an off-turn reaction uses " +
				"the originating action definition. A reaction action with no " +
				"action-row spends_channel is UNMETERED (free). Pass 'affordance' to write it only on " +
				"affordance_templates (a non-reaction, on-turn-only verb where the action-row copy is genuinely dead), " +
				"or 'action' to write it only on action_definitions. Ignored when `spends_channel` itself is omitted.",
		}),
	),
	composes: Type.Optional(
		Type.Array(Type.String(), {
			description:
				"sk-9ll.6: affordance_templates.composes — child affordance_template ids this template unrolls " +
				"into on a successful manipulate (the action-composition slice, `r_manipulate`'s own composition " +
				"unroll). Pass-through, verbatim, in AUTHORED order. Omit for the schema default (no composition, " +
				"this verb's own consequence fires alone).",
		}),
	),
	communication_speech_act_id: Type.Optional(
		Type.String({
			description:
				"sk-9ll.6: outcome_templates.communication_speech_act_id — when set, the generated outcome " +
				"surfaces as a communication speech act (mirrors spellkave_define_behavior's own identical " +
				"pass-through) while r_manipulate still EXECUTES the gated consequence normally. Omit for the " +
				"legacy default: no speech-act framing.",
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_define_action_verb",
	label: "Define Action Verb (verb)",
	description: "Author ONE action-verb chain — action_definitions + outcome_templates + affordance_templates + consequence_templates (+ optional consequence_frame_writes) — in a single call, with NO actor grant (contrast spellkave_define_behavior, which always binds its generated cluster to a `grant_to` caster). The composite fold for the action/affordance/outcome/consequence chain (executable finding #40): `required_capability`/`niche_id` must already resolve (workspace, live, or the active target) — this verb never auto-creates either (use spellkave_define_capability first; `niche_id` needs no niche_definitions row at all for the two common synthetic-niche shapes, see this verb's own file-header note). Omit `consequence.frame_writes` entirely for MF-VAL-222's own no-op consequence shape. Self-scaffolds the [[bundles]] header if `bundle` has none yet. #1968 workspace idempotency: re-authoring the SAME bundle+id REPLACES all four rows + every satellite wholesale.",
	executionMode: "sequential",
	roles: ["AUTHOR"],
	admission: {
		anyOf: [
			{ kind: "all", capabilities: ["frontier.apply_manifest"] },
			{ kind: "publisher" },
		],
		ports: [],
	},
	parameters: DEFINE_ACTION_VERB_PARAMS,
});

export const WRITE_ROWS_PARAMS = Type.Object({
	bundle: Type.Optional(
		Type.String({
			description:
				"bundle_id stamped on the scaffolded `[[bundles]]` header (self-scaffolds if new) and defaulted onto " +
				"every row that doesn't already set its own `bundle_id` (only when the target kind's schema has that " +
				"column). Omit to fall back to `context.defaultBundle` (#1968 smart default) — an error names " +
				"`bundle` when neither is set.",
		}),
	),
	kind: Type.String({
		description:
			"The exact Manifest row-kind name — a `[[kind]]` TOML table, e.g. 'extent_kind_definitions' or " +
			"'roll_table_entries'. The generic escape hatch for any row kind the other verbs " +
			"(author_place/spawn/define_resource/define_behavior) don't cover — validated at call time against " +
			"the live manifest schema, never a fixed list here; an " +
			"unsupported kind fails loudly naming the current valid set. See spellkave_docs (manifest-format) for " +
			"the full row/field reference.",
	}),
	rows: Type.Array(Type.Record(Type.String(), Type.Unknown()), {
		description:
			"One or more row objects in this kind's own field shape (see the manifest-format reference doc). Each " +
			"row is merged as-is into the scratch bundle and re-validated with everything else already authored — " +
			"nothing is persisted unless the WHOLE merged manifest is clean.",
	}),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_write_rows",
	label: "Write Rows (generic escape hatch)",
	description: "The generic long-tail authoring verb (#1968): write one or more rows of ANY Manifest row kind not covered by the narrower verbs — kernel/substrate content (extent kinds, conditions, modifiers, niches, roll tables, action-economy scheduling, metadata namespaces, ...) has no narrative-authoring shape a spell/place/spawn verb was ever meant to fit. `kind` is validated against the ACTUAL schema surface at call time (never a hand-maintained list) — an unsupported kind fails loudly naming the valid set. Rows are merged into the scratch bundle and re-validated whole (merge → validate → persist-only-if-clean, the SAME safety net every other write verb uses) — never a partial/poisoned write. #1968 workspace idempotency: when `kind` has its OWN single-column natural key (`ROW_KIND_NATURAL_KEY` — the same table `commit.rs`'s ADR-0085 upsert/collision discipline is keyed against, e.g. entity_def_id/action_id/capability_id/roll_table_id/...), a row whose key already exists in the workspace REPLACES it instead of duplicating (closing MF-VAL-272 on a re-run). ADR-0146 (sk-jay0.7.174.30) extended the same upsert discipline to kinds with a WIDER ordered composite identity (`ROW_KIND_STORAGE_KEY` — junction/satellite rows such as `*_tag`, `entity_definition_initial_*`, `roll_table_entry_tag`, `spatial_niche_attachments`, `actor_capabilities`, `object_state`, `entity_containment`, `metadata_attachments`, and more): a row whose FULL key tuple already matches an existing row REPLACES it; a row that omits any of that kind's key fields can only ever append, never accidentally collide with an unrelated row that also omits the same field. The one kind absent from BOTH key tables is `consequence_frame_writes` — a Class-β 'set-level' kind (design.md D3) whose identity is the WHOLE ordered list per `template_id`, not a per-row key — so it stays APPEND-ONLY through THIS verb; author it via spellkave_define_behavior/spellkave_define_action_verb's own consequence-authoring path instead, which replaces the set wholesale. For a WHOLESALE reseed of a satellite set (not just avoiding a duplicate), the parent folding verb remains the better tool even though the composite-key upsert now prevents duplicates here too: DEFINITION-level `*_tag` (e.g. entity_definition_tag, resource_definition_tag, condition_definition_tag) via spellkave_define_entity_type/_resource/_condition/_niche/_capability's own `tags` param; INSTANCE-level entity_tag AND object_state via spellkave_place's own `tags`/`resources` params (sk-9ll.7 — the parent verb here IS the placement verb, not a `define_*` verb). `turn_scheduler` and `combat_grid_blueprints` are DOCUMENTED-INTENTIONAL raw kinds (sk-9ll.4): each is a narrow one-off definition row with its own natural key (upserted here like any other kind), and spellkave_define_session's own FK columns (`turn_scheduler_id`, `combat_grid_blueprint_id`) deliberately never create or ref-check them — that verb's cross-row validation happens at validate/apply, not at authoring time — so this escape hatch is the sole author-facing path for either row kind today; no narrower verb is planned.",
	executionMode: "sequential",
	roles: ["AUTHOR"],
	admission: {
		anyOf: [
			{ kind: "all", capabilities: ["frontier.apply_manifest"] },
			{ kind: "publisher" },
			{ kind: "all", capabilities: ["frontier.escalate"] },
			{ kind: "role-capabilities" },
		],
		ports: [],
		argumentGates: [
			"Role widening still checks all-contained capabilities or frontier.escalate on the server; unsupported comparison kinds refuse.",
		],
	},
	parameters: WRITE_ROWS_PARAMS,
});

const OPEN_METADATA_OBJECT = Type.Record(Type.String(), Type.Unknown(), {
	description:
		"An open JSON-compatible metadata object. Values are authored unchanged: this shared tool does not reserve a docs, UI, or ruleset schema.",
});

const METADATA_ATTACHMENT_TARGET = Type.Object(
	{
		kind: Type.String({
			description:
				"An admitted metadata target kind. The shared manifest validator owns the current vocabulary; unsupported values fail at commit.",
		}),
		ref: Type.String({ description: "The admitted target's stable id/ref." }),
	},
	{ additionalProperties: false },
);

const METADATA_BUNDLE = Type.Optional(
	Type.String({
		description:
			"Owning bundle for namespace and attachment updates. Omit to use context.defaultBundle; manifest updates need none.",
	}),
);

/** A single ergonomic metadata update. `key` is a root metadata key or attachment namespace. */
export const SET_METADATA_UPDATE = Type.Union([
	Type.Object(
		{
			target: Type.Literal("manifest"),
			key: Type.String({ description: "Top-level [metadata] key to replace." }),
			value: Type.Unknown({
				description:
					"A JSON-compatible scalar, array, or object. Open metadata has no shared docs/UI schema.",
			}),
		},
		{ additionalProperties: false },
	),
	Type.Object(
		{
			target: Type.Literal("namespace"),
			key: Type.String({ description: "Namespace to register, e.g. 'mymod.hints'." }),
			value: Type.Object(
				{
					audience: Type.String({
						description: "Explicit namespace audience; no implicit default.",
					}),
					description: Type.Optional(Type.String()),
					on_demand: Type.Optional(
						Type.Boolean({
							description:
								"ADR-0130: reference content (rules text, creation data, docs) delivered only " +
								"to a client that subscribes public_reference_metadata, never to a play " +
								"session on connect. Defaults to false (kernel default) when omitted.",
						}),
					),
				},
				{ additionalProperties: false },
			),
		},
		{ additionalProperties: false },
	),
	Type.Object(
		{
			target: METADATA_ATTACHMENT_TARGET,
			key: Type.String({ description: "Registered metadata namespace for this annotation." }),
			value: OPEN_METADATA_OBJECT,
			source: Type.Optional(
				Type.String({ description: "Attachment source; defaults to 'manifest'." }),
			),
			audience: Type.Optional(
				Type.String({
					description: "Registers an absent namespace in this atomic call; never defaults.",
				}),
			),
			description: Type.Optional(
				Type.String({
					description: "Optional description when this call registers the namespace.",
				}),
			),
		},
		{ additionalProperties: false },
	),
]);

export type SetMetadataUpdate = Static<typeof SET_METADATA_UPDATE>;

/**
 * One generic metadata authoring surface, in singleton or explicit atomic-batch
 * form. The root stays a single object because OpenAI-backed hosts reject a
 * union at a tool-parameter root (sk-jay0.7.90); the singleton/batch split and
 * every target-specific `value` shape are enforced at call time against
 * `SET_METADATA_UPDATE`, which remains the authority on an update's shape.
 */
export const SET_METADATA_PARAMS = Type.Object(
	{
		bundle: METADATA_BUNDLE,
		target: Type.Optional(
			Type.Union(
				[Type.Literal("manifest"), Type.Literal("namespace"), METADATA_ATTACHMENT_TARGET],
				{
					description:
						"Singleton form: 'manifest' for a top-level [metadata] key, 'namespace' to register a namespace, " +
						"or {kind, ref} to attach metadata to an admitted target. Omit when passing updates[].",
				},
			),
		),
		key: Type.Optional(
			Type.String({
				description:
					"Singleton form: the top-level [metadata] key, or the metadata namespace for a registration or attachment.",
			}),
		),
		value: Type.Optional(
			Type.Unknown({
				description:
					"Singleton form: a JSON-compatible scalar, array, or object for target 'manifest'; " +
					"{audience, description?} for target 'namespace'; an open metadata object for an attachment target.",
			}),
		),
		source: Type.Optional(
			Type.String({
				description: "Attachment source for the singleton attachment form; defaults to 'manifest'.",
			}),
		),
		audience: Type.Optional(
			Type.String({
				description:
					"Singleton attachment form: registers an absent namespace in this atomic call; never defaults.",
			}),
		),
		description: Type.Optional(
			Type.String({
				description:
					"Singleton attachment form: optional description when this call registers the namespace.",
			}),
		),
		updates: Type.Optional(
			Type.Array(SET_METADATA_UPDATE, {
				minItems: 1,
				description:
					"Explicit atomic batch. Do not combine with singleton target/key/value fields; every update is validated before anything persists.",
			}),
		),
	},
	{ additionalProperties: false },
);

declareTool({
	name: "spellkave_set_metadata",
	label: "Set Metadata",
	description: "Set open metadata with one flat target/key/value update or an explicit atomic updates batch. target 'manifest' replaces one root metadata key, target 'namespace' registers one namespace, and target {kind, ref} upserts one object annotation. Attachment identity follows live admission: target_kind + target_ref + namespace + bundle_id; source and payload are replaced on a repeat call. The shared validator owns namespace payload semantics and admitted target kinds.",
	executionMode: "sequential",
	roles: ["AUTHOR"],
	admission: {
		anyOf: [
			{ kind: "all", capabilities: ["frontier.apply_manifest"] },
			{ kind: "publisher" },
		],
		ports: [],
	},
	parameters: SET_METADATA_PARAMS,
});

export type SetMetadataParams = Static<typeof SET_METADATA_PARAMS>;

export const DEFINE_BUNDLE_PARAMS = Type.Object({
	bundle_id: Type.String({
		description:
			"bundles.bundle_id — the bundle's own id (e.g. 'srd', 'core'). This verb authors the [[bundles]] " +
			"header row itself, so there is no separate `bundle` scoping param the way other define_* verbs have: " +
			"the row being defined IS the bundle.",
	}),
	depends_on: Type.Array(Type.String(), {
		description:
			"bundles.depends_on — REQUIRED and explicit on purpose (srd-cc executable finding #8): deliberateness " +
			"is the whole point of this verb over the auto-scaffold every other write verb falls back to (which " +
			"silently defaults to ['core']). Pass [] for a foundational, drop-in-identity bundle (mirroring " +
			"core's own depends_on = []), or the real dependency list otherwise.",
	}),
	display_name: Type.Optional(
		Type.String({
			description:
				"bundles.display_name. Omit to derive a title-cased `bundle_id` (#1968 smart default).",
		}),
	),
	version: Type.Optional(Type.String({ description: "bundles.version (default '1.0.0')." })),
	author: Type.Optional(
		Type.String({ description: "bundles.author (default 'spellkave-verb-tools')." }),
	),
	description: Type.Optional(
		Type.String({ description: "Sets the generated bundles row's own `description` column." }),
	),
	default_extent_shape_id: Type.Optional(
		Type.String({
			description:
				"bundles.default_extent_shape_id (place-node-extent D-2): the shape a place_node in this bundle " +
				"resolves its extent from when it authors none of its own (an area_shape_definition.shape_id " +
				"reference, e.g. 'core/area/cube'). Omit to leave the bundle without a default — every place_node " +
				"then MUST author its own explicit extent or fail admission.",
		}),
	),
	default_extent_params_json: Type.Optional(
		Type.String({
			description:
				"bundles.default_extent_params_json — the params_json paired with default_extent_shape_id (e.g. " +
				"'{\"extent_m\": 9}' for core/area/cube). Only meaningful alongside default_extent_shape_id.",
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_define_bundle",
	label: "Define Bundle (deliberate [[bundles]] header)",
	description: "Author (or upsert) the workspace's own `[[bundles]]` header row DELIBERATELY — the first-class alternative to every other write verb's silent `depends_on: [\"core\"]` auto-scaffold, named by srd-cc executable finding #8 (ledger/findings.md). `depends_on` is REQUIRED and explicit (pass [] for a foundational bundle) — there is no default, unlike the casual auto-scaffold. #1968 workspace idempotency: re-authoring the SAME `bundle_id` REPLACES the header row (changed params land; an unchanged re-run is a no-op). Does NOT touch `context.defaultBundle` — combine this verb with a host-side `context.defaultBundle` set to the same id so later calls omit `bundle`. The generic spellkave_write_rows escape hatch (kind: \"bundles\") remains available for raw row access.",
	executionMode: "sequential",
	roles: ["AUTHOR"],
	admission: {
		anyOf: [
			{ kind: "all", capabilities: ["frontier.apply_manifest"] },
			{ kind: "publisher" },
		],
		ports: [],
	},
	parameters: DEFINE_BUNDLE_PARAMS,
});

export const DEFINE_TRACE_KIND_PLACE_PARAMS = Type.Object({
	node: Type.String({
		description:
			"place_node_traces.node_id — an already-authored place_node id (workspace, live, or the active " +
			"target) this call never creates. Rejected at commit if it does not resolve to a place_node " +
			"(sk-9ll.8: no more silent fallback to bundle 'core').",
	}),
}, { additionalProperties: false });

export const DEFINE_TRACE_KIND_PARAMS = Type.Object({
	bundle: Type.Optional(
		Type.String({
			description:
				"bundle_id stamped on every generated row. Omit to fall back to `context.defaultBundle` (#1968 smart default).",
		}),
	),
	id: Type.String({ description: "Local trace-kind id stem; full id '<bundle>/<id>'." }),
	location_kinds: Type.Optional(
		Type.String({
			description:
				"trace_kind_definitions.location_kinds — comma-joined registered scopes this kind can attach " +
				'to (e.g. "place_node", or "place_node,location_definition"). Default \'place_node\' — the ' +
				"scope every corpus trace kind uses today, and the only scope `places[]` (below) can target.",
		}),
	),
	description: Type.Optional(
		Type.String({
			description:
				"trace_kind_definitions.description — human-readable, for authors and operator tooling. " +
				"Default ''.",
		}),
	),
	schema_json: Type.Optional(
		Type.String({
			description:
				"trace_kind_definitions.schema_json — canonical JSON schema for the trace payload (flat " +
				"object mapping a required key to its type name, '?' suffix marks it optional, e.g. " +
				'\'{"text":"string","addressee":"integer?"}\'). Default \'\' (no contract — most trace kinds ' +
				"carry no structured payload).",
		}),
	),
	perceptible_for_ticks: Type.Optional(
		Type.Integer({
			minimum: 0,
			description:
				"trace_kind_definitions.perceptible_for_ticks — how many ticks after inscription this kind " +
				"stays admissible to an ARRIVING observer (ADR-0040 seam B). Omit for unbounded (a standing " +
				"mark — footprints, a slime trail, a scorch); 0 = perceptible only at the moment of inscription " +
				"(an EVENT, not a mark — bead sk-n16).",
		}),
	),
	places: Type.Optional(
		Type.Array(DEFINE_TRACE_KIND_PLACE_PARAMS, {
			description:
				"place_node_traces rows binding this trace kind to already-authored place nodes as a standing, " +
				"ambient trace. Omit to author only the vocabulary.",
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_define_trace_kind",
	label: "Define Trace Kind (verb)",
	description: "Author ONE trace_kind_definitions row (+ optional place_node_traces satellites placing that kind at already-authored place nodes as standing, ambient traces) in a single call. Self-scaffolds the [[bundles]] header if `bundle` has none yet. #1968 workspace idempotency: re-authoring the SAME bundle+id REPLACES the parent row + every `places[]` satellite wholesale (fewer places on a re-run means the stale ones are gone, not left behind). Both `node_id` and `trace_kind_id` are validated at commit (sk-9ll.8): an unknown place_node or an unregistered trace kind now fails the commit instead of silently defaulting.",
	executionMode: "sequential",
	roles: ["AUTHOR"],
	admission: {
		anyOf: [
			{ kind: "all", capabilities: ["frontier.apply_manifest"] },
			{ kind: "publisher" },
		],
		ports: [],
	},
	parameters: DEFINE_TRACE_KIND_PARAMS,
});

export const EVAL_PARAMS = Type.Object(
	{
		expression: Type.String({
			description: "DSL source text to evaluate offline.",
		}),
		kind: Type.Union([Type.Literal("predicate"), Type.Literal("int"), Type.Literal("text")], {
			description: "Expression result kind: 'predicate', 'int', or 'text'.",
		}),
		facts: Type.Optional(
			Type.Record(Type.String(), Type.Unknown(), {
				description:
					"The values the expression reads, grouped by subject (actor, target, location, session, world, actor.wielded_item, equipped items, bindings, event), plus roll_tables, item_sources, roll_modifier_bias, event_kind, occupants_at, peers_near_target, channel_pools. Validated strictly in Rust.",
			}),
		),
		dice: Type.Optional(
			Type.Array(Type.Integer({ minimum: 1 }), {
				description:
					"Die faces in draw order consumed by stochastic roll operators and roll tables.",
			}),
		),
	},
	{ additionalProperties: false },
);

declareTool({
	name: "spellkave_eval",
	label: "Evaluate DSL Expression",
	description: "Evaluate a Spellkave DSL expression offline using the wasm-compiled resolution evaluator. Accepts expression source, kind (predicate, int, or text), author-supplied facts grouped by subject or pool, and die faces in draw order. Returns the result value with its type, draws used, and evaluation trace, or a named rejection naming the cause.",
	executionMode: "parallel",
	promptSnippet: "Evaluate a DSL expression offline with traced execution and fixed dice",
	promptGuidelines: [
		"spellkave_eval: evaluate offline; no running node or connection needed.",
		"spellkave_eval: false predicate returns ok=true with value={type:'Bool', value:false}; check errors and bounds reject with ok=false.",
	],
	cli: {
		positionals: ["expression"],
		examples: [
			{
				command: "sk eval \"1d20 + actor.stat('demo/bonus') >= target.stat('demo/threshold')\" --kind predicate --facts '{\"actor\":{\"stat\":{\"demo/bonus\":3}},\"target\":{\"stat\":{\"demo/threshold\":15}}}' --dice 12",
				description: "evaluate an attack roll offline against supplied stats",
			},
			{
				command: "sk eval \"1d8 + 3\" --kind int --dice 6",
				description: "evaluate a damage roll offline with fixed dice",
			},
		],
	},
	roles: ["AUTHOR"],
	admission: {
		anyOf: [{ kind: "prefix", prefix: "frontier." }, { kind: "publisher" }],
		ports: [],
	},
	parameters: EVAL_PARAMS,
});

export const EXPLAIN_PARAMS = Type.Object({
	kind: Type.Union(
		[
			Type.Literal("verb"),
			Type.Literal("persona"),
			Type.Literal("role"),
			Type.Literal("binding"),
			Type.Literal("capability"),
			Type.Literal("extent-kind"),
			Type.Literal("place"),
		],
		{
			description:
				"What `id` names. role answers list merged capability_ids, capabilities, contributing bundles and bound_to bindings. " +
				"binding answers give state (planned in files, inert or realised live), capability_ids and derived_elevation_class. " +
				"capability answers list the roles, affordance_templates and action_definitions that use it; " +
				"place reports seal_state; verb returns a tool's description and admission; persona returns its documented roles.",
		},
	),
	id: Type.String({
		description:
			"Id to explain, e.g. 'dm' (role), 'house/chosen' (binding), 'frontier.pace_time' (capability), " +
			"'place_graph' (extent-kind), a place graph or node id (place), an existing tool name with or without " +
			"'spellkave_' (verb), or a persona name such as 'Dungeon Master' (any case; spaces or underscores stand for hyphens).",
	}),
	target: Type.Optional(
		Type.Union([Type.Literal("files"), Type.Literal("live")], {
			description:
				"Where to read: 'files' (default) reads the built-in bootstrap rows, the local folder and the scratch workspace; " +
				"'live' reads the connected world and needs an active live target. Ignored for verb and persona.",
		}),
	),
}, { additionalProperties: false });

// Since world epoch 3 the kernel bootstrap seeds no roles or capabilities, so
// a files answer finds them only where an authored bundle (such as the core
// fixture) defines them. An unknown `verb` id currently throws instead of
// returning ok false; the text asks for an existing tool name instead.
declareTool({
	name: "spellkave_explain",
	label: "Spellkave Explain",
	description: "Explain one vocabulary entry: a role, role binding, capability, extent kind, place graph or node, tool (`verb`) or persona. Use it before granting to see what a role grants, which bindings hold it and which affordances and actions need a capability; to read other authored rows use spellkave_query instead. Returns JSON whose fields depend on `kind`; an unknown id returns ok false, with up to five nearest ids for role, binding, capability, extent-kind and place (graph ids only), and `verb` needs an existing tool name. Files hold no roles or capabilities unless an authored bundle defines them; `target: \"live\"` reads the connected world instead. The answer grants no authority; live answers show other callers' identities as 'another identity' unless your connection may see them. More in spellkave_docs doc=roles.",
	executionMode: "parallel",
	roles: ["AUTHOR"],
	cli: { positionals: ["kind", "id"] },
	examples: [
		{ description: "What the dm role grants and which bindings hold it.", args: { kind: "role", id: "dm" } },
		{ description: "Which roles, affordances and actions use a capability.", args: { kind: "capability", id: "frontier.pace_time" } },
	],
	admission: {
		anyOf: [{ kind: "prefix", prefix: "frontier." }, { kind: "publisher" }],
		ports: [],
	},
	parameters: EXPLAIN_PARAMS,
});

export const REMOVE_ENTITY_PARAMS = Type.Object(
	{
		entity_key: Type.String({
			minLength: 1,
			description:
				"Exact authored key of the placed entity to remove from the local root and staged scratch, e.g. my_adventure/torch. This edits files only; preview and apply world pruning separately.",
		}),
	},
	{ additionalProperties: false },
);

declareTool({
	name: "spellkave_remove_entity",
	label: "Remove Entity",
	description: "Remove a placed entity and its dependent instance rows from the active local root file, and clean matching staged scratch rows so a later flush cannot recreate it. Requires a local target; live targets are refused. Root headers, definitions and unrelated rows remain. Include-owned rows and surviving containment/ownership references are refused with recovery guidance before writes. Reports removed row counts. Does not change the running world: use diff/apply with prune separately.",
	executionMode: "sequential",
	roles: ["AUTHOR"],
	admission: {
		anyOf: [
			{ kind: "all", capabilities: ["frontier.apply_manifest"] },
			{ kind: "publisher" },
		],
		ports: ["node"],
	},
	parameters: REMOVE_ENTITY_PARAMS,
});

