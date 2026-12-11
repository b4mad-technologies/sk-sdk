import { AUTHORED_KEY_BUNDLE_TEXT, BUNDLE_FILTER_TEXT, WRITE_BUNDLE_DEFAULT_TEXT, WRITE_BUNDLE_TEXT } from "./bundle-text";
import { type Static, Type } from "typebox";
import { EXPLORE_PARAMS } from "./exploration";
import { declareTool } from "./declare-tool";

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
	bundle: Type.String({ description: "Bundle to reconstruct from the connected world, e.g. 'kavemouth'." }),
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
	description: "Reconstruct a live bundle via r_export_manifest (ADR-0086 snapshot semantics, ADR-0149 publisher only) and write TOML. The caller must be the module publisher; any other caller is refused with AUTH-DIRECT-001. Optional actor= keeps only that entity and what hangs off it (containment, owned_by, equipment). Requires a live connection. Pass exactly one of out= or out_dir=.",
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
		Type.String({
			description:
				`${AUTHORED_KEY_BUNDLE_TEXT} A listing keeps the rows of entities authored in this bundle; their tag, capability and state rows may name another bundle.`,
		}),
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
	description: "Read running-world instance rows from the publisher HTTP SQL snapshot or a separate caller-scoped reader. Scoped reads support entities, actors, actor_spatial_locations, actor_capabilities, actor_equipment_slots, entity_containment, entity_tag and object_state with binding-held Hidden/Internal read authority. Answers include caller/world source epochs and complete, masked or incomplete coverage; inaccessible keys report not_found_in_scope. Does not read files or workspace scratch.",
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
	bundle: Type.Optional(Type.String({ description: AUTHORED_KEY_BUNDLE_TEXT })),
	limit: Type.Optional(
		Type.Integer({ minimum: 0, description: "Belonging-list cap (default 50)." }),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_describe",
	label: "Describe",
	description: "Read one admitted authored entity, its place or containment chain and admitted containment, ownership and equipment. Publisher closure and caller-scoped reads use separate sources. Scoped relationships require both endpoints; an outside endpoint is marked outside_scope without its identity or label. Answers carry source and coverage information.",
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
	description: "Ask a running world whether one body may perform one action on one target now, and which admission check decides. Calls the world's probe. Does not evaluate a predicate, select a template, or perform the act. admitted and disclosed are reported side by side. A refused caller result carries refusal_code; this distinguishes a broken seat pin from missing manifest authority.",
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
		"Local path of the applyset's root manifest, or of the directory that holds it under the default root manifest name. " +
		"The files the root includes are read too. Give exactly one of dir and source; dir needs a host that can read local files.",
});

const APPLYSET_DEPS = Type.Optional(
	Type.Array(Type.String(), {
		description:
			"Local paths of dependency roots (a root manifest or its directory), read only to validate the root. Leave it empty with source.",
	}),
);

export const PORTABLE_SOURCE_PARAMS = Type.Object(
	{
		root_path: Type.String({
			description:
				"Relative logical path of the root manifest, recorded as this applyset's root path. " +
				"No leading slash, no '..' segment, no backslash or colon.",
		}),
		root_toml: Type.String({
			description: "Text of the root manifest; it must declare `applyset = \"<name>\"`.",
		}),
		fragments: Type.Array(
			Type.Object(
				{
					path: Type.String({
						description:
							"Logical path of the included file: the directory of root_path joined with the include path as the root writes it. The root_path rules apply, so an include path with a '..' segment cannot be sent as source.",
					}),
					toml: Type.String({ description: "Text of the included file." }),
				},
				{ additionalProperties: false },
			),
			{
				description:
					"Every file the root includes; a missing one, or two with the same path, is refused.",
			},
		),
	},
	{
		additionalProperties: false,
		description:
			"The applyset root passed as text, for a host that cannot read local files. Give exactly one of dir and source. At most 128 fragments, and at most 1 MiB for all paths and texts together.",
	},
);

export const APPLYSET_APPLY_PARAMS = Type.Object({
	dir: Type.Optional(APPLYSET_DIR),
	source: Type.Optional(PORTABLE_SOURCE_PARAMS),
	dep: APPLYSET_DEPS,
	prune: Type.Optional(
		Type.Boolean({
			description:
				"Also retract rows this applyset applied before that the files no longer name; without it they stay on the world and are listed in prune_candidates. " +
				"Pruning an entity on which the world holds rows the files did not put there, or whose rows cannot be read, is refused unless force=true; a caller without publisher access cannot prune entities. " +
				"With dry_run, world_added_rows lists those rows per entity, and the answer is ok false with a 'cannot look' error when they cannot be read, force or not.",
		}),
	),
	dry_run: Type.Optional(
		Type.Boolean({
			description:
				"Report the difference and send nothing. The answer can be ok true when an apply would be refused: ok is false only for diagnostics or, with prune, an entity it cannot inspect. Review conflicts, not_checked, seal_drift_not_checked, refused_by_extent and prune_candidates.",
		}),
	),
	force: Type.Optional(
		Type.Boolean({
			description:
				"Write the files' rows over the rows listed in conflicts, re-seal the graphs listed in seal_drift_not_checked, and with prune retract an entity with world-added or unreadable rows. " +
				"Drift alone needs no force. After a send that used it, force_used names what it overrode: world_changed, world_added_rows, and root_takeover when the applyset was recorded under another root path. " +
				"It does not lift the refusal for rows a caller without publisher access could not compare.",
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_applyset_apply",
	label: "Apply Applyset",
	description:
		"Compare an applyset root, a manifest that declares `applyset = \"<name>\"` with the files it includes, against the world's record of what this applyset applied before, then send only what differs in one call and wait for the world's verdict. " +
		"Pass dry_run=true first to see the difference without sending anything: the answer lists each row that would change with its class (create, adopt, configure, move or prune), each row the world changed since the last apply (live 'drift', class 'unchanged' when the files leave it alone), the counts, diagnostics, conflicts and the rows it could not check. " +
		"Drift is reported, not refused; conflicts lists the changed rows the files would overwrite. " +
		"Rows the files no longer name stay on the world, listed in prune_candidates, unless prune=true. " +
		"It refuses before sending when the files have diagnostics, when conflicts or seal_drift_not_checked is not empty and force is not set, or when a caller without publisher access has rows other than role bindings whose world state it could not compare. " +
		"If no verdict arrives in time the answer is ok false with sent true: run dry_run again before retrying. " +
		"It needs a live connection; to write rows staged in the scratch workspace, use spellkave_apply_manifest_delta instead.",
	executionMode: "sequential",
	promptSnippet: "Send only the difference between an applyset root and the world; dry_run previews it",
	promptGuidelines: [
		"spellkave_applyset_apply: run it with dry_run=true first and review conflicts, not_checked, seal_drift_not_checked and prune_candidates before sending.",
		"spellkave_applyset_apply: a refusal with code MF-APPLY-030 means another apply landed first; run dry_run=true again, then apply.",
	],
	cli: {
		positionals: ["dir"],
		examples: [
			{
				command: "sk apply -k ./rules/manifest.toml --dry-run",
				description: "show what an apply of the SRD root would send to the current context's world, without sending",
			},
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
	description: "Commit/flush authored rows to the ACTIVE connection-level target (#1968 'connection-level target' decision): default (no params) reads the workspace scratch and flushes it — the transaction end after write verbs (author_place/spawn/define_*). Optional `toml` is an escape hatch for an external delta string. `live` dispatches through r_apply_manifest_delta (upsert semantics, ADR-0085); `local` renders/merges into the target folder's manifest.toml. Falls back to the legacy `context.applyDelta` live port when no `target` is wired (back-compat). Requires EITHER to be wired — throws if neither is (offline authoring with no target has no flush destination). A live apply waits for a subscribed outcome: a new digest seal (ok) or a manifest_apply_outcome row (MF-APPLY code). A mid-segment commit error rolls the world back but may publish no failure row; the waiter then hits the scheduler watchdog, not a short poll.",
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

/**
 * Where a read looks, shared by spellkave_query and spellkave_map_graph: the
 * scratch workspace alone, or the workspace plus one named source. The
 * `explore` reads of spellkave_query read exactly one source instead, and
 * spellkave_explain reads files or the world; each has its own text.
 */
export const READ_SOURCE = Type.Optional(
	Type.Union([Type.Literal("workspace"), Type.Literal("local"), Type.Literal("live")], {
		description:
			"Where to read: 'workspace' only the scratch workspace; 'local' adds the local folder target and 'live' the connected world, each refused when unavailable. " +
			"Omit for the scratch workspace plus the configured target; the answer's source field says which.",
	}),
);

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
		Type.String({ description: `${BUNDLE_FILTER_TEXT}, in a summary or a list; ignored with \`id\`.` }),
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
	source: READ_SOURCE,
	schema: Type.Optional(
		Type.Boolean({
			description:
				"Ask what a row of `kind` may CONTAIN instead of which rows exist (#1983): with `kind`, that " +
				"row kind's required fields, field types, and natural/composite key; without `kind`, the " +
				"row-kind vocabulary itself (every kind the manifest schema defines, flagged for whether this " +
				"tool can also list its rows). Schema covers all 79 manifest row kinds — a superset of the ~53 " +
				"`id`/`pattern` can address: the 40 with a single-column natural key, plus the `*_tag` satellite " +
				"kinds and `tag_capability_grant` with a two-field composite key (finding #9; sk-bwd). Ignores " +
				"`id`/`pattern`/`bundle`/`source`: a " +
				"row kind's shape is the same everywhere, so no source is consulted.",
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_query",
	label: "Query Manifest / Definitions",
	description: "Read the authored world — merges the former spellkave_manifest_inspect + spellkave_lookup, plus the #1968 definition-lookup gap's missing single-row detail/ref-traversal capability, into ONE tool. Dispatch is inferred from which fields you pass (no mode flag): omit `kind` for a workspace/target summary (bundle ids + row-kind -> count map); pass `kind` alone (or with `pattern`) for a bounded catalog list (default ids-only; add fields:'preferred' or fields:[col,…] to project extra scalars — e.g. entities preferred yields name+place_node_id for who-is-where in one call); pass `kind` + `id` for the complete authored row, its source, and (by default) its outbound/inbound refs — chase a ref by re-calling this tool with its own {kind, id} (e.g. a capability -> its affordance_templates -> their action_definitions -> outcome_templates). Sources, in order: the workspace scratch manifest, plus the active connection-level `target` when wired, or the legacy live `context.db` when no target is configured (result.source says which). Offline with neither, this is workspace-only. `source` overrides the source for THIS call only (read-only — write verbs offer no such override).",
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
	source: READ_SOURCE,
}, { additionalProperties: false });

declareTool({
	name: "spellkave_map_graph",
	label: "Map Graph",
	description: "Render the authored place-graph as the shared spatial-graph view. Reads place_graphs, place_nodes, place_edges and actor_spatial_locations from the same sources as spellkave_query, set by the same `source` parameter. output_type picks the ONE artifact computed and returned: 'svg' (default) — this tool's picture-first interactive use case: the raw SVG in details.svg plus an ImageContent PNG for hosts that render tool images (Pi TUI / Ghostty Kitty). 'utf8'/'ascii'/'braille' return that text variant in the like-named details field instead (no image). 'inventory' skips the graph picture entirely, details.inventory only. 'jpg' writes a backdrop-composed JPEG to output_dir/output_name and returns its path as details.jpg_path — no svg/ascii/utf8/braille text in the response.",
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
	bundle: Type.Optional(Type.String({ description: WRITE_BUNDLE_TEXT })),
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
				"Resolution-10 H3 cell of the graph's origin, decimal (e.g. '622051492129996799') or hex; the resolution-7 and -4 cells are derived. " +
				"Set it only on a root outdoor graph; the call checks neither. " +
				"A call with nodes rewrites the graph row: without this field, or with '0', the origin becomes 0. " +
				"To set only an existing graph's origin, use place_graph_id.",
		}),
	),
	place_graph_id: Type.Optional(
		Type.String({
			description:
				"Id of a place graph in the scratch workspace, e.g. 'aoe_blast/arena', whose origin alone to set: with origin_cell_res10 and bundle only, " +
				"the call changes that row's three origin cells and writes no other row, not even a bundle header. It refuses an unknown id, a graph of another bundle, a blank or '0' origin, and a scratch workspace without that bundle's header.",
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
	nodes: Type.Optional(
		Type.Array(PLACE_NODE_PARAMS, {
			description:
				"One or more place nodes sharing one place graph path, the graph id; the first becomes the graph's anchor_node_id. " +
				"Required unless place_graph_id is given.",
		}),
	),
	// Use min/maxItems array (not Type.Tuple): TypeBox tuples emit draft-04
	// `items: [schema, schema]`, which xAI/OpenAI tool schema validation rejects.
	edges: Type.Optional(
		Type.Array(Type.Array(Type.String(), { minItems: 2, maxItems: 2 }), {
			description:
				"[from_node_id, to_node_id] pairs with both ends in `nodes`; required with nodes, [] for none.",
		}),
	),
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
	description:
		"Author one place graph in the scratch workspace, or set only the origin of one already there. " +
		"With nodes and edges (edges [] for none), the call writes the graph row, one place_nodes row per node and one directed place_edges row per [from, to] pair, and adds a [[bundles]] header for the bundle when the scratch workspace has none. " +
		"Nodes take x/y, or all get an automatic layout when any lacks them, and an optional elevation; substrate defaults to outdoor, so pass 'indoor' for buildings. " +
		"The top-level description is the graph's text; nodes[].description, a node's arrival prose. " +
		"With place_graph_id and origin_cell_res10, the call changes only that graph's origin cells.",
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
	bundle: Type.Optional(Type.String({ description: WRITE_BUNDLE_TEXT })),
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
	bundle: Type.Optional(Type.String({ description: WRITE_BUNDLE_TEXT })),
	from: Type.String({
		description:
			"Exact id of the place node where the edge starts, e.g. 'tb/out/pad'. It must already be in the scratch workspace.",
	}),
	to: Type.String({
		description:
			"Exact id of the place node where the edge ends; it must already be in the scratch workspace and differ from from.",
	}),
	bidirectional: Type.Optional(
		Type.Boolean({
			description: "Also create the edge from to back to from. Defaults to true; pass false for a one-way edge.",
		}),
	),
	substrate_crossing: Type.Optional(
		Type.Boolean({
			description:
				"Mark the edges as crossing between substrates, such as outdoor to indoor. " +
				"Omit to set it when the two nodes are in different graphs, or when both name a substrate and they differ.",
		}),
	),
	description: Type.Optional(Type.String({ description: "Text stored on each edge this call writes, e.g. 'a drafty doorway'; omitted, those edges have none." })),
	cell_anchor: Type.Optional(
		Type.String({
			description:
				"H3 cell of the crossing as a decimal string, e.g. '622051492129996799', written as given on substrate-crossing edges only. " +
				"Pass the real resolution-10 cell: omitted or '0', the edges get the placeholder 1.",
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_link_places",
	label: "Link Places",
	description:
		"Create edges between two place nodes that are already in the scratch workspace, in one graph or across two: an edge keyed '<from>-><to>' and, unless bidirectional is false, its reverse. " +
		"An edge between two graphs gets an empty place_graph_id, and the edges are marked as substrate crossings when the graphs differ or both nodes name different substrates, unless substrate_crossing says otherwise. " +
		"The edges carry no affordance of their own and are marked inherit_movement_default (spellkave_set_movement_default sets that default). " +
		"Calling again rewrites each edge row it names: inherit_movement_default is reset to true and an omitted description is dropped, while affordance and metadata rows stay; a one-way call leaves the reverse edge as it is. " +
		"On success the answer lists edge_keys, cross_graph and substrate_crossing. " +
		"To give an edge its own affordance, link first and then use spellkave_bind_edge_affordance (pass bidirectional false after a one-way link); after a re-link, bind again to restore an inherit_movement_default the bind set. " +
		"To mark it as a door, use spellkave_set_metadata with key 'place.door' and target {kind: 'place_edge', ref: <edge key>}, one annotation per direction (spellkave_docs doc=patterns/operable-door); the annotation alone creates neither an affordance nor a lock.",
	executionMode: "sequential",
	promptSnippet: "Link two existing place nodes with walkable edges (cross-graph OK)",
	promptGuidelines: [
		"spellkave_link_places: author both nodes first with spellkave_author_place; it only finds nodes in the scratch workspace.",
		"spellkave_link_places: for an edge that crosses substrates, pass cell_anchor with the real resolution-10 cell of the crossing.",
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
	bundle: Type.Optional(Type.String({ description: WRITE_BUNDLE_TEXT })),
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
	bundle: Type.Optional(Type.String({ description: WRITE_BUNDLE_TEXT })),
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
	bundle: Type.Optional(Type.String({ description: WRITE_BUNDLE_TEXT })),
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
				"Bundle that owns the tag rows this call writes; it may differ from the bundle that placed entity_key. " +
				WRITE_BUNDLE_DEFAULT_TEXT,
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
	bundle: Type.Optional(Type.String({ description: WRITE_BUNDLE_TEXT })),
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
	bundle: Type.Optional(Type.String({ description: WRITE_BUNDLE_TEXT })),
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

// Texts shared by the define_* tools, so the same thing reads the same in every
// tool. The action-chain tools (spellkave_define_capability and its neighbours)
// and the rule-definition tools (spellkave_define_resource, _entity_type,
// _roll_table, _modifier_target, _condition, _niche, _session, _trace_kind) use
// them; each claim is checked offline in
// packages/spellkave-author-tools/src/__tests__/action-chain-text.test.ts,
// rule-definition-text.test.ts or the host's authoring-verbs tests.
/** Last two sentences of a description whose tool saves despite warnings: where rows go, what a successful answer names. */
const chainWriteTail = (ids: string, countNote = ""): string =>
	"Rows go to the scratch workspace, the only place a repeat call replaces them; a successful answer " +
	`names ${ids} and counts the rows in \`rows_added\` (\`rows_replaced\` when above zero)${countNote}. ` +
	"`diagnostics` covers the whole scratch workspace, not only this call's rows; only fatal ones block the " +
	"save, and spellkave_apply_manifest_delta applies the rows.";
/** Where the tag namespaces MF-VAL-298 checks come from. */
const TAG_NAMESPACE_SOURCE_TEXT =
	"headers these tools add declare the bundle id, spellkave_define_bundle's declare none";
const CHAIN_TAGS_TEXT =
	"One tag row per tag, stored as given, e.g. 'aoe_blast.trap'. A tag whose namespace the bundle header " +
	"does not declare gets the non-blocking warning MF-VAL-298, and one without a '.' also MF-VAL-297; " +
	`${TAG_NAMESPACE_SOURCE_TEXT}.`;
/** chainWriteTail's count note for the rule-definition tools: the header a first write adds. */
const RULE_COUNT_NOTE = ", a header it adds for a new bundle included (spellkave_define_bundle)";
/** A reference validation looks up in the scratch workspace only, even with an active target. */
const scratchOnlyRefText = (row: string, code: string): string =>
	`Validation looks for the ${row} in the scratch workspace only, not in the active target (${code}).`;
const CHAIN_ROW_DESCRIPTION_TEXT = "Free-text description stored on the row.";
/** `id` of a rule-definition tool that writes '<bundle>/<id>'. */
const localIdText = (what: string, id: string): string =>
	`Local part of the ${what} id: the call writes '<bundle>/<id>', e.g. '${id}' gives 'aoe_blast/${id}'.`;
/** `display_name` of a rule-definition tool. */
const titleCaseNameText = (what: string, id: string, name: string): string =>
	`Name of the ${what}, default the id in title case, e.g. '${name}' for '${id}'.`;
/** Tags of a row nested in a rule-definition tool's call, such as one roll-table entry. */
const nestedTagsText = (row: string, kind: string): string =>
	`Tags of this ${row}, one ${kind} row each, namespaced like \`tags\`.`;

export const DEFINE_RESOURCE_PARAMS = Type.Object({
	bundle: Type.Optional(Type.String({ description: WRITE_BUNDLE_TEXT })),
	id: Type.String({ description: localIdText("resource", "hp") }),
	display_name: Type.Optional(
		Type.String({ description: titleCaseNameText("resource", "hit_points", "Hit Points") }),
	),
	min_value: Type.Integer({ description: "Lower bound of the pool, e.g. 0." }),
	max_value: Type.Integer({
		description:
			"Upper bound of the pool, e.g. 30. The call does not compare the bounds and `initial_value`; keep " +
			"`min_value` <= `initial_value` <= `max_value`.",
	}),
	initial_value: Type.Optional(
		Type.Integer({
			description:
				"Starting value stored on the definition, e.g. 30; omit to store none. It seeds no instance: " +
				"spellkave_place `resources` or spellkave_define_entity_type `initial_states` sets one.",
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
					"Recovery rule stored on the row, default 'none'. spellkave_docs " +
					"doc=patterns/rest-boundary-resource-refill says the rule refills nothing and shows how a rest does.",
			},
		),
	),
	value_kind: Type.Optional(
		Type.String({ description: "Value kind stored on the row, default 'int'; the call accepts any string." }),
	),
	description: Type.Optional(Type.String({ description: CHAIN_ROW_DESCRIPTION_TEXT })),
	tags: Type.Optional(
		Type.Array(Type.String(), {
			description:
				"One tag row per tag, stored as given, e.g. 'aoe_blast.pool'. Without a target, a tag whose namespace " +
				"the bundle header does not declare blocks the save with warning MF-VAL-298, plus MF-VAL-297 when it " +
				`has no '.'; ${TAG_NAMESPACE_SOURCE_TEXT}.`,
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_define_resource",
	label: "Define Resource (verb PoC)",
	description:
		"Write one resource definition '<bundle>/<id>' with its tags: a pool with integer bounds, such as hit " +
		"points, spell slots or charges. Write it before spellkave_place `resources` seeds a starting value or " +
		"spellkave_define_behavior names it in `effect.resource`; a `cost.pool` that does not exist yet is " +
		"created by spellkave_define_behavior itself. Calling again with the same `bundle` and `id` replaces the " +
		"row and all its tags. Rows go to the scratch workspace, the only place a repeat call replaces them; a " +
		"successful answer names `resource_definition_id` and counts the rows in `rows_added` (`rows_replaced` " +
		`when above zero)${RULE_COUNT_NOTE}. Without ` +
		"a target any diagnostic blocks the save, warnings included, with one only fatal diagnostics do; " +
		"spellkave_apply_manifest_delta applies the rows.",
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
			"workspace as an integer resource from 0 to 100 with initial_value 100 and recovery_rule 'long_rest'.",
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
	bundle: Type.Optional(Type.String({ description: WRITE_BUNDLE_TEXT })),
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
			"Resource or object-state definition id, e.g. 'aoe_blast/hp'; validation refuses one it cannot find " +
			"(MF-VAL-253).",
	}),
	value_bool: Type.Optional(
		Type.Boolean({ description: "Boolean value; when none of the three values is set, the row stores true." }),
	),
	value_int: Type.Optional(Type.Integer({ description: "Integer value, e.g. 30." })),
	value_text: Type.Optional(
		Type.String({ description: "Text value. Set only one of `value_int`, `value_text` and `value_bool`." }),
	),
}, { additionalProperties: false });

export const INITIAL_CAPABILITY_PARAMS = Type.Object({
	capability: Type.String({
		description:
			"Capability id, e.g. 'aoe_blast/walk' from spellkave_define_capability; validation refuses one it cannot " +
			"find (MF-VAL-254).",
	}),
	extent_kind_ref: Type.Optional(
		Type.String({
			description:
				"Extent kind that scopes the grant, set together with `extent_ref`; omit both for an unscoped grant. " +
				"Validation refuses an unknown kind (MF-VAL-101).",
		}),
	),
	extent_ref: Type.Optional(Type.String({ description: "Extent reference paired with `extent_kind_ref`." })),
}, { additionalProperties: false });

export const INITIAL_CONDITION_PARAMS = Type.Object({
	condition: Type.String({
		description:
			"Condition id, e.g. 'aoe_blast/burning' from spellkave_define_condition. Without a target, validation " +
			"refuses one the scratch workspace lacks (MF-VAL-255); with a target it is not checked.",
	}),
	duration_ticks: Type.Optional(
		Type.Integer({ minimum: 0, description: "Duration in ticks stored on the row; omitted, 0 is stored." }),
	),
}, { additionalProperties: false });

export const INITIAL_CONTAINMENT_PARAMS = Type.Object({
	contained_entity_def_id: Type.String({
		description:
			"Entity definition of the contained item, e.g. 'aoe_blast/item/coin'; validation refuses one it cannot " +
			"find (MF-VAL-358).",
	}),
	quantity: Type.Optional(Type.Integer({ minimum: 0, description: "Quantity stored on the row, default 1." })),
}, { additionalProperties: false });

export const INITIAL_EQUIPMENT_PARAMS = Type.Object({
	equipped_entity_def_id: Type.String({
		description:
			"Entity definition of the equipped item, e.g. 'aoe_blast/item/sword'; validation refuses one it cannot " +
			"find (MF-VAL-359). Its `slot_compatibility_predicate` must admit `slot_id` (MF-VAL-315).",
	}),
	slot_id: Type.String({
		description:
			"Equipment slot id, e.g. 'srd/slot/main-hand'; validation refuses one it cannot find (MF-VAL-360). " +
			"spellkave_write_rows writes slots (kind 'equipment_slot_definitions').",
	}),
}, { additionalProperties: false });

/** Entity-definition columns this call stores without validation checking them. */
const uncheckedColumnText = (what: string): string => `${what} stored on the row, default ''; not checked by validation.`;
const uncheckedCapabilitiesText = (column: string): string =>
	`Comma-separated capability ids stored as ${column}, e.g. 'aoe_blast/darkvision'; default '' and not checked ` +
	"by validation.";

export const DEFINE_ENTITY_TYPE_PARAMS = Type.Object({
	bundle: Type.Optional(Type.String({ description: WRITE_BUNDLE_TEXT })),
	id: Type.String({ description: localIdText("entity definition", "npc/goblin") }),
	display_name: Type.Optional(
		Type.String({ description: titleCaseNameText("type", "npc/goblin", "Npc Goblin") }),
	),
	description: Type.Optional(
		Type.String({
			description:
				"Text stored on the definition. spellkave_item_detail can show it to players, so keep rules and " +
				"hidden facts out; spellkave_docs doc=metadata-attachments shows where rules text goes.",
		}),
	),
	tags: Type.Optional(Type.Array(Type.String(), { description: CHAIN_TAGS_TEXT })),
	stackable: Type.Optional(
		Type.Boolean({
			description:
				"true lets an instance carry a quantity above 1, such as a stack of coins; with the default false, " +
				"validation refuses spellkave_place `quantity` above 1 (MF-VAL-339).",
		}),
	),
	lineage_id: Type.Optional(Type.String({ description: uncheckedColumnText("Lineage id") })),
	affordance_seed_id: Type.Optional(Type.String({ description: uncheckedColumnText("Affordance seed id") })),
	on_consume_consequence_id: Type.Optional(
		Type.String({ description: uncheckedColumnText("On-consume consequence template id") }),
	),
	on_destroy_consequence_id: Type.Optional(
		Type.String({ description: uncheckedColumnText("On-destroy consequence template id") }),
	),
	grants_capability_while_equipped: Type.Optional(
		Type.String({ description: uncheckedCapabilitiesText("grants_capability_while_equipped") }),
	),
	grants_capability_while_present_in_location: Type.Optional(
		Type.String({ description: uncheckedCapabilitiesText("grants_capability_while_present_in_location") }),
	),
	slot_compatibility_predicate: Type.Optional(
		Type.String({
			description:
				"Slots an instance fits, in exactly one of four forms: '' (default) or 'true' for any slot, 'false' " +
				"for none, or slot_id == \"<slot id>\" with double quotes for one, e.g. slot_id == " +
				"\"srd/slot/main-hand\". It is no DSL expression.",
		}),
	),
	initial_states: Type.Optional(
		Type.Array(INITIAL_STATE_PARAMS, {
			description: "Starting states, one entity_definition_initial_state row each, e.g. [{state: 'aoe_blast/hp', value_int: 30}].",
		}),
	),
	initial_capabilities: Type.Optional(
		Type.Array(INITIAL_CAPABILITY_PARAMS, {
			description: "Starting capabilities, one entity_definition_initial_capability row each.",
		}),
	),
	initial_conditions: Type.Optional(
		Type.Array(INITIAL_CONDITION_PARAMS, {
			description: "Starting conditions, one entity_definition_initial_condition row each.",
		}),
	),
	initial_containment: Type.Optional(
		Type.Array(INITIAL_CONTAINMENT_PARAMS, {
			description:
				"Starting contents, one entity_definition_initial_containment row each. Contents or equipment that " +
				"lead back to this type are refused (MF-VAL-314).",
		}),
	),
	initial_equipment: Type.Optional(
		Type.Array(INITIAL_EQUIPMENT_PARAMS, {
			description: "Starting equipment, one entity_definition_initial_equipment row each.",
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_define_entity_type",
	label: "Define Entity Type (verb)",
	description:
		"Write one entity definition '<bundle>/<id>', the type an instance names in `entity_def`, with its tags " +
		"and starting rows: states, capabilities, conditions, contents and equipment. It writes no instance; " +
		"spellkave_place places instances of the type, and spellkave_define_behavior's Spawn effect needs it to " +
		"exist. Calling again with the same `bundle` and `id` replaces the row, its tags and all its starting " +
		"rows. " +
		chainWriteTail("`entity_def_id`", RULE_COUNT_NOTE),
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
		description: "Result of this entry as text, e.g. '4' in an 'int' table.",
	}),
	weight: Type.Optional(
		Type.Integer({ minimum: 0, maximum: 4294967295, description: "Weight stored on the entry, default 1." }),
	),
	tags: Type.Optional(
		Type.Array(Type.String(), { description: nestedTagsText("entry", "roll_table_entry_tag") }),
	),
}, { additionalProperties: false });

export const DEFINE_ROLL_TABLE_PARAMS = Type.Object({
	bundle: Type.Optional(Type.String({ description: WRITE_BUNDLE_TEXT })),
	id: Type.String({ description: localIdText("roll table", "loot/scout_drops") }),
	display_name: Type.Optional(
		Type.String({ description: titleCaseNameText("table", "loot/scout_drops", "Loot Scout Drops") }),
	),
	result_kind: Type.String({
		description:
			"Kind of every `result_ref`, stored on the table, e.g. 'int'. Validation refuses an 'int' entry that is " +
			"not a whole number and an 'outcome_graph' entry that names no outcome template (MF-VAL-210); 'text' is " +
			"not checked. The DSL's roll_table('<id>') draws only from an 'int' table. " +
			scratchOnlyRefText("outcome template", "MF-VAL-210"),
	}),
	description: Type.Optional(Type.String({ description: CHAIN_ROW_DESCRIPTION_TEXT })),
	tags: Type.Optional(Type.Array(Type.String(), { description: CHAIN_TAGS_TEXT })),
	entries: Type.Array(ROLL_TABLE_ENTRY_PARAMS, {
		description:
			"Entries in array order; entry n gets authored_order n and the id '<roll_table_id>:<n>'. An 'int' " +
			"table whose entries are 1 to n, all of weight 1, is refused unless tagged 'die' (MF-VAL-317).",
	}),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_define_roll_table",
	label: "Define Roll Table (verb)",
	description:
		"Write one roll table '<bundle>/<id>' with its entries in order and the tags of the table and of each " +
		"entry; it draws nothing. spellkave_docs doc=weighted-int-roll-table shows a weighted 'int' " +
		"table and its DSL draw; doc=patterns/loot-table-drop maps drawn numbers to items in the host, which " +
		"it says is not wired yet. An empty `entries` is refused before anything is written. Calling again with " +
		"the same `bundle` and `id` replaces the table, all its entries and all their tags. " +
		chainWriteTail("`roll_table_id`", RULE_COUNT_NOTE),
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
		description: "Event kind the hook reacts to, e.g. 'Layer2.ResourceDelta'; an unknown kind is refused (MF-VAL-206).",
	}),
	detail_filter_source: Type.Optional(
		Type.String({ description: "Bool DSL filter on the event, stored as given; omit for none." }),
	),
	expression_source: Type.Optional(
		Type.String({
			description:
				"DSL expression of the hook, stored as given. Validation requires it on every hook (MF-VAL-209).",
		}),
	),
}, { additionalProperties: false });

/** Remove-policy and stacking rows of spellkave_define_condition share how their ids are written. */
const conditionVocabularyIdText = (row: string, example: string): string =>
	`Exact ${row} id, not prefixed, e.g. '${example}'. An id outside this bundle's namespace gets the ` +
	"non-blocking warning MF-VAL-291.";
const conditionVocabularyNameText = (row: string, example: string, name: string): string =>
	`Name of the ${row}, default the full id in title case, e.g. '${name}' for '${example}'.`;

export const REMOVE_POLICY_PARAMS = Type.Object({
	id: Type.String({ description: conditionVocabularyIdText("policy", "aoe_blast/remove_policy/on_save") }),
	display_name: Type.Optional(
		Type.String({
			description: conditionVocabularyNameText("policy", "aoe_blast/remove_policy/on_save", "Aoe Blast Remove Policy On Save"),
		}),
	),
	remove_predicate_source: Type.String({
		description: "Bool DSL expression stored as the policy's remove predicate; this call does not parse it.",
	}),
}, {
	additionalProperties: false,
	description:
		"Writes a remove policy row and sets the condition's `remove_time_policy` to its `id`. A later call that " +
		"leaves it out keeps the row but resets `remove_time_policy` to its default, so pass it on every call.",
});

export const STACKING_PARAMS = Type.Object({
	id: Type.String({ description: conditionVocabularyIdText("stacking rule", "aoe_blast/stacking/refresh") }),
	display_name: Type.Optional(
		Type.String({
			description: conditionVocabularyNameText("stacking rule", "aoe_blast/stacking/refresh", "Aoe Blast Stacking Refresh"),
		}),
	),
	stack_count_outcome_source: Type.String({
		description: "Int DSL expression stored as the rule's stack-count outcome; this call does not parse it.",
	}),
	expires_at_tick_outcome_source: Type.String({
		description: "Int DSL expression stored as the rule's expiry outcome; this call does not parse it.",
	}),
}, {
	additionalProperties: false,
	description:
		"Writes a stacking rule row and sets the condition's `stacking_rule` to its `id`. A later call that " +
		"leaves it out keeps the row but resets `stacking_rule` to its default, so pass it on every call.",
});

export const DEFINE_MODIFIER_TARGET_PARAMS = Type.Object({
	bundle: Type.Optional(Type.String({ description: WRITE_BUNDLE_TEXT })),
	target_id: Type.String({
		minLength: 1,
		description: "Exact target id, never prefixed by this call, e.g. 'aoe_blast/attack_roll' or 'ResolutionCheck'.",
	}),
	display_name: Type.Optional(
		Type.String({
			description: "Name of the target, default the target_id in title case, e.g. 'Aoe Blast Attack Roll'.",
		}),
	),
	shape: Type.Union([Type.Literal("Numeric"), Type.Literal("Mode"), Type.Literal("Reference")], {
		description:
			"Shape stored on the row; spellkave_docs doc=patterns/cross-party-capability-gate uses 'Numeric' for " +
			"roll targets. The call does not check modifiers against it, and refuses `roll_axis` with 'Reference'.",
	}),
	roll_axis: Type.Optional(
		Type.Union([Type.Literal("Target"), Type.Literal("Actor")], {
			description:
				"Roll axis stored on the row; omit for none. spellkave_docs doc=patterns/cross-party-capability-gate " +
				"shows a 'Target' axis and a target without one; it has no 'Actor' example.",
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_define_modifier_target",
	label: "Define Modifier Target (verb)",
	description:
		"Write one modifier target under the exact `target_id`, without a bundle prefix: the id a modifier's " +
		"`applies_to` names in spellkave_define_condition, which refuses a target not defined in its bundle or " +
		"that bundle's depends_on closure. A `target_id` that another bundle's row already uses in the scratch " +
		"workspace or the active target is refused, naming that bundle: add it to depends_on and reuse its " +
		"target, or pick another id. Calling again with the same `bundle` and `target_id` replaces the row, so a " +
		"`roll_axis` left out is removed. " +
		chainWriteTail("`target_id`", RULE_COUNT_NOTE),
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
	id: Type.String({
		description:
			"Local part of the template id: the call writes '<bundle>/<id>', e.g. 'blinded/attack_penalty'. The id " +
			"is per bundle, not per condition: another condition's modifier with the same id replaces this one.",
	}),
	display_name: Type.Optional(
		Type.String({ description: titleCaseNameText("template", "blinded/attack_penalty", "Blinded Attack Penalty") }),
	),
	applies_to: Type.String({
		description:
			"Modifier target id, e.g. 'aoe_blast/attack_roll'. A target not defined in this bundle or its " +
			"depends_on closure is refused before writing (spellkave_define_modifier_target writes one); '' skips " +
			"the check.",
	}),
	modifier_expression_source: Type.String({
		description:
			"DSL expression for the modifier's value, written as a let binding, e.g. 'let bonus = 2; bonus'; a bare " +
			"'2' is refused (MF-VAL-204).",
	}),
	predicate_source: Type.Optional(
		Type.String({ description: "Bool DSL gate of the modifier, default '' for none; a non-Bool expression is refused (MF-VAL-201)." }),
	),
	priority: Type.Optional(
		Type.Integer({
			minimum: -2147483648,
			maximum: 2147483647,
			description: "Priority stored on the template, default 0.",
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
					"How the value applies, stored on the template, default 'Plus'. The call does not check it against " +
					"the target's shape.",
			},
		),
	),
	replace_template_id: Type.Optional(
		Type.String({ description: "Template id stored for a 'Replace' modifier; not checked by validation." }),
	),
	tags: Type.Optional(
		Type.Array(Type.String(), { description: nestedTagsText("modifier", "modifier_template_tag") }),
	),
}, { additionalProperties: false });

/** remove_time_policy and stacking_rule: a reference by id, or the id of the row written alongside. */
const conditionReferenceText = (row: string, field: string, fallback: string): string =>
	`${row} id stored on the condition, default '${fallback}'; not checked by validation. With \`${field}\` set, omit it or give ` +
	`the same id, as another id is refused.`;

export const DEFINE_CONDITION_PARAMS = Type.Object({
	bundle: Type.Optional(Type.String({ description: WRITE_BUNDLE_TEXT })),
	id: Type.String({ description: localIdText("condition", "burning") }),
	display_name: Type.Optional(
		Type.String({ description: titleCaseNameText("condition", "on_fire", "On Fire") }),
	),
	description: Type.Optional(Type.String({ description: CHAIN_ROW_DESCRIPTION_TEXT })),
	tags: Type.Optional(Type.Array(Type.String(), { description: CHAIN_TAGS_TEXT })),
	gate_predicate_source: Type.Optional(
		Type.String({
			description:
				"Bool DSL gate stored on the condition, e.g. \"actor.has_capability('aoe_blast/true_sight') == false\"; " +
				"default '' for none. A non-Bool expression is refused (MF-VAL-201).",
		}),
	),
	observable: Type.Optional(Type.Boolean({ description: "Observable flag stored on the condition, default true." })),
	grants_capability_while_active: Type.Optional(
		Type.Array(Type.String(), {
			description:
				"Capability ids stored as grants_capability_while_active; validation refuses one it cannot find " +
				"(MF-VAL-316). spellkave_docs doc=patterns/condition-grant-and-suppression explains grants and " +
				"suppressions.",
		}),
	),
	suppresses_capability_while_active: Type.Optional(
		Type.Array(Type.String(), {
			description:
				"Capability ids stored as suppresses_capability_while_active; validation refuses one it cannot find " +
				"(MF-VAL-316).",
		}),
	),
	implies: Type.Optional(
		Type.Array(Type.String(), {
			description:
				"Condition ids stored as implies, e.g. ['aoe_blast/prone']. Without a target, validation refuses one " +
				"the scratch workspace lacks (MF-VAL-226); with a target they are not checked.",
		}),
	),
	hooks: Type.Optional(
		Type.Array(CONDITION_HOOK_PARAMS, {
			description: "Event hooks of the condition; spellkave_docs doc=patterns/condition-hook-on-event shows one.",
		}),
	),
	remove_time_policy: Type.Optional(
		Type.String({
			description: conditionReferenceText(
				"Remove policy",
				"remove_policy",
				"core/remove_policy/independent_lifetime",
			),
		}),
	),
	remove_policy: Type.Optional(REMOVE_POLICY_PARAMS),
	stacking_rule: Type.Optional(
		Type.String({ description: conditionReferenceText("Stacking rule", "stacking", "core/stacking/single") }),
	),
	stacking: Type.Optional(STACKING_PARAMS),
	modifier_template_id: Type.Optional(
		Type.String({
			description:
				"Modifier template the condition names, default ''. Omit it with exactly one `modifiers` entry, which " +
				"it then names; with several, set it or the call is refused. Validation refuses an id it cannot find " +
				"(MF-VAL-101) and looks for it in the scratch workspace only, not in the active target.",
		}),
	),
	modifiers: Type.Optional(
		Type.Array(MODIFIER_PARAMS, {
			description: "Modifier templates written with the condition, each '<bundle>/<id>' with its tags.",
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_define_condition",
	label: "Define Condition (verb)",
	description:
		"Write one condition definition '<bundle>/<id>' with its tags, and in the same call any modifier " +
		"templates, remove policy and stacking rule it uses. Write it before anything names it, such as " +
		"spellkave_define_behavior's ApplyStatus effect or an entity type's `initial_conditions`, and write a " +
		"modifier's `applies_to` target first with spellkave_define_modifier_target. Calling again with the same " +
		"`bundle` and `id` replaces the condition row and its tags; modifiers, remove policy and stacking rule " +
		"are replaced by their own ids, and those a call leaves out stay in the scratch workspace. " +
		chainWriteTail("`condition_definition_id`", RULE_COUNT_NOTE),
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
	// Run against an offline workspace in @spellkave/author-tools' contract-examples test and, in
	// order, by the generated AUTHOR tool reference after spellkave_define_modifier_target's
	// example call, which writes the target.
	examples: [
		{
			description:
				"Writes condition aoe_blast/blinded and modifier aoe_blast/blinded/attack_penalty, a Disadvantage on " +
				"the target aoe_blast/attack_roll, which spellkave_define_modifier_target writes first.",
			args: {
				bundle: "aoe_blast",
				id: "blinded",
				modifiers: [
					{
						id: "blinded/attack_penalty",
						applies_to: "aoe_blast/attack_roll",
						modifier_expression_source: "let bonus = 0; bonus",
						delta_kind: "Disadvantage",
					},
				],
			},
		},
	],
});

export const NICHE_ATTACHMENT_PARAMS = Type.Object({
	node: Type.Optional(
		Type.String({
			description:
				"Place node id, e.g. 'aoe_blast/arena/fringe'; not checked by validation. Set exactly one of `node` " +
				"and `edge`, or the call is refused.",
		}),
	),
	edge: Type.Optional(
		Type.Integer({
			minimum: 0,
			description: "Numeric place edge id, stored as given; not checked by validation.",
		}),
	),
	visibility: Type.Optional(
		Type.String({
			description:
				"Visibility of the attachment: 'Public' (default), 'Local', 'Hidden', 'Internal' or 'Discoverable'; " +
				"another value is refused (MF-VAL-337).",
		}),
	),
	condition_bool: Type.Optional(
		Type.Boolean({ description: "condition_bool flag stored on the attachment, default true." }),
	),
	ecological_invariant: Type.Optional(
		Type.Boolean({ description: "ecological_invariant flag stored on the attachment, default false." }),
	),
}, { additionalProperties: false });

export const DEFINE_NICHE_PARAMS = Type.Object({
	bundle: Type.Optional(Type.String({ description: WRITE_BUNDLE_TEXT })),
	id: Type.String({ description: localIdText("niche", "trap/plate") }),
	display_name: Type.Optional(
		Type.String({ description: titleCaseNameText("niche", "trap/plate", "Trap Plate") }),
	),
	description: Type.String({
		description: "Description stored on the niche, e.g. 'A pressure plate in the floor.'; '' is accepted.",
	}),
	tags: Type.Optional(Type.Array(Type.String(), { description: CHAIN_TAGS_TEXT })),
	predicate_source: Type.Optional(
		Type.String({
			description:
				"Bool DSL predicate stored on the niche, e.g. \"target.has_tag('aoe_blast.trap')\"; default '' for " +
				"none. A non-Bool expression is refused (MF-VAL-201).",
		}),
	),
	attachments: Type.Optional(
		Type.Array(NICHE_ATTACHMENT_PARAMS, {
			description: "Attachments of the niche to place nodes or edges, one spatial_niche_attachments row each.",
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_define_niche",
	label: "Define Niche (verb)",
	description:
		"Write one place niche '<bundle>/<id>' (provider 'place') with its tags and its attachments to place " +
		"nodes or edges, such as the niche spellkave_define_affordance's `niche_id` needs. To attach a niche whose " +
		"id is not '<bundle>/<id>', such as one of another bundle, write a spatial_niche_attachments row with " +
		"spellkave_write_rows. Calling again with the same `bundle` and `id` replaces the row, its tags and every " +
		"attachment with this niche id, those written with spellkave_write_rows included. " +
		chainWriteTail("`niche_id`", RULE_COUNT_NOTE),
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

// Field texts shared by the action-chain tools (spellkave_define_capability,
// _consequence, _action, _affordance, _action_verb), so the same column reads
// the same in every tool. Refusals, defaults and stored values are checked
// offline in packages/spellkave-author-tools/src/__tests__/action-chain-text.test.ts
// or the host's authoring-verbs tests; run-time effects are left to the
// spellkave_docs pages the texts name. chainWriteTail, CHAIN_TAGS_TEXT and
// CHAIN_ROW_DESCRIPTION_TEXT are declared above spellkave_define_resource,
// which uses them first.
const CHAIN_LOOKUP_TEXT = "the scratch workspace, the live world or the active target";
const CHAIN_PREDICATE_TEXT =
	"Bool DSL condition on the affordance, e.g. \"actor.has_capability('core/walk')\"; omit for none, " +
	"which sets predicate_bool true. Keep dice rolls out of it; spellkave_docs " +
	"doc=interaction-dsl-and-world-authoring explains why.";
const CHAIN_RANGE_TEXT =
	"Reach in metres stored on the affordance, default 0; e.g. 1.524 for 5 feet. spellkave_docs " +
	"doc=interaction-dsl-and-world-authoring explains the distance it gates.";
const CHAIN_EFFECT_REF_TEXT = "Effect definition id stored as the template's effect_refs_csv; omit for none.";
const CHAIN_FRAME_WRITES_TEXT =
	"Frame writes in order, the array index becoming each row's ordinal: an object keyed by the " +
	"operation, e.g. {\"Inscribe\": {...}} or {\"ModifyResource\": {...}}, or the string 'BreakPlaceSeal'. " +
	"Copy each operation's fields from a docs example, such as the Inscribe writes in spellkave_docs " +
	"doc=interaction-dsl-and-world-authoring. Omit for a consequence without frame writes.";

/** Field texts of the action_definitions columns spellkave_define_action and spellkave_define_action_verb share. */
const ACTION_ROW_TEXT = {
	cost_time_ms:
		"Fiction time the action costs in milliseconds, default 0. Above 5000 validation requires " +
		"`session_def_id` (MF-VAL-395); spellkave_docs doc=action-economy and doc=long-running-actions explain " +
		"how the time is spent.",
	resolution_mode:
		"Default 'Deterministic'. 'Stochastic' requires a non-empty `resolution_predicate_source` and an " +
		"`on_failure` (MF-VAL-348).",
	resolution_predicate_source:
		"Bool DSL roll expression stored for a 'Stochastic' action, e.g. 'd20 >= 13'; default ''. spellkave_docs " +
		"doc=patterns/offer-vs-resolution-roll explains why the roll belongs here, not in the predicate.",
	resolution_scope:
		"Resolution scope id stored on the action, e.g. 'srd/attack_roll'; omit for none. spellkave_docs " +
		"doc=patterns/cross-party-capability-gate shows a modifier target that a matching scope selects.",
	non_steering:
		"true marks the action's writes on its target as non-steering; default false. spellkave_docs " +
		"doc=patterns/operable-door sets it on cooperative world-state actions; never set it for a hostile effect.",
	session_def_id:
		"Session definition id, required when `cost_time_ms` is above 5000 (MF-VAL-395); write it with " +
		"spellkave_define_session. Default ''.",
	self_eligible:
		"true lets the acting actor target itself; default false. On a reaction it also makes the actor a " +
		"candidate reactor, and the success consequence then needs a ModifyResource budget or the action a " +
		"`spends_channel` (MF-VAL-263; spellkave_docs doc=repairs/self-eligible-reaction-budget).",
	self_only:
		"true refuses every target but the acting actor; default false. Set `self_eligible` too: the SDK's " +
		"NPC brain lets an actor target itself only with `self_eligible`.",
	reaction_eligibility:
		"Bool DSL expression over a candidate reactor, e.g. \"actor.has_capability('aoe_blast/trigger/plate')\". " +
		"With it or `reaction_trigger` the action is a reaction (spellkave_docs " +
		"doc=patterns/post-commit-hit-reaction); omit both for an ordinary action.",
	reaction_window_ms: "Reaction window length in milliseconds stored on the action, e.g. 3000; omit to store none.",
	reaction_trigger:
		"Bool DSL expression over the triggering event, e.g. \"$event.kind == 'r_move'\"; omit for none. " +
		"Reading world.* or session.* is refused (MF-VAL-239).",
} as const;

export const DEFINE_AFFORDANCE_PARAMS = Type.Object({
	bundle: Type.Optional(Type.String({ description: WRITE_BUNDLE_TEXT })),
	id: Type.String({
		description:
			"Key stem of both rows: outcome '<bundle>/<id>/outcome' and affordance '<bundle>/<id>/affordance', " +
			"e.g. 'trap/plate'. spellkave_define_action_verb with the same `bundle` and `id` writes the same two " +
			"ids, so each call replaces the other's rows.",
	}),
	niche_id: Type.String({
		description:
			`Niche the affordance sits at, e.g. 'aoe_blast/trap/plate' from spellkave_define_niche. It needs a ` +
			`niche_definitions row in ${CHAIN_LOOKUP_TEXT}, or the call is refused.`,
	}),
	capability_id: Type.String({
		description:
			`Capability the affordance requires, e.g. 'core/walk'. It must already exist in ${CHAIN_LOOKUP_TEXT}, ` +
			"or the call is refused; the call grants it to nobody.",
	}),
	display_name: Type.Optional(
		Type.String({
			description:
				"Name of the outcome and the affordance, default the id in title case, e.g. 'Trap Plate'.",
		}),
	),
	predicate_source: Type.Optional(
		Type.String({
			description:
				`${CHAIN_PREDICATE_TEXT} A condition reading world-wide state, such as world.tick, needs ` +
				"`accepts_global_storm` (MF-VAL-202), which this call cannot set: use spellkave_define_action_verb " +
				"or spellkave_write_rows.",
		}),
	),
	range_m: Type.Optional(
		Type.Number({
			description: CHAIN_RANGE_TEXT,
		}),
	),
	outcome_expression_source: Type.Optional(
		Type.String({
			description:
				"DSL outcome expression stored on the outcome, e.g. \"invoke_outcome_graph('aoe_blast/trap/plate/graph')\". " +
				"Set this or `manipulation_action_id`, not both.",
		}),
	),
	manipulation_action_id: Type.Optional(
		Type.String({
			description:
				"Action the outcome names, e.g. 'aoe_blast/trigger_plate'; the call does not check that it exists, " +
				"so write it with spellkave_define_action. The outcome also gets outcome_bool true. Set this or " +
				"`outcome_expression_source`, not both.",
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_define_affordance",
	label: "Define Affordance (verb)",
	description:
		"Write an outcome '<bundle>/<id>/outcome' and an affordance '<bundle>/<id>/affordance' at an existing " +
		`niche for holders of an existing capability (both looked up in ${CHAIN_LOOKUP_TEXT}), such as a ` +
		"pressure plate; it grants nothing. The outcome names an action in `manipulation_action_id`, which is " +
		"not checked, or an expression in `outcome_expression_source`: set exactly one, or the call is refused. " +
		"It cannot set the affordance's `spends_channel`, `accepts_global_storm` or `composes`; " +
		"spellkave_define_action_verb writes those with the action, outcome and success consequence, " +
		"spellkave_write_rows writes any column, and spellkave_define_behavior writes an ability granted to " +
		"actors. Calling again with the same `bundle` and `id` replaces both rows. " +
		chainWriteTail("`outcome_template_id` and `template_id`"),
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
	bundle: Type.Optional(Type.String({ description: WRITE_BUNDLE_TEXT })),
	id: Type.String({
		description:
			"Local part of the capability id: the call writes '<bundle>/<id>', e.g. 'trigger/plate' gives " +
			"'aoe_blast/trigger/plate'. Write an id without that prefix, such as 'frontier.apply_manifest', with " +
			"spellkave_write_rows.",
	}),
	actor_kind: Type.String({
		description: "Actor kind stored on the definition as given, e.g. 'entity'; no value is checked, and '' passes too.",
	}),
	display_name: Type.Optional(
		Type.String({
			description: "Name of the capability, default the id in title case, e.g. 'Trigger Plate' for 'trigger/plate'.",
		}),
	),
	description: Type.String({
		description:
			"Description stored on the definition, e.g. 'Can trip the arena pressure plate.'; the row needs " +
			"one, but '' is accepted.",
	}),
	default_visibility: Type.Optional(
		Type.String({
			description:
				"Default visibility class stored on the definition: 'Public' (default), 'Local', 'Hidden', 'Internal' " +
				"or 'Discoverable'; another value is refused (MF-VAL-337). spellkave_docs " +
				"doc=interaction-dsl-and-world-authoring explains the classes and the per-grant override.",
		}),
	),
	tags: Type.Optional(
		Type.Array(Type.String(), { description: CHAIN_TAGS_TEXT }),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_define_capability",
	label: "Define Capability (verb)",
	description:
		"Write one capability definition '<bundle>/<id>' with its tags; it grants the capability to nobody. " +
		"Use it before spellkave_define_action, spellkave_define_action_verb or spellkave_define_affordance, " +
		"which refuse a capability id that does not exist yet. To grant one to a placed actor, " +
		"spellkave_bind_actor also writes the actor's identity row, by default binding the caller as " +
		"'primary', while spellkave_write_rows with kind 'actor_capabilities' grants without it; " +
		"spellkave_define_behavior writes its own capability, or reuses one with `emit_capability: false`, and " +
		"grants it. Calling again with the same `bundle` and `id` replaces the row and all its tags. " +
		chainWriteTail("`capability_id`"),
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
	bundle: Type.Optional(Type.String({ description: WRITE_BUNDLE_TEXT })),
	id: Type.String({
		description:
			"Local part of the template id: the call writes '<bundle>/<id>', e.g. 'trap/plate/success' gives " +
			"'aoe_blast/trap/plate/success'.",
	}),
	effect_ref: Type.Optional(
		Type.String({
			description: CHAIN_EFFECT_REF_TEXT,
		}),
	),
	description: Type.Optional(
		Type.String({ description: CHAIN_ROW_DESCRIPTION_TEXT }),
	),
	frame_writes: Type.Optional(
		Type.Array(
			Type.Union([Type.Record(Type.String(), Type.Unknown()), Type.Literal("BreakPlaceSeal")]),
			{
				description: CHAIN_FRAME_WRITES_TEXT,
			},
		),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_define_consequence",
	label: "Define Consequence (verb)",
	description:
		"Write one consequence template '<bundle>/<id>' with its frame writes, for the ids that " +
		"spellkave_define_action's `on_success` and `on_failure` name. To change only an existing action's " +
		"consequence, call it with that template's bundle and local id, e.g. 'trap/plate/inspect/success'; a " +
		"later spellkave_define_action_verb or spellkave_define_behavior run for the action writes its own " +
		"again. spellkave_write_rows appends frame writes without replacing the earlier ones. Calling again " +
		"with the same `bundle` and `id` replaces the template and all its frame writes. " +
		chainWriteTail("`template_id`"),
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
	// Run against an offline workspace in @spellkave/author-tools' contract-examples test and, in
	// order, by the generated AUTHOR tool reference.
	examples: [
		{
			description:
				"Writes consequence aoe_blast/trap/plate/success with one Inscribe frame write of trace kind " +
				"'trap_triggered' at ordinal 0.",
			args: {
				bundle: "aoe_blast",
				id: "trap/plate/success",
				frame_writes: [
					{
						Inscribe: {
							kind: "trap_triggered",
							location_kind: "binding",
							location_ref: "ActorSpatialRef",
							payload_json: '{"trap":"plate"}',
						},
					},
				],
			},
		},
	],
});

export const DEFINE_ACTION_PARAMS = Type.Object({
	bundle: Type.Optional(Type.String({ description: WRITE_BUNDLE_TEXT })),
	id: Type.String({
		description:
			"Local part of the action id: the call writes '<bundle>/<id>', e.g. 'trigger_plate' gives " +
			"'aoe_blast/trigger_plate'.",
	}),
	required_capability: Type.String({
		description:
			`Capability the action requires, e.g. 'aoe_blast/trigger/plate'. It must be non-empty and already ` +
			`exist in ${CHAIN_LOOKUP_TEXT}, or the call is refused; spellkave_define_action_verb writes an ` +
			"action without one.",
	}),
	on_success: Type.String({
		description:
			"Consequence template id for a success, e.g. 'aoe_blast/trap/plate/success'; the call does not " +
			"check that it exists, so write it with spellkave_define_consequence.",
	}),
	on_failure: Type.Optional(
		Type.String({
			description:
				"Consequence template id for a failure, default '' (none); required with resolution_mode " +
				"'Stochastic' (MF-VAL-348).",
		}),
	),
	display_name: Type.Optional(
		Type.String({
			description: "Name of the action, default the id in title case, e.g. 'Trigger Plate' for 'trigger_plate'.",
		}),
	),
	cost_time_ms: Type.Optional(
		Type.Integer({
			minimum: 0,
			description: ACTION_ROW_TEXT.cost_time_ms,
		}),
	),
	resolution_mode: Type.Optional(
		Type.Union(
			[Type.Literal("Deterministic"), Type.Literal("Stochastic"), Type.Literal("Deferred")],
			{
				description: ACTION_ROW_TEXT.resolution_mode,
			},
		),
	),
	resolution_predicate_source: Type.Optional(
		Type.String({
			description: ACTION_ROW_TEXT.resolution_predicate_source,
		}),
	),
	resolution_scope: Type.Optional(
		Type.String({
			description: ACTION_ROW_TEXT.resolution_scope,
		}),
	),
	non_steering: Type.Optional(
		Type.Boolean({
			description: ACTION_ROW_TEXT.non_steering,
		}),
	),
	session_def_id: Type.Optional(
		Type.String({
			description: ACTION_ROW_TEXT.session_def_id,
		}),
	),
	resumable: Type.Optional(
		Type.Boolean({
			description:
				"Stored on the action, default false; spellkave_docs doc=long-running-actions explains how true " +
				"credits an interrupted session's progress to the next one.",
		}),
	),
	self_eligible: Type.Optional(
		Type.Boolean({
			description: ACTION_ROW_TEXT.self_eligible,
		}),
	),
	self_only: Type.Optional(
		Type.Boolean({
			description: ACTION_ROW_TEXT.self_only,
		}),
	),
	spends_channel: Type.Optional(
		Type.String({
			description:
				"Economy channel id stored on the action, e.g. 'srd/economy_channel/primary'; omit for none. " +
				"spellkave_docs doc=action-economy keeps the same id on the affordance, which " +
				"spellkave_define_action_verb or spellkave_write_rows writes.",
		}),
	),
	reaction_eligibility: Type.Optional(
		Type.String({
			description: ACTION_ROW_TEXT.reaction_eligibility,
		}),
	),
	reaction_window_ms: Type.Optional(
		Type.Integer({
			minimum: 0,
			description: ACTION_ROW_TEXT.reaction_window_ms,
		}),
	),
	reaction_trigger: Type.Optional(
		Type.String({
			description: ACTION_ROW_TEXT.reaction_trigger,
		}),
	),
	description: Type.Optional(
		Type.String({ description: CHAIN_ROW_DESCRIPTION_TEXT }),
	),
	tags: Type.Optional(
		Type.Array(Type.String(), { description: CHAIN_TAGS_TEXT }),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_define_action",
	label: "Define Action (verb)",
	description:
		"Write one action definition '<bundle>/<id>' with its tags, naming the capability it requires and " +
		"its consequence ids; it grants nothing and writes no affordance. Use it for an action that " +
		"spellkave_define_affordance names in `manipulation_action_id`, or for a reaction, which needs no " +
		"affordance; spellkave_define_action_verb writes an action with its outcome, affordance and success " +
		"consequence, and spellkave_define_behavior writes a whole ability and grants it. " +
		`\`required_capability\` must already exist in ${CHAIN_LOOKUP_TEXT}; ` +
		"the consequence ids are not checked, so write them with spellkave_define_consequence. Calling again " +
		"with the same `bundle` and `id` replaces the row and all its tags. " +
		chainWriteTail("`action_id`"),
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

/** Session columns this call stores without validation checking them. */
const storedSessionText = (what: string, fallback: string): string =>
	`${what} stored on the row, default ${fallback}; not checked by validation.`;
const busyPredicateText = (which: string): string =>
	`Busy-policy ${which} predicate, stored as given; omit for none. spellkave_docs doc=long-running-actions ` +
	"explains the busy policy.";

export const DEFINE_SESSION_PARAMS = Type.Object({
	bundle: Type.Optional(Type.String({ description: WRITE_BUNDLE_TEXT })),
	id: Type.String({ description: localIdText("session", "channel_ritual") }),
	turn_rule: Type.Optional(Type.String({ description: storedSessionText("Turn rule", "'Sequential'") })),
	round_duration_ms: Type.Optional(
		Type.Integer({
			minimum: 0,
			description:
				"Round duration in milliseconds stored on the row, e.g. 6000; default 0. spellkave_docs " +
				"doc=running-an-authored-act says combat turns advance by an end-of-turn call, not by this value.",
		}),
	),
	termination_pred: Type.Optional(
		Type.String({
			description:
				"Termination predicate, e.g. \"world.tick - session.stat('opened_at') >= " +
				"session.stat('promoted_duration_ticks')\" for a timed session; default ''. Not checked by validation.",
		}),
	),
	winner_predicate: Type.Optional(Type.String({ description: storedSessionText("Winner predicate", "''") })),
	on_terminate: Type.Optional(
		Type.String({ description: storedSessionText("On-terminate consequence template id", "''") }),
	),
	participants_pred: Type.Optional(
		Type.String({
			description: "Participants predicate stored on the row, default ''; one that does not parse is refused (MF-VAL-398).",
		}),
	),
	busy_allow_pred: Type.Optional(Type.String({ description: busyPredicateText("allow") })),
	busy_break_pred: Type.Optional(Type.String({ description: busyPredicateText("break") })),
	legal_moves_csv: Type.Optional(
		Type.String({ description: storedSessionText("Comma-separated move-template ids", "''") }),
	),
	initial_state: Type.Optional(Type.String({ description: storedSessionText("Initial state as JSON text", "''") })),
	visibility_policy: Type.Optional(
		Type.String({ description: storedSessionText("Visibility policy", "'Public'") }),
	),
	stakes_required: Type.Optional(Type.String({ description: storedSessionText("Required stakes", "''") })),
	turn_scheduler_id: Type.Optional(
		Type.String({
			description:
				"Turn scheduler id, e.g. 'aoe_blast/initiative'; default '' for none, which spellkave_docs " +
				"doc=long-running-actions keeps for clock-only sessions, not combat. Validation refuses an id with no " +
				"turn_scheduler row (MF-VAL-241); write one with spellkave_write_rows, kind 'turn_scheduler'. " +
				scratchOnlyRefText("turn_scheduler row", "MF-VAL-241"),
		}),
	),
	auto_join_on_targeting: Type.Optional(
		Type.Boolean({ description: "auto_join_on_targeting flag stored on the row, default false." }),
	),
	combat_grid_blueprint_id: Type.Optional(
		Type.String({
			description:
				`${storedSessionText("Combat grid blueprint id", "''")} spellkave_write_rows writes blueprints, kind ` +
				"'combat_grid_blueprints'.",
		}),
	),
	turn_eligibility_pred: Type.Optional(
		Type.String({
			description:
				"Bool DSL predicate over each participant as `actor`, e.g. \"actor.status('aoe_blast/prone') == " +
				"false\"; omit for none. Validation refuses one that does not parse or reads more than the actor, such " +
				"as world.tick (MF-VAL-334).",
		}),
	),
	description: Type.Optional(Type.String({ description: CHAIN_ROW_DESCRIPTION_TEXT })),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_define_session",
	label: "Define Session (verb)",
	description:
		"Write one session definition '<bundle>/<id>'. An action whose `cost_time_ms` is above 5000 needs one " +
		"as its `session_def_id` in spellkave_define_action or spellkave_define_action_verb (MF-VAL-395); " +
		"spellkave_docs doc=long-running-actions explains that session and its busy policy. A session such as a " +
		"combat encounter with rounds is opened on its own: the DM tool spellkave_session_open opens one by " +
		"`session_def_id`, and doc=running-an-authored-act shows one opened with participants. Validation checks " +
		"`turn_scheduler_id`, `participants_pred` and `turn_eligibility_pred` and no other field. Calling again " +
		"with the same `bundle` and `id` replaces the row, so a field left out returns to its default. " +
		chainWriteTail("`session_def_id`", RULE_COUNT_NOTE),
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
			description: CHAIN_EFFECT_REF_TEXT,
		}),
	),
	description: Type.Optional(
		Type.String({ description: CHAIN_ROW_DESCRIPTION_TEXT }),
	),
	frame_writes: Type.Optional(
		Type.Array(
			Type.Union([Type.Record(Type.String(), Type.Unknown()), Type.Literal("BreakPlaceSeal")]),
			{
				description: CHAIN_FRAME_WRITES_TEXT,
			},
		),
	),
}, {
	additionalProperties: false,
	description:
		"The success consequence '<action>/<consequence_id_suffix>' the action's on_success names; omit for one " +
		"without frame writes or effect.",
});

export const DEFINE_ACTION_VERB_PARAMS = Type.Object({
	bundle: Type.Optional(Type.String({ description: WRITE_BUNDLE_TEXT })),
	id: Type.String({
		description:
			"Local part of the action id '<bundle>/<id>'; the outcome, affordance and consequence ids extend it, " +
			"e.g. 'trap/plate/inspect' gives affordance 'aoe_blast/trap/plate/inspect/affordance'. With the " +
			"default `outcome_id_suffix`, spellkave_define_affordance with the same `bundle` and `id` writes the " +
			"same outcome and affordance ids, so each call replaces the other's rows.",
	}),
	required_capability: Type.Optional(
		Type.String({
			description:
				"Capability the action requires, and the affordance unless `affordance_capability_id` is set, e.g. " +
				"'aoe_blast/trigger/plate'. Omit or pass '' for none; a non-empty id must already exist in " +
				`${CHAIN_LOOKUP_TEXT}, or the call is refused.`,
		}),
	),
	affordance_capability_id: Type.Optional(
		Type.String({
			description:
				"Capability the affordance requires instead of `required_capability`, e.g. one only a single " +
				"creature holds while the action keeps a shared one; '' leaves the affordance without one. A " +
				"non-empty id must already exist like `required_capability`.",
		}),
	),
	niche_id: Type.String({
		description:
			"Niche the affordance sits at; the call does not check that it exists. For 'capability:<capability " +
			"id>' it writes that niche with provider 'actor' when the scratch workspace has none, without looking " +
			"in the live world or target; a scratch row that names a provider, such as 'place' from " +
			"spellkave_define_behavior, keeps it. Give any other niche its own row with spellkave_define_niche " +
			"(place) or spellkave_write_rows (entity); spellkave_docs doc=getting-started-with-verbs explains " +
			"providers.",
	}),
	display_name: Type.Optional(
		Type.String({
			description:
				"Name of the action, outcome and affordance, default the id in title case, e.g. 'Trap Plate Inspect'.",
		}),
	),
	description: Type.Optional(
		Type.String({ description: "Free-text description stored on the action row." }),
	),
	predicate_source: Type.Optional(
		Type.String({
			description:
				`${CHAIN_PREDICATE_TEXT} A condition reading world-wide state, such as world.tick, needs ` +
				"`accepts_global_storm` (MF-VAL-202).",
		}),
	),
	range_m: Type.Optional(
		Type.Number({
			description: CHAIN_RANGE_TEXT,
		}),
	),
	accepts_global_storm: Type.Optional(
		Type.Boolean({
			description:
				"true acknowledges that `predicate_source` reads world-wide state, such as world.tick; without it " +
				"such a predicate is refused (MF-VAL-202). Default false.",
		}),
	),
	cost_time_ms: Type.Optional(
		Type.Integer({
			minimum: 0,
			description: ACTION_ROW_TEXT.cost_time_ms,
		}),
	),
	on_failure: Type.Optional(
		Type.String({
			description:
				"Consequence template id for a failure, default '' (none); this call writes only the success " +
				"consequence, so write it with spellkave_define_consequence. Required with resolution_mode " +
				"'Stochastic' (MF-VAL-348).",
		}),
	),
	outcome_expression_source: Type.Optional(
		Type.String({
			description:
				"DSL outcome expression stored on the outcome beside the action it names, e.g. " +
				"\"invoke_outcome_graph('aoe_blast/trap/plate/graph')\"; omit for none.",
		}),
	),
	resolution_mode: Type.Optional(
		Type.Union(
			[Type.Literal("Deterministic"), Type.Literal("Stochastic"), Type.Literal("Deferred")],
			{
				description: ACTION_ROW_TEXT.resolution_mode,
			},
		),
	),
	resolution_predicate_source: Type.Optional(
		Type.String({
			description: ACTION_ROW_TEXT.resolution_predicate_source,
		}),
	),
	resolution_scope: Type.Optional(
		Type.String({
			description: ACTION_ROW_TEXT.resolution_scope,
		}),
	),
	non_steering: Type.Optional(
		Type.Boolean({
			description: ACTION_ROW_TEXT.non_steering,
		}),
	),
	session_def_id: Type.Optional(
		Type.String({
			description: ACTION_ROW_TEXT.session_def_id,
		}),
	),
	self_eligible: Type.Optional(
		Type.Boolean({
			description: ACTION_ROW_TEXT.self_eligible,
		}),
	),
	self_only: Type.Optional(
		Type.Boolean({
			description: ACTION_ROW_TEXT.self_only,
		}),
	),
	spends_channel: Type.Optional(
		Type.String({
			description:
				"Economy channel id, e.g. 'srd/economy_channel/primary', written to the rows " +
				"`spends_channel_placement` names; omit for none. spellkave_docs doc=action-economy explains " +
				"channels.",
		}),
	),
	reaction_eligibility: Type.Optional(
		Type.String({
			description: ACTION_ROW_TEXT.reaction_eligibility,
		}),
	),
	reaction_window_ms: Type.Optional(
		Type.Integer({
			minimum: 0,
			description: ACTION_ROW_TEXT.reaction_window_ms,
		}),
	),
	reaction_trigger: Type.Optional(
		Type.String({
			description: ACTION_ROW_TEXT.reaction_trigger,
		}),
	),
	tags: Type.Optional(
		Type.Array(Type.String(), { description: CHAIN_TAGS_TEXT }),
	),
	consequence: Type.Optional(DEFINE_ACTION_VERB_CONSEQUENCE_PARAMS),
	outcome_id_suffix: Type.Optional(
		Type.String({
			description: "Last segment of the outcome id '<action>/<suffix>', default 'outcome', e.g. 'hit'.",
		}),
	),
	consequence_id_suffix: Type.Optional(
		Type.String({
			description:
				"Last segment of the success consequence id '<action>/<suffix>', which the action's on_success " +
				"names; default 'success', e.g. 'consequence'.",
		}),
	),
	spends_channel_placement: Type.Optional(
		Type.Union([Type.Literal("affordance"), Type.Literal("action"), Type.Literal("both")], {
			description:
				"Rows that get `spends_channel`: 'both' (default), 'affordance' or 'action'; spellkave_docs " +
				"doc=action-economy keeps the same id on both. Ignored without `spends_channel`.",
		}),
	),
	composes: Type.Optional(
		Type.Array(Type.String(), {
			description:
				"Affordance template ids stored in order as this affordance's composition, e.g. " +
				"['aoe_blast/claw/affordance', 'aoe_blast/bite/affordance'] for a multiattack; omit for none. " +
				"A listed template must not compose others itself (MF-VAL-237).",
		}),
	),
	communication_speech_act_id: Type.Optional(
		Type.String({
			description:
				"Speech act the outcome is marked with, e.g. 'srd/speech_act/persuasion_directive'; omit for none.",
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_define_action_verb",
	label: "Define Action Verb (verb)",
	description:
		"Write an action chain in one call: action '<bundle>/<id>', its outcome '<action>/outcome' naming " +
		"it, affordance '<action>/affordance' at `niche_id`, and success consequence '<action>/success' with " +
		"the frame writes in `consequence`; it grants nothing. Use it for an action on a capability actors " +
		"already hold, or none, with your own frame writes; use spellkave_define_behavior for a new ability " +
		"granted to actors, spellkave_define_affordance for an affordance whose outcome names an existing " +
		"action, spellkave_define_action for a reaction, and spellkave_define_consequence to change only a " +
		`consequence. A non-empty \`required_capability\` or \`affordance_capability_id\` must already exist ` +
		`in ${CHAIN_LOOKUP_TEXT}. Calling again with the same \`bundle\` and \`id\` replaces the earlier rows ` +
		"only while `outcome_id_suffix` and `consequence_id_suffix` stay the same. " +
		chainWriteTail("`action_id`, `outcome_template_id`, `template_id` and `consequence_template_id`"),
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
	// Run against an offline workspace in @spellkave/author-tools' contract-examples test and, in
	// order, by the generated AUTHOR tool reference after the define_capability and define_niche
	// calls that create aoe_blast/trigger/plate and aoe_blast/trap/plate.
	examples: [
		{
			description:
				"At place niche aoe_blast/trap/plate: writes action aoe_blast/trap/plate/inspect with its outcome " +
				"and affordance, and consequence aoe_blast/trap/plate/inspect/success without frame writes.",
			args: {
				bundle: "aoe_blast",
				id: "trap/plate/inspect",
				required_capability: "aoe_blast/trigger/plate",
				niche_id: "aoe_blast/trap/plate",
			},
		},
		{
			description:
				"Writes action aoe_blast/trap/plate/disarm, niche capability:aoe_blast/trigger/plate with provider " +
				"'actor', and one Inscribe frame write in aoe_blast/trap/plate/disarm/success.",
			args: {
				bundle: "aoe_blast",
				id: "trap/plate/disarm",
				required_capability: "aoe_blast/trigger/plate",
				niche_id: "capability:aoe_blast/trigger/plate",
				consequence: {
					frame_writes: [
						{
							Inscribe: {
								kind: "trap_disarmed",
								location_kind: "binding",
								location_ref: "ActorSpatialRef",
								payload_json: "{}",
							},
						},
					],
				},
			},
		},
	],
});

export const WRITE_ROWS_PARAMS = Type.Object({
	bundle: Type.Optional(
		Type.String({
			description:
				"Bundle written on rows that leave out their bundle_id column; unless kind is 'bundles', its header is added when the scratch workspace has none. " +
				WRITE_BUNDLE_DEFAULT_TEXT,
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
	description: "The generic long-tail authoring verb (#1968): write one or more rows of ANY Manifest row kind not covered by the narrower verbs — kernel/substrate content (extent kinds, action-economy scheduling, metadata namespaces, ...; conditions with their modifiers, niches and roll tables have spellkave_define_condition, _niche and _roll_table) has no narrative-authoring shape a spell/place/spawn verb was ever meant to fit. `kind` is validated against the ACTUAL schema surface at call time (never a hand-maintained list) — an unsupported kind fails loudly naming the valid set. Rows are merged into the scratch bundle and re-validated whole (merge → validate → persist-only-if-clean, the SAME safety net every other write verb uses) — never a partial/poisoned write. #1968 workspace idempotency: when `kind` has its OWN single-column natural key (`ROW_KIND_NATURAL_KEY` — the same table `commit.rs`'s ADR-0085 upsert/collision discipline is keyed against, e.g. entity_def_id/action_id/capability_id/roll_table_id/...), a row whose key already exists in the workspace REPLACES it instead of duplicating (closing MF-VAL-272 on a re-run). ADR-0146 (sk-jay0.7.174.30) extended the same upsert discipline to kinds with a WIDER ordered composite identity (`ROW_KIND_STORAGE_KEY` — junction/satellite rows such as `*_tag`, `entity_definition_initial_*`, `roll_table_entry_tag`, `spatial_niche_attachments`, `actor_capabilities`, `object_state`, `entity_containment`, `metadata_attachments`, and more): a row whose FULL key tuple already matches an existing row REPLACES it; a row that omits any of that kind's key fields can only ever append, never accidentally collide with an unrelated row that also omits the same field. The one kind absent from BOTH key tables is `consequence_frame_writes` — a Class-β 'set-level' kind (design.md D3) whose identity is the WHOLE ordered list per `template_id`, not a per-row key — so it stays APPEND-ONLY through THIS verb; author it via spellkave_define_behavior/spellkave_define_action_verb's own consequence-authoring path instead, which replaces the set wholesale. For a WHOLESALE reseed of a satellite set (not just avoiding a duplicate), the parent folding verb remains the better tool even though the composite-key upsert now prevents duplicates here too: DEFINITION-level `*_tag` (e.g. entity_definition_tag, resource_definition_tag, condition_definition_tag) via spellkave_define_entity_type/_resource/_condition/_niche/_capability's own `tags` param; INSTANCE-level entity_tag AND object_state via spellkave_place's own `tags`/`resources` params (sk-9ll.7 — the parent verb here IS the placement verb, not a `define_*` verb). `turn_scheduler` and `combat_grid_blueprints` are DOCUMENTED-INTENTIONAL raw kinds (sk-9ll.4): each is a narrow one-off definition row with its own natural key (upserted here like any other kind), and spellkave_define_session's own FK columns (`turn_scheduler_id`, `combat_grid_blueprint_id`) deliberately never create or ref-check them — that verb's cross-row validation happens at validate/apply, not at authoring time — so this escape hatch is the sole author-facing path for either row kind today; no narrower verb is planned.",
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

// Texts shared by the singleton fields and the matching updates[] arm fields.
const METADATA_TEXT = {
	target: "The target to annotate: one row, such as a place node, place edge or place graph.",
	kind: "Kind of the annotated target, e.g. 'place_node', 'place_edge' or 'place_graph'; the shared validator refuses a kind it does not admit.",
	ref: "Stable id of the target, e.g. node id 'mymod/shrine' or edge key 'mymod/a->mymod/b'.",
	rootKey: "Top-level [metadata] key to replace; other root keys stay as they are.",
	rootValue: "Any JSON value: scalar, array or object; a reserved root key such as 'profile' keeps its manifest rules. Non-finite numbers are refused.",
	namespaceKey: "Namespace to register or update, e.g. 'mymod.hints'. A namespace another bundle owns is refused.",
	namespaceValue: "The whole registration: audience, description and on_demand. It replaces the stored one, so an omitted description or on_demand is dropped.",
	audience:
		"Audience stored on the registration, e.g. 'public', 'owned' or a capability id such as 'frontier.apply_manifest'; spellkave_docs doc=metadata-attachments describes who may read each.",
	namespaceDescription: "Description stored on the namespace registration.",
	onDemand:
		"Stored as on_demand on the registration and left out when omitted; doc metadata-attachments describes how clients receive on-demand namespaces.",
	attachmentKey: "Namespace of the annotation, e.g. 'terrain.hint'. It must be registered already unless audience is given.",
	attachmentValue: "The annotation as a JSON object, stored unchanged. Non-finite numbers are refused.",
	entry: "One metadata entry: any JSON value.",
	source: "Source recorded on the annotation; defaults to 'manifest'.",
	attachmentAudience:
		"Registers the namespace in this call if it is not registered yet, e.g. 'frontier.apply_manifest'. Omit it for a registered namespace; passed, it only checks that this bundle owns it with that audience. In updates[], pass it on one update per namespace: a second is refused.",
	attachmentDescription: "Description stored on the namespace this call registers; needs audience.",
} as const;

const OPEN_METADATA_OBJECT = Type.Record(Type.String(), Type.Unknown({ description: METADATA_TEXT.entry }), {
	description: METADATA_TEXT.attachmentValue,
});

function metadataAttachmentTarget(description?: string) {
	return Type.Object(
		{
			kind: Type.String({ description: METADATA_TEXT.kind }),
			ref: Type.String({ description: METADATA_TEXT.ref }),
		},
		{ additionalProperties: false, ...(description === undefined ? {} : { description }) },
	);
}

/** A single ergonomic metadata update. `key` is a root metadata key or attachment namespace. */
export const SET_METADATA_UPDATE = Type.Union([
	Type.Object(
		{
			target: Type.Literal("manifest"),
			key: Type.String({ description: METADATA_TEXT.rootKey }),
			value: Type.Unknown({ description: METADATA_TEXT.rootValue }),
		},
		{ additionalProperties: false },
	),
	Type.Object(
		{
			target: Type.Literal("namespace"),
			key: Type.String({ description: METADATA_TEXT.namespaceKey }),
			value: Type.Object(
				{
					audience: Type.String({ description: METADATA_TEXT.audience }),
					description: Type.Optional(Type.String({ description: METADATA_TEXT.namespaceDescription })),
					on_demand: Type.Optional(Type.Boolean({ description: METADATA_TEXT.onDemand })),
				},
				{ additionalProperties: false, description: METADATA_TEXT.namespaceValue },
			),
		},
		{ additionalProperties: false },
	),
	Type.Object(
		{
			target: metadataAttachmentTarget(METADATA_TEXT.target),
			key: Type.String({ description: METADATA_TEXT.attachmentKey }),
			value: OPEN_METADATA_OBJECT,
			source: Type.Optional(Type.String({ description: METADATA_TEXT.source })),
			audience: Type.Optional(Type.String({ description: METADATA_TEXT.attachmentAudience })),
			description: Type.Optional(Type.String({ description: METADATA_TEXT.attachmentDescription })),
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
		bundle: Type.Optional(
			Type.String({
				description:
					"Bundle that owns the namespaces and annotations this call writes; 'manifest' updates need none. " +
					WRITE_BUNDLE_DEFAULT_TEXT,
			}),
		),
		target: Type.Optional(
			Type.Union(
				[Type.Literal("manifest"), Type.Literal("namespace"), metadataAttachmentTarget()],
				{
					description:
						"One update: 'manifest' for a top-level [metadata] key, 'namespace' to register a namespace, or {kind, ref} to annotate one target. " +
						"Give target, key and value together, or updates[] instead.",
				},
			),
		),
		key: Type.Optional(
			Type.String({
				description:
					"The root [metadata] key for 'manifest'; otherwise the namespace, e.g. 'terrain.hint'.",
			}),
		),
		value: Type.Optional(
			Type.Unknown({
				description:
					"For 'manifest' any JSON value; for 'namespace' {audience, description?, on_demand?}; for {kind, ref} a JSON object. " +
					"Non-finite numbers are refused.",
			}),
		),
		source: Type.Optional(Type.String({ description: METADATA_TEXT.source })),
		audience: Type.Optional(Type.String({ description: METADATA_TEXT.attachmentAudience })),
		description: Type.Optional(Type.String({ description: METADATA_TEXT.attachmentDescription })),
		updates: Type.Optional(
			Type.Array(SET_METADATA_UPDATE, {
				minItems: 1,
				description:
					"Several updates, each shaped like one target/key/value update; nothing is saved unless every update is valid. " +
					"Do not combine with the top-level target, key or value, and do not repeat a root key, namespace registration or annotation. " +
					"Top-level source, audience and description are ignored here; put them on the update.",
			}),
		),
	},
	{ additionalProperties: false },
);

declareTool({
	name: "spellkave_set_metadata",
	label: "Set Metadata",
	description:
		"Write open metadata into the scratch workspace: a top-level [metadata] key of the manifest, a namespace registration, or an annotation on one target such as a place node, place edge or place graph. " +
		"Pass target, key and value for one update, or updates[] for several; nothing is saved unless every update is valid. " +
		"target 'manifest' replaces one root key; target 'namespace' replaces this bundle's whole registration of a namespace; target {kind, ref} sets the annotation in namespace key, registering that namespace first when audience is given and it is not registered yet. " +
		"An annotation is identified by target, namespace and bundle: calling again replaces its value and source, and an identity that already has more than one row is refused. " +
		"On success the answer reports ok, rows_added, rows_replaced when above zero, diagnostics and the number of updates. " +
		"A place graph's H3 origin is not metadata: spellkave_author_place sets it with place_graph_id and origin_cell_res10.",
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
		description: "Id of the bundle whose header this call writes, e.g. 'aoe_blast'.",
	}),
	depends_on: Type.Array(Type.String(), {
		description:
			"Bundle ids this bundle depends on, e.g. ['core']; [] for none. Required: this call has no default.",
	}),
	display_name: Type.Optional(
		Type.String({ description: "Header display name; defaults to bundle_id in title case." }),
	),
	version: Type.Optional(Type.String({ description: "Header version; defaults to '1.0.0'." })),
	author: Type.Optional(Type.String({ description: "Header author; defaults to 'spellkave-verb-tools'." })),
	description: Type.Optional(Type.String({ description: "Header description." })),
	default_extent_shape_id: Type.Optional(
		Type.String({
			description:
				"Area shape a place node of this bundle takes when it names no extent of its own, e.g. 'core/area/cube'. " +
				"Without it, every place node of the bundle needs its own extent.",
		}),
	),
	default_extent_params_json: Type.Optional(
		Type.String({
			description:
				"Parameters for default_extent_shape_id as a JSON string, e.g. '{\"extent_m\": 9}' for 'core/area/cube'.",
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_define_bundle",
	label: "Define Bundle",
	description:
		"Write a bundle's [[bundles]] header in the scratch workspace, replacing a header with the same bundle_id. " +
		"Other write tools add a default header for their bundle when the scratch workspace has none, with depends_on ['core']; " +
		"use this tool for other values, such as depends_on [] for a bundle that does not build on core. " +
		"It does not change which bundle later writes go to. " +
		"Only fatal validation findings block the save. " +
		"The answer reports ok, rows_added, bundle, rows_replaced when above zero, and diagnostics.",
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
			"Place node id, e.g. 'aoe_blast/arena/center'; validation refuses one it cannot find (MF-VAL-101), so " +
			"write the node first with spellkave_author_place. It looks in the scratch workspace and, with a local " +
			"target, at that target's nodes of the bundles the scratch workspace holds; a node only in a live " +
			"target is refused.",
	}),
}, { additionalProperties: false });

export const DEFINE_TRACE_KIND_PARAMS = Type.Object({
	bundle: Type.Optional(Type.String({ description: WRITE_BUNDLE_TEXT })),
	id: Type.String({ description: localIdText("trace kind", "trace/slime_trail") }),
	location_kinds: Type.Optional(
		Type.String({
			description:
				"Comma-separated scopes the kind may attach to, e.g. 'place_node,entity'; default 'place_node'. " +
				"Validation accepts place_node, place_edge, place_graph, trace, entity and any (MF-VAL-251).",
		}),
	),
	description: Type.Optional(Type.String({ description: "Description stored on the kind, default ''." })),
	schema_json: Type.Optional(
		Type.String({
			description:
				"Payload schema as a JSON string, e.g. '{\"text\":\"string\"}'; default '' for none. Not checked by " +
				"validation.",
		}),
	),
	perceptible_for_ticks: Type.Optional(
		Type.Integer({
			minimum: 0,
			description:
				"Perceptibility window in ticks, stored on the row; omit to store none. spellkave_docs " +
				"doc=patterns/trace-perceptibility-window says omitted makes a standing mark later arrivals find, 0 " +
				"an event and a larger value a fading trace.",
		}),
	),
	places: Type.Optional(
		Type.Array(DEFINE_TRACE_KIND_PLACE_PARAMS, {
			description: "Standing traces of this kind, one place_node_traces row per node; omit to write the kind only.",
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_define_trace_kind",
	label: "Define Trace Kind (verb)",
	description:
		"Write one trace kind '<bundle>/<id>' and, with `places`, standing traces of that kind at existing place " +
		"nodes. spellkave_define_behavior's Inscribe effect names a trace kind without needing this row; write " +
		"one to record where traces of the kind may attach, their payload schema and how long they can be " +
		"perceived. Calling again with the same `bundle` and `id` replaces the row and every place_node_traces " +
		"row of that kind. " +
		chainWriteTail("`kind_id`", RULE_COUNT_NOTE),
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
	source: Type.Optional(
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
	description: "Explain one vocabulary entry: a role, role binding, capability, extent kind, place graph or node, tool (`verb`) or persona. Use it before granting to see what a role grants, which bindings hold it and which affordances and actions need a capability; to read other authored rows use spellkave_query instead. Returns JSON whose fields depend on `kind`; an unknown id returns ok false, with up to five nearest ids for role, binding, capability, extent-kind and place (graph ids only), and `verb` needs an existing tool name. Files hold no roles or capabilities unless an authored bundle defines them; `source: \"live\"` reads the connected world instead. The answer grants no authority; live answers show other callers' identities as 'another identity' unless your connection may see them. More in spellkave_docs doc=roles.",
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

