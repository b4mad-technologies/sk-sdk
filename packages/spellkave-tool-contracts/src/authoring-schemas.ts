import { AUTHORED_KEY_BUNDLE_TEXT, BUNDLE_FILTER_TEXT, WRITE_BUNDLE_DEFAULT_TEXT, WRITE_BUNDLE_TEXT } from "./bundle-text";
import { type Static, Type } from "typebox";
import { EXPLORE_PARAMS } from "./exploration";
import { declareTool } from "./declare-tool";

export const PUBLIC_READERS_TOOL = "spellkave_public_readers";
export const PUBLIC_READERS_PARAMS = Type.Object({
	reader: Type.Optional(Type.String({ pattern: "^[a-zA-Z0-9_-]{1,64}$", description: "Exact public view ID from discovery. Omit to list views." })),
}, { additionalProperties: false });
declareTool({
	name: "spellkave_public_readers",
	group: "access",
	label: "Public views",
	description: "List public views of the configured world or read one public frame by reader ID. No credentials or game actions. An empty list means no public views are offered.",
	executionMode: "parallel",
	roles: ["AUTHOR"],
	cli: {
		positionals: ["reader"],
		examples: [{ command: "sk --live public_readers", description: "List public views" }],
	},
	admission: { anyOf: [{ kind: "public" }], ports: ["publicReaders"] },
	parameters: PUBLIC_READERS_PARAMS,
});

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

/** How `spellkave_docs` answers, shared by the author and player descriptions. */
export const DOCS_MODES_TEXT =
	"No `query`/`doc`: verified pages + directory/quality counts (index); `doc_paths`: members. " +
	"`query`: ≤10 audience hits (hits): id | title | kind | summary; verified first, others labeled. Planned/historical: direct fetch only. " +
	"`doc`: page/outline; `section`: heading, in 8,000-character parts ('Heading (part 2)'); `full`: whole.";
/** Where a page's worked example comes from; the author view only (player pages have none). */
const DOCS_EXAMPLE_TEXT = "Section 'Worked example' opens a page's TOML; `full` gives the whole page with it.";
/** How `spellkave_docs` answers a miss, shared by the author and player descriptions. */
export const DOCS_UNKNOWN_TEXT =
	"An unknown `doc` or an unknown or ambiguous `section` answers ok false with the ids or sections to choose from.";

export const DOCS_PARAMS = Type.Object({
	meta: Type.Optional(Type.Boolean({
		description: "With `doc`: include quality, its evidence, updated date and package provenance in text. Structured page metadata always carries these facts.",
	})),
	query: Type.Optional(
		Type.String({
			description:
				"Search text, e.g. 'reaction window'; docs that contain more of its words rank higher. Ignored when `doc` is set.",
		}),
	),
	doc: Type.Optional(
		Type.String({
			description: "Exact doc id: the first column of an index or hit line.",
		}),
	),
	section: Type.Optional(
		Type.String({
			description:
				"With `doc`: heading text or anchor of one section, e.g. 'Fact shape', 'Parent > Heading' for a repeated name, or 'Worked example'; with all its subheadings. Ignored without `doc`.",
		}),
	),
	outline: Type.Optional(
		Type.Boolean({
			description: "With `doc`: the outline (title, summary, sections) even for a short page; `section` and `full` win over it.",
		}),
	),
	full: Type.Optional(
		Type.Boolean({
			description: "With `doc`: the whole page with its worked example, or the whole `section`, whatever its size.",
		}),
	),
	doc_paths: Type.Optional(
		Type.Array(Type.String(), {
			description:
				"Ids, folders ending '/', id prefixes ending '*', or kinds, e.g. ['patterns/']; narrows `query` or, alone, lists them.",
		}),
	),
	limit: Type.Optional(
		Type.Number({
			description: "With `query`: most hits returned, default 5, at most 10.",
		}),
	),
});

declareTool({
	name: "spellkave_docs",
	group: "core",
	label: "Modding Docs",
	description:
		`Read packaged corpus of the installed version, for authors and players. sk pages: state of main of each repository, for agents working on it. No world needed. ${DOCS_MODES_TEXT} ${DOCS_EXAMPLE_TEXT} ${DOCS_UNKNOWN_TEXT}`,
	executionMode: "parallel",
	promptSnippet: "Query the packaged Spellkave authoring corpus or list its bounded index",
	promptGuidelines: [
		"Read spellkave_docs before authoring: start with doc 'first-life' to build and play a world. For parameters and examples, open 'tool-reference' with a tool name as `section`.",
	],
	cli: {
		positionals: ["doc", "section"],
		examples: [
			{ command: "sk docs first-life", description: "open the start-here guide" },
			{
				command: "sk docs --query \"how do I author a spell?\"",
				description: "search by authoring question",
			},
			{
				command: "sk docs manifest-format",
				description: "open one exact reference",
			},
			{
				command: "sk docs --doc manifest-format --section \"Required header\"",
				description: "open one section of a doc",
			},
			{
				command: "sk docs --query has_item",
				description: "find a troubleshooting repair by symptom",
			},
			{
				command: "sk docs tool-reference",
				description: "AUTHOR verb names by group",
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

// The SDK's own hosts (CLI, session daemon, Pi) pass the shared local findings
// recorder (`createAuthorFindingRecorder` in `@spellkave/host/node`); other
// embedders may pass none. The answer carries the receipt either way (author-findings tests in the host package,
// write-and-grant-text.test.ts in author-tools).
/** Where a finding goes, shared by the two finding tools. */
const FINDING_KEPT_TEXT =
	"It writes nothing to the scratch workspace or world; a host that keeps a findings log records it, and the answer says if it did.";

export const INEXPRESSIBLE_PARAMS = Type.Object({
	reason: Type.String({
		description: "Why nothing expresses the intent, naming the row kinds and DSL forms you checked.",
	}),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_declare_inexpressible",
	group: "feedback",
	label: "Declare Inexpressible",
	description:
		"State that no row kind or DSL form can express the intent you were given, and why; a well-argued finding is a valid result. " +
		FINDING_KEPT_TEXT + " " +
		"Use spellkave_note_doc_gap when a doc and the tools disagree.",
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
		description: "Id of the doc you worked from, as spellkave_docs names it, e.g. 'dsl-grammar'.",
	}),
	expected: Type.String({ description: "What the doc led you to expect." }),
	actual: Type.String({ description: "What happened instead, e.g. the refusal code you got." }),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_note_doc_gap",
	group: "feedback",
	label: "Note Doc Gap",
	description:
		"Report that a doc led you to expect something the validator or a tool did not do, then keep working. " +
		FINDING_KEPT_TEXT + " " +
		"Use spellkave_declare_inexpressible when no row kind can express the intent at all.",
	executionMode: "sequential",
	roles: ["AUTHOR"],
	admission: {
		anyOf: [{ kind: "prefix", prefix: "frontier." }, { kind: "publisher" }],
		ports: [],
	},
	parameters: DOC_GAP_PARAMS,
});

export const EXPORT_MANIFEST_PARAMS = Type.Object({
	bundle: Type.String({ description: "Bundle to export, e.g. 'kavemouth'." }),
	actor: Type.Optional(
		Type.String({
			description:
				"entity_key of one actor, e.g. 'kavemouth/adventure/hero_1'; the file keeps only its instance rows and those of what it contains, owns or equips. An unknown key answers ok false.",
		}),
	),
	out: Type.Optional(
		Type.String({
			description: "File path, absolute or relative to the host's working directory; overwritten if present. Give exactly one of out and out_dir.",
		}),
	),
	out_dir: Type.Optional(
		Type.String({
			description:
				"Directory for '<slug>.toml', slug `actor` else `bundle` with '/' and ':' as '-'.",
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_export",
	group: "release",
	label: "Export Manifest",
	description:
		"Write one bundle of the connected world to a manifest TOML file; the world builds the export, and only a publisher may call it. " +
		"With `actor` only that actor and what hangs off it are kept. " +
		"No connection, or both or neither of `out` and `out_dir`, is a thrown error before the world is asked. " +
		"A written file is ok true with bundle_id, status, row_count, diagnostics and out_path; check status and diagnostics. " +
		"A refusal by the world, e.g. to a non-publisher, is ok false with error and code (an MF-EXPORT code, else empty). " +
		"Compare the file with a reference using spellkave_diff.",
	executionMode: "sequential",
	promptSnippet: "Write a live bundle, or one actor of it, to a TOML file",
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
			"Instance row kind: entities, actors, actor_spatial_locations, actor_capabilities, actor_equipment_slots, entity_containment, entity_tag or object_state.",
	}),
	key: Type.Optional(
		Type.String({
			description:
				"Key fields joined with '::' in key order, e.g. the authored entity_key for entities or '<entity_key>::<state_id>' for object_state. Omit to list.",
		}),
	),
	bundle: Type.Optional(
		Type.String({
			description:
				`${AUTHORED_KEY_BUNDLE_TEXT} A listing keeps the rows of entities authored in this bundle; their tag, capability and state rows may name another bundle.`,
		}),
	),
	pattern: Type.Optional(
		Type.String({ description: "Listing only: text the key fields must contain." }),
	),
	fields: Type.Optional(
		Type.Array(Type.String(), {
			description:
				"Listing only: columns to return; key fields are always kept. Omit for a compact set; a keyed read returns the whole row.",
		}),
	),
	limit: Type.Optional(
		Type.Integer({
			minimum: 0,
			description: "Listing only: row cap, default 50.",
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_get",
	group: "core",
	label: "Get",
	description:
		"Read authored instance rows of the connected world: one whole row by `key`, or a listing. " +
		"It needs a live connection holding frontier.read_hidden or frontier.read_internal, or a publisher; it reads no workspace or files and returns no object without an authored key. " +
		"Success is ok true with tick, labels and row, or rows with match_count and left_out; failure is ok false with code (not_publisher, usage, unknown_key, ambiguous_bundle, not_found_in_scope or reader_unavailable) and message. " +
		"A caller-scoped read also carries `source` (spellkave_docs doc=reading-a-world). " +
		"For definitions use spellkave_query; for one entity with its belongings spellkave_describe.",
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
		description:
			"Authored entity_key or numeric id, e.g. 'kavemouth/adventure/item/loft_chest_1'.",
	}),
	bundle: Type.Optional(Type.String({ description: AUTHORED_KEY_BUNDLE_TEXT })),
	limit: Type.Optional(
		Type.Integer({
			minimum: 0,
			description: "Cap on `belonging`, default 50; match_count counts all.",
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_describe",
	group: "inventory",
	label: "Describe",
	description:
		"Describe one authored entity of the connected world: its row, the instance rows naming it (`slices`), its place and container chain, and what it contains, equips or owns (`belonging`). " +
		"It needs the same connection and read authority as spellkave_get and reads no workspace or files. " +
		"Success is ok true with row, slices, numeric_id, place when known, container_chain, chain_end (reason place, none, cycle or outside_read_scope), belonging, match_count and left_out; failure is ok false with code and message as for spellkave_get. " +
		"A caller-scoped read adds `source`, and incomplete coverage of entities or containment ends the chain with outside_read_scope.",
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
	action: Type.String({ description: "Action id, e.g. 'garden/cast_mark'." }),
	as: Type.String({ description: "Authored entity_key or numeric entity id of the body, e.g. 'garden/hero'." }),
	target: Type.Union(
		[
			Type.String(),
			Type.Object({
				kind: Type.Union(
					[
						Type.Literal("entity"),
						Type.Literal("place_node"),
						Type.Literal("place_edge"),
						Type.Literal("location"),
						Type.Literal("world"),
					],
					{ description: "What `id` names." },
				),
				id: Type.Optional(
					Type.String({
						description:
							"Sent as given: a node id for place_node, the world's decimal id for entity (numeric_id in spellkave_get) and place_edge, a string for location; none for world.",
					}),
				),
			}, { additionalProperties: false }),
		],
		{
			description:
				"'world', a numeric entity id or an authored entity_key; or an object for a place node, edge, location, the world, or an entity by numeric id.",
		},
	),
	args: Type.Optional(
		Type.Record(Type.String(), Type.Unknown({ description: "One argument by name." }), {
			description:
				"Manipulation arguments sent as given, default {}; supply the selected items and fresh expected_participants or participant_context as the real act would (spellkave_docs doc=can-i).",
		}),
	),
	expect: Type.Optional(
		Type.Union([Type.Literal("admitted"), Type.Literal("refused")], {
			description: "Expected answer; a verdict with another answer becomes ok false with expected and actual.",
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_can_i",
	group: "access",
	label: "Can I",
	description:
		"Ask the connected world's admission probe whether body `as` may perform `action` on `target` now; the scratch workspace is not read. " +
		"The caller's bound actor needs frontier.apply_manifest; without it the answer is ok false with cause and, when given, refusal_code. " +
		"A verdict is ok true with answer (admitted, refused or errored), admitted, disclosed, checks, and optional fields such as refusing_check, failure_kind, template_id, draws and note. " +
		"An unknown authored key is ok false with key and cause. " +
		"spellkave_docs doc=can-i says which checks run and that an admitted answer holds for this instant only, not a promise that the act succeeds; to test an expression offline use spellkave_eval.",
	executionMode: "sequential",
	promptSnippet: "Ask the world whether this actor may perform this action, and which check decides",
	cli: {
		positionals: ["action", "as", "target"],
		examples: [
			{
				command: "sk can-i garden/cast_mark --as garden/hero --target garden/mark",
				description: "ask whether the hero may cast mark",
			},
			{
				command: "sk can-i garden/cast_mark --as garden/bystander --target garden/mark --expect refused",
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
		description: "Path of the reference manifest TOML file.",
	}),
	right: Type.String({
		description: "Path of the compared manifest TOML file, such as an export.",
	}),
	ignore_fields: Type.Optional(
		Type.String({
			description: "Comma-separated field names to ignore on every kind as well, e.g. 'name,description'.",
		}),
	),
	kinds: Type.Optional(
		Type.String({
			description: "Comma-separated row kinds to compare, e.g. 'entities,actors'; default every kind.",
		}),
	),
	only: Type.Optional(
		Type.Union([Type.Literal("gaps"), Type.Literal("snapshot"), Type.Literal("changed")], {
			description: "Keep only this list; the others come back empty.",
		}),
	),
	map_key: Type.Optional(
		Type.Array(Type.String(), {
			description:
				"Key rewrites 'from=to', e.g. 'kave/candidate_1=kave/hero_1', applied on both sides to strings equal to from, starting 'from/' or containing ':from'.",
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_diff",
	group: "release",
	label: "Diff Manifests",
	description:
		"Compare two manifest TOML files, matching rows by identity and ignoring order: gaps are rows only in left, snapshot rows only in right, changes the differing fields of shared rows. " +
		"Use it to check a world export against a reference; it needs a host that reads local files. " +
		"Some fields an export fills in, such as entities' place_node_id and object_state's expires_at_tick, are ignored by default; kinds without row identity are listed in unkeyed_kinds. " +
		"The answer has ok, counts only_left, only_right and changed, per-kind counts in kinds, and the three lists; differences are not a failure. " +
		"An unreadable file throws.",
	executionMode: "parallel",
	promptSnippet: "Diff two manifest TOML files by row identity",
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
	preview: Type.Optional(Type.String({ description: "Assigned owner commit requires the preview digest from dry_run on this world and these files." })),
	allow_unknown: Type.Optional(Type.Array(Type.String(), { description: "Exact kind:key rows to upsert despite unknown comparison. Review each dry_run not_checked entry first." })),
	overwrite_state: Type.Optional(Type.Boolean({ description: "Include existing instance and runtime rows in owner edits. Omit to keep played state, even with force." })),
	dir: Type.Optional(APPLYSET_DIR),
	source: Type.Optional(PORTABLE_SOURCE_PARAMS),
	dep: APPLYSET_DEPS,
	prune: Type.Optional(
		Type.Boolean({
			description:
				"Also retract rows this applyset applied before that the files no longer name; without it they stay on the world and are listed in prune_candidates. " +
				"Pruning an entity on which the world holds rows the files did not put there, or whose rows cannot be read, is refused unless force=true. " +
				"With dry_run, world_added_rows lists those rows per entity, and the answer is ok false with a 'cannot look' error when they cannot be read, force or not.",
		}),
	),
	dry_run: Type.Optional(
		Type.Boolean({
			description:
				"Report and send nothing. ok true does not mean an apply would pass; review conflicts, not_checked, seal_drift_not_checked, refused_by_extent and prune_candidates.",
		}),
	),
	force: Type.Optional(
		Type.Boolean({
			description:
				"Write the files' rows over the rows listed in conflicts, re-seal the graphs listed in seal_drift_not_checked, and with prune retract an entity with world-added or unreadable rows. " +
				"Drift alone needs no force. After a send that used it, force_used names what it overrode: world_changed, world_added_rows, and root_takeover when the applyset was recorded under another root path.",
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_applyset_apply",
	group: "release",
	label: "Apply Applyset",
	description:
		"Compare an applyset root and includes with the world, send changes and wait for a verdict. Requires world admin access to the baseline. " +
		"Run dry_run=true first. Assigned owners review create, update (before and after), unchanged, preserved state and unknown rows. Repeat with preview. " +
		"Publisher classes include adopt, configure, move and prune. Omitted rows stay unless pruning. Diagnostics block apply. Conflicts and unchecked seals require force. " +
		"After ok false with sent true, read the world before retrying.",
	executionMode: "sequential",
	promptSnippet: "Send only the difference between an applyset root and the world; dry_run previews it",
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
			{ kind: "world-owner" },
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
				"Manifest TOML to send instead of the scratch workspace.",
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_apply_manifest_delta",
	group: "core",
	label: "Apply Manifest Delta",
	description:
		"Send scratch or toml directly to the connected world or local root, without preview. Requires a target and nonempty input. Scratch remains. " +
		"Assigned owners and publishers can replace existing rows including live state. Prefer spellkave_applyset_apply for a checked owner edit. " +
		"Other callers need proven new rows (unchecked_scoped_write). Entity pruning is unsupported. Role bindings have separate admission. " +
		"On ok false inspect detail and read the world before retrying.",
	executionMode: "sequential",
	promptSnippet: "Send the scratch workspace, or given manifest text, to the live world or local target",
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
 * Where a read looks, shared by the flat mode of spellkave_query and by
 * spellkave_map_graph: the scratch workspace alone, or the workspace plus one
 * more source. The `explore` reads of spellkave_query read exactly one source
 * instead, and spellkave_explain reads files or the world; each has its own text.
 */
export const READ_SOURCE = Type.Optional(
	Type.Union([Type.Literal("workspace"), Type.Literal("local"), Type.Literal("live")], {
		description:
			"Besides the scratch workspace: 'workspace' nothing, 'local' the local folder target, 'live' the connected world, each refused when unavailable. " +
			"Omit to add the configured target or, without one, a connected world if the host has one. A scratch row replaces one with the same key; map_graph keeps keyless actor locations from both.",
	}),
);

export const QUERY_PARAMS = Type.Object({
	explore: Type.Optional(EXPLORE_PARAMS),
	kind: Type.Optional(
		Type.String({
			description:
				"Manifest row kind as spellkave_write_rows names it, e.g. 'resource_definitions'; `*_tag` kinds have a two-field key. Omit for a summary; an unknown kind is refused.",
		}),
	),
	id: Type.Optional(
		Type.String({
			description:
				"Key of one row of `kind`; the answer has `found`, and when found `source` and the whole `row`. Join a `*_tag` key with '::', e.g. 'srd/wis::ability_score'. Needs `kind`; not with `pattern`.",
		}),
	),
	pattern: Type.Optional(
		Type.String({
			description: "List only ids of `kind` containing this text. Needs `kind`; not with `id`.",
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
					"List only: scalar columns copied onto each item besides id and bundle_id; 'preferred' picks a few per kind, e.g. name and place_node_id for entities.",
			},
		),
	),
	refs: Type.Optional(
		Type.Union([Type.Literal("none"), Type.Literal("outbound"), Type.Literal("both")], {
			description:
				"With `id`: 'both' (default) adds outbound_refs and inbound_refs, 'outbound' only outbound, 'none' neither; follow one by calling again with its kind and id. Inbound ones come only from the row's own source; `*_tag` rows get outbound only.",
		}),
	),
	source: READ_SOURCE,
	schema: Type.Optional(
		Type.Boolean({
			description:
				"Return row kind `kind`'s key, required fields, field types and `references` (field → kind, from field names; may miss some) instead of rows; `kind` may name several, comma-separated. " +
				"Without `kind`, all row kinds and whether flat mode lists them. Reads no source; id, pattern, bundle and source are ignored; an unknown kind answers ok false with the nearest kinds.",
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_query",
	group: "core",
	label: "Query Manifest / Definitions",
	description:
		"Read authored rows in one of two modes; mixing the flat fields with `explore` is refused. " +
		"Flat mode works on every host and reads the scratch workspace plus `source`: no `kind` gives a summary of bundle ids and row counts per kind, `kind` a sorted id list, `kind` with `id` one whole row and its references, `schema` a row kind's fields; summary and list name their sources, and failures are thrown errors. " +
		"`explore` pages through one source, finding places, definitions and instances by text, tag or containment and following links, but shows declared fields, not whole rows; it needs a reader the host provides. " +
		"Use flat mode to see what a world holds, to check an id before writing, or to read a whole row or schema; for live instance rows use spellkave_get, for an entity's place and belongings spellkave_describe.",
	examples: [
		{
			description:
				"List the place node ids that contain 'arena', such as aoe_blast/arena/center.",
				args: { kind: "place_nodes", pattern: "arena" },
		},
	],
	executionMode: "parallel",
	promptSnippet: "Read authored rows: summary, list, one row by id, schema, or explore",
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
				"place_graph_id of one graph to draw, any substrate, e.g. 'aoe_blast/arena'. Omit to compose every outdoor graph.",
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
					"Layout: 'elevation_band' one floor (see `z`), 'all_floors_offset' floors side by side, 'topology_only' by adjacency ignoring positions, 'metric' all floors in one plane, 'h3_world' outdoor nodes on their H3 cells. " +
					"Omit to choose: h3_world without `graph` when two or more and at least half the nodes have cells, elevation_band for indoor or tactical graphs with several floors, else metric. Nodes without a position are drawn only with 'topology_only' or 'h3_world'; pass 'topology_only' for such a graph.",
			},
		),
	),
	z: Type.Optional(
		Type.Number({
			description: "Elevation of the floor drawn with slice 'elevation_band', default 0.",
		}),
	),
	z_tolerance: Type.Optional(
		Type.Number({
			description: "Half-width of that floor band in elevation units, default 0.5.",
		}),
	),
	lod: Type.Optional(
		Type.Union([Type.Literal("structure"), Type.Literal("furnished")], {
			description: "'furnished' (default) adds a badge with the actor count per place; 'structure' draws places and routes only.",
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
					"The one artifact rendered: 'svg' (default) puts the SVG in details.svg and adds a PNG image; 'utf8', 'ascii' and 'braille' put that text map in the like-named details field; " +
					"'inventory' only the text inventory; 'jpg' writes a JPEG file and returns its path in details.jpg_path. Without a layout the artifact is null.",
			},
		),
	),
	output_dir: Type.Optional(
		Type.String({
			minLength: 1,
			description:
				"With output_type 'jpg' only: directory for the file, absolute or relative to the host's working directory; omit for a new temporary directory. An unchanged picture is not rewritten.",
		}),
	),
	output_name: Type.Optional(
		Type.String({
			minLength: 1,
			description:
				"With output_type 'jpg' only: file name without extension; default the graph id in lower case with '-' for other characters, or 'map' without `graph`.",
		}),
	),
	source: READ_SOURCE,
}, { additionalProperties: false });

declareTool({
	name: "spellkave_map_graph",
	group: "map",
	label: "Map Graph",
	description:
		"Draw the place graph as a picture or a text map. It reads place_graphs, place_nodes, place_edges and actor_spatial_locations from the scratch workspace plus the source `source` names, like spellkave_query's flat mode. " +
		"The answer's details give source, graph, has_layout, places, routes, actors, unreachable and inventory, plus the artifact `output_type` asks for. " +
		"The inventory lists each place with its position, actor count and neighbours. " +
		"To name who stands where, list entities and group them by place_node_id: spellkave_get kind 'entities' in the connected world, spellkave_query kind 'entities' with fields 'preferred' for workspace or local rows (spellkave_docs doc=place-graph-occupancy). " +
		"Map-layer backdrops come from the scratch workspace only, whatever `source` says, and are drawn only when `graph` is set.",
	executionMode: "parallel",
	promptSnippet: "Draw the place-graph from existing query sources",
	roles: ["AUTHOR"],
	admission: {
		anyOf: [{ kind: "prefix", prefix: "frontier." }, { kind: "publisher" }],
		ports: ["node"],
	},
	parameters: MAP_GRAPH_PARAMS,
});

// Texts shared by the place and actor tools (spellkave_author_place,
// _bind_edge_affordance, _set_movement_default, _attach_map_layer, _bind_actor,
// _tag_entity, _equip_item, _stow_item). Each claim is checked offline in
// packages/spellkave-author-tools/src/__tests__/place-actor-text.test.ts or the
// host's authoring-verbs tests. A live target has no accessor for entities,
// entity_containment or actor_equipment_slots, so those lookups reach the scratch
// workspace and a local target only. All of them save through the same commit step:
// without a target any diagnostic blocks the save, with one only fatal ones.
const CHAIN_LOOKUP_TEXT = "the scratch workspace, the live world or the active target";
/** Last sentence of a place or actor tool's description: where rows go and what blocks them. */
const PLACE_SAVE_TEXT =
	"Rows go to the scratch workspace only, and spellkave_apply_manifest_delta applies them; validation covers " +
	"the whole scratch, and without a target any diagnostic blocks the save, with one only a fatal one.";
/** `bundle` of a tool whose row has no bundle column: the bundle only gets a header. */
const headerBundleText = (row: string): string =>
	`Bundle whose header the call adds when the scratch workspace has none; the ${row} row has no bundle. ` +
	WRITE_BUNDLE_DEFAULT_TEXT;
const MOVEMENT_DOC_TEXT = "spellkave_docs doc=running-an-authored-act section='Movement defaults'";
const MOVEMENT_TEMPLATE_TEXT =
	"Affordance template id, e.g. 'srd/affordance/step'; it must already exist, the call never creates it.";
const MOVEMENT_MODE_TEXT = "Traversal mode of the row, an id you choose, e.g. 'fly'; default '' (the default mode).";
const movementBindingsText = (example: string): string =>
	`Binding JSON stored on the row, e.g. '${example}'; default ''.`;
const placedActorText = (example: string): string =>
	`Key of an actor placed in ${CHAIN_LOOKUP_TEXT}, e.g. '${example}' from spellkave_place with as 'actor'.`;

export const PLACE_NODE_PARAMS = Type.Object({
	id: Type.String({
		description:
			"Node id '<place_graph_id>/<local_id>', e.g. 'aoe_blast/arena/center'; all nodes of a call share the graph part.",
	}),
	name: Type.Optional(
		Type.String({ description: "Node name; default the local id in title case." }),
	),
	x: Type.Optional(
		Type.Integer({
			description:
				"Position in whole graph units, with `y`. If any node lacks x or y, every node is laid out " +
				"automatically: a circle for three or more, a line for one or two.",
		}),
	),
	y: Type.Optional(
		Type.Integer({
			description: "Position in whole graph units; see `x`.",
		}),
	),
	elevation: Type.Optional(
		Type.Number({
			description: "Elevation of the node, e.g. -3 for a cellar; default 0.",
		}),
	),
	description: Type.Optional(
		Type.String({
			description: "Text shown on arrival at this node, e.g. 'A smoky common room.'; omitted, the node has none, and an " +
					"arrival from another graph shows the graph's text.",
		}),
	),
	extent_shape_id: Type.Optional(
		Type.String({
			description:
				"Area shape of this node, e.g. 'garden/area/sphere', with `extent_params_json`; omit both for none.",
		}),
	),
	extent_params_json: Type.Optional(
		Type.String({
			description:
				"Parameters of `extent_shape_id` as JSON, e.g. '{\"radius_m\": 2.5}' for garden/area/sphere.",
		}),
	),
}, { additionalProperties: false });

export const AUTHOR_PLACE_PARAMS = Type.Object({
	bundle: Type.Optional(Type.String({ description: WRITE_BUNDLE_TEXT })),
	substrate: Type.Optional(
		Type.String({
			description:
				`Substrate id of the graph and every node, e.g. 'indoor' for a building; default '${PLACE_SUBSTRATE_DEFAULT}'.`,
		}),
	),
	parent_graph_id: Type.Optional(
		Type.String({
			description: "Id of the place graph this one is nested in, e.g. 'kavemouth/hamlet'; omit for a root graph.",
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
			description: "Clockwise rotation of the graph in degrees against its parent or the world; default 0.",
		}),
	),
	metres_per_unit: Type.Optional(
		Type.Number({
			exclusiveMinimum: 0,
			description: "Metres per graph unit, e.g. 5; default 1.",
		}),
	),
	display_name: Type.Optional(
		Type.String({ description: "Graph name; default the graph id's last segment in title case." }),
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
				"[from_node_id, to_node_id] pairs with both ends in `nodes` or, for an extended graph, among its nodes in the local target or scratch, each a one-way edge: list the reverse pair " +
					"too for a two-way passage. Required with nodes, [] for none.",
		}),
	),
	description: Type.Optional(
		Type.String({
			description: "Text of the graph, e.g. 'A walled hamlet.'; omitted, the graph has none.",
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_author_place",
	group: "core",
	label: "Author Place",
	description:
		"Write one place graph: with `nodes` and `edges`, the graph row, one place_nodes row per node and one directed " +
		"place_edges row '<from>-><to>' per pair, plus a header for the bundle when the scratch workspace lacks one; with " +
		"`place_graph_id` and `origin_cell_res10` alone, only that graph's origin. Link existing nodes, also across " +
		"graphs, with spellkave_link_places, and put entities on a node with spellkave_place. A repeat call rewrites " +
		"the graph row and each node and edge it names, resetting what it omits (descriptions, origin, an edge's " +
		"inherit_movement_default), and keeps nodes and edges it does not name. A graph that a local target has and the scratch workspace lacks is " +
		"extended instead: with no graph field in the call its row stays untouched, the nodes take its substrate, and the answer has `extends_target_graph`. On success the answer names `bundle`, " +
		"`place_graph_id`, `layout` (each node's position) and `edges` (display strings, not edge keys), or with " +
		"`place_graph_id` the three origin cells. " +
		PLACE_SAVE_TEXT,
	executionMode: "sequential",
	promptSnippet: "Author one place graph with nodes and edges, or set its origin",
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
	promptSnippet: "Place actors or entities at an existing node in the scratch workspace",
	group: "core",
	label: "Place",
	description:
		"Place instances at one existing place node: per instance an entities row, plus object_state and entity_tag " +
		"rows from `resources` and `tags`, and with `as: \"actor\"` also actors and actor_spatial_locations rows. " +
		"Use `as: \"actor\"` for bodies that act or are steered and `as: \"entity\"` for items and fixed props; make " +
		"one call per node, and bind an actor's identity separately with spellkave_bind_actor. A given `entity_def` " +
		"and `at` must already exist, or the call fails naming the field. On success returns `entity_keys` in " +
		"placement order for later calls such as spellkave_bind_actor, spellkave_tag_entity, spellkave_stow_item, " +
		"spellkave_equip_item or spellkave_define_behavior `grant_to`. Re-placing a key replaces its rows and clears " +
		"the `resources` and `tags` the call omits; without `key_prefix` or `entity_key`, new keys skip keys in the " +
		"scratch and of actors the target shows; name keys if it may hold others. Rows are saved to the " +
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
			"Exact id of the place node where the edge starts, e.g. 'tb/out/pad'. It must already be in the scratch workspace or a local target.",
	}),
	to: Type.String({
		description:
			"Exact id of the place node where the edge ends; it must already be in the scratch workspace or a local target and differ from from.",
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
	group: "core",
	label: "Link Places",
	description:
		"Create edges between two place nodes that are already in the scratch workspace or a local target, in one graph or across two: an edge keyed '<from>-><to>' and, unless bidirectional is false, its reverse. " +
		"An edge between two graphs gets an empty place_graph_id, and the edges are marked as substrate crossings when the graphs differ or both nodes name different substrates, unless substrate_crossing says otherwise. " +
		"The edges carry no affordance of their own and are marked inherit_movement_default (spellkave_set_movement_default sets that default). " +
		"Calling again rewrites each edge row it names: inherit_movement_default is reset to true and an omitted description is dropped, while affordance and metadata rows stay; a one-way call leaves the reverse edge as it is. " +
		"On success the answer lists edge_keys, cross_graph and substrate_crossing. " +
		"To give an edge its own affordance, link first and then use spellkave_bind_edge_affordance (pass bidirectional false after a one-way link); after a re-link, bind again to restore an inherit_movement_default the bind set. " +
		"To mark it as a door, use spellkave_set_metadata with key 'place.door' and target {kind: 'place_edge', ref: <edge key>}, one annotation per direction (spellkave_docs doc=patterns/operable-door); the annotation alone creates neither an affordance nor a lock.",
	executionMode: "sequential",
	promptSnippet: "Link two existing place nodes with walkable edges (cross-graph OK)",
	promptGuidelines: [
		"spellkave_link_places: author both nodes first with spellkave_author_place; it finds nodes in the scratch workspace and a local target, not in a live world.",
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
		description: "Node id where the edge starts, e.g. 'tb/out/pad'; the edge '<from>-><to>' must already exist.",
	}),
	to: Type.String({
		description: "Node id where the edge ends; with `bidirectional` the edge '<to>-><from>' must exist too.",
	}),
	affordance_template_id: Type.String({ description: MOVEMENT_TEMPLATE_TEXT }),
	bindings_json: Type.Optional(
		Type.String({ description: movementBindingsText('{"movement_reach_resource":"srd/speed-walk"}') }),
	),
	mode_id: Type.Optional(
		Type.String({
			description: `${MOVEMENT_MODE_TEXT} One template under two mode_ids on one edge gets a warning.`,
		}),
	),
	bidirectional: Type.Optional(
		Type.Boolean({
			description: "Default true: bind both '<from>-><to>' and '<to>-><from>'; false binds only the first.",
		}),
	),
	inherit_movement_default: Type.Optional(
		Type.Boolean({
			description:
				"Also set the edges' inherit_movement_default: false keeps the bundle and graph movement default " +
				"off them, true lets it apply. Only for edges in the scratch workspace; a later spellkave_link_places " +
				"or spellkave_author_place call that writes the edge resets it to true.",
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_bind_edge_affordance",
	group: "map",
	label: "Bind Edge Affordance",
	description:
		"Give existing place edges an affordance template of their own, one place_edge_affordance row per direction " +
		"(both by default); for every edge of a bundle or graph use spellkave_set_movement_default, and create edges " +
		`with spellkave_link_places or spellkave_author_place. The edges and the template must exist in ${CHAIN_LOOKUP_TEXT}; ` +
		"the call adds no bundle header. A repeat call with the same edge, template and mode_id replaces bindings_json, " +
		"another template or mode_id adds a row. A row on another template than the movement default must pass " +
		`as well as the default, e.g. a locked door, and does not replace walking (${MOVEMENT_DOC_TEXT}). ` +
		"On success the answer names `edge_keys`, `affordance_template_id`, `bindings_json`, `mode_id`, " +
		"`bidirectional` and `inherit_movement_default` (null when not given). " +
		PLACE_SAVE_TEXT,
	executionMode: "sequential",
	promptSnippet: "Give existing place edges an affordance template of their own",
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
				"Place graph the default applies to, e.g. 'tb/hamlet'; default '' for the bundle's edges.",
		}),
	),
	mode_id: Type.Optional(Type.String({ description: MOVEMENT_MODE_TEXT })),
	affordance_template_id: Type.String({ description: MOVEMENT_TEMPLATE_TEXT }),
	bindings_json: Type.Optional(
		Type.String({
			description: movementBindingsText(
				'{"movement_reach_resource":"srd/speed-walk","long_running_move_session":"srd/long_running_move"}',
			),
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_set_movement_default",
	group: "map",
	label: "Set Movement Default",
	description:
		"Write one movement_defaults row: the affordance template that the bundle's edges, or with `place_graph_id` " +
		"one graph's edges, use unless an edge's inherit_movement_default is false, so ordinary walking needs no " +
		"per-edge rows (spellkave_docs doc=patterns/bundle-movement-default); for single edges use " +
		`spellkave_bind_edge_affordance. The template and a given graph must exist in ${CHAIN_LOOKUP_TEXT}. A repeat ` +
		"call with the same bundle, place_graph_id, mode_id and template replaces bindings_json, another template or " +
		`mode_id adds a row; how they combine: ${MOVEMENT_DOC_TEXT}. On success the answer names \`bundle\`, ` +
		"`place_graph_id`, `mode_id`, `affordance_template_id` and `bindings_json`. " +
		PLACE_SAVE_TEXT,
	executionMode: "sequential",
	promptSnippet: "Set the default movement affordance of a bundle's or graph's edges",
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

const provenanceText = (what: string): string => `${what}, stored in the provenance attachment; default ''.`;
const MAP_LAYER_REQUIRED_TEXT = "No default; a blank value is refused.";

export const ATTACH_MAP_LAYER_PARAMS = Type.Object({
	bundle: Type.Optional(Type.String({ description: WRITE_BUNDLE_TEXT })),
	place_graph_id: Type.String({
		description: "Place graph in the scratch workspace that the image belongs to, e.g. 'kavemouth/hamlet'.",
	}),
	asset_path: Type.String({
		description: 'Path of the image in the asset module, e.g. "maps/hamlet.jpg".',
	}),
	asset_module: Type.String({
		minLength: 1,
		description:
			`Folder that holds the image, e.g. "kavemouth-maps", first looked for under SPELLKAVE_MAP_ASSETS_ROOT ` +
			`(search order: spellkave_docs doc=place-graph-occupancy). ${MAP_LAYER_REQUIRED_TEXT}`,
	}),
	display_name: Type.Optional(
		Type.String({ description: "Layer name; default the graph id's last segment in title case." }),
	),
	map_layer_id: Type.Optional(
		Type.String({ description: "Layer id; default '<place_graph_id>/backdrop'." }),
	),
	posture: Type.String({
		minLength: 1,
		description: `Licence of the image, e.g. "cc-by-4.0" or "proprietary". ${MAP_LAYER_REQUIRED_TEXT}`,
	}),
	source_kind: Type.String({
		minLength: 1,
		description: `Where the image comes from, e.g. "first-party" or a named map source. ${MAP_LAYER_REQUIRED_TEXT}`,
	}),
	grid_size_px: Type.Optional(
		Type.Number({ description: "Pixels per grid square in the image, e.g. 140; default 0." }),
	),
	grid_distance_m: Type.Optional(
		Type.Number({ description: "Metres per grid square; default 1.524 (5 feet)." }),
	),
	image_width_px: Type.Optional(
		Type.Number({
			description:
				"Image width in pixels. When this or image_height_px is not above 0, both are read from a PNG found " +
				"at the asset path; without one a given value stays and a missing one is 0.",
		}),
	),
	image_height_px: Type.Optional(Type.Number({ description: "Image height in pixels; see image_width_px." })),
	local_width_cells: Type.Optional(
		Type.Number({
			description: "Image width in grid squares; default image_width_px / grid_size_px when both are above 0, else 0.",
		}),
	),
	local_height_cells: Type.Optional(
		Type.Number({ description: "Image height in grid squares; default derived like local_width_cells." }),
	),
	image_origin_x: Type.Optional(
		Type.Number({ description: "Offset of the image's corner along x, in grid squares; default 0." }),
	),
	image_origin_y: Type.Optional(
		Type.Number({ description: "Offset of the image's corner along y, in grid squares; default 0." }),
	),
	rotation_deg: Type.Optional(Type.Number({ description: "Rotation of the image in degrees; default 0." })),
	state: Type.Optional(
		Type.String({
			description: "Alignment state: 'aligned', 'provisional', 'unmatched' or 'template' (default).",
		}),
	),
	provenance: Type.Optional(
		Type.Boolean({
			description:
				"Default true: also write a provenance.source attachment on the graph from map_id, asset_path, " +
				"asset_module, posture, license_url and source_url, and the namespace row when missing.",
		}),
	),
	map_id: Type.Optional(Type.String({ description: provenanceText("Catalog map id") })),
	license_url: Type.Optional(Type.String({ description: provenanceText("URL of the licence text") })),
	source_url: Type.Optional(Type.String({ description: provenanceText("URL of the source page") })),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_attach_map_layer",
	group: "map",
	label: "Attach Map Layer",
	description:
		"Write a map_layers row that points a place graph in the scratch workspace at a backdrop image, and by default " +
		"a provenance.source attachment on the graph; the layer covers the whole graph, not one node, and the image " +
		"is not copied and need not exist yet. An image output of spellkave_map_graph with `graph` draws the layer " +
		"when it finds the file, reading layers from the scratch workspace whatever its `source`. A repeat call " +
		"with the same map_layer_id replaces the layer but adds a second provenance attachment, so pass provenance " +
		"false then. On success the answer names `bundle`, `map_layer_id`, `place_graph_id`, `asset_module`, " +
		"`asset_path`, `image_width_px` and `image_height_px`. " +
		PLACE_SAVE_TEXT,
	executionMode: "sequential",
	promptSnippet: "Point a place graph at a backdrop map image",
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
			"Capability id, e.g. 'aoe_blast/walk'. The call does not look it up; validation refuses an unknown one " +
			"(MF-VAL-365), and the call refuses a frontier.* id (use spellkave_grant_role).",
	}),
	source: Type.Optional(
		Type.String({
			description:
					"Grant source, default 'manifest'. A repeat with the same capability_id and source replaces the row; " +
					"another source for that id warns WA-CAP-001.",
		}),
	),
	visibility: Type.Optional(
		Type.String({ description: "Read-visibility override stored on the grant; omit for none." }),
	),
	extent_ref: Type.Optional(
		Type.String({ description: "Extent the grant is limited to, stored as given; omit for none." }),
	),
	extent_kind_ref: Type.Optional(
		Type.String({ description: "Kind of `extent_ref`, stored as given." }),
	),
}, { additionalProperties: false });

export const BIND_ACTOR_PARAMS = Type.Object({
	bundle: Type.Optional(Type.String({ description: WRITE_BUNDLE_TEXT })),
	entity_key: Type.String({ description: placedActorText("aoe_blast/caster_1") }),
	identity: Type.Optional(
		Type.String({
			description: "Login identity: 64 hex digits ('0x' and case optional), written as lower-case hex; or '$sender' (default), the applying login.",
		}),
	),
	role: Type.Optional(
		Type.Union([Type.Literal("primary"), Type.Literal("co-pilot")], {
			description:
				"'primary' (default) gives direct control; 'co-pilot' gives steering consent without direct control, " +
				"sight or character selection.",
		}),
	),
	provenance: Type.Optional(
		Type.Union([Type.Literal("service"), Type.Literal("person")], {
			description:
				"'person' for a human login, 'service' (default) for a program; omitted on a repeat call, the row's " +
				"own is kept. A co-pilot needs a 'service' primary and no 'person' row (MF-VAL-377).",
		}),
	),
	capabilities: Type.Optional(
		Type.Array(BIND_ACTOR_CAPABILITY_PARAMS, {
			description: "Grants, one actor_capabilities row each; default none.",
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_bind_actor",
	promptSnippet: "Bind a placed actor to a login and grant capabilities in the scratch workspace",
	group: "core",
	label: "Bind Actor (verb)",
	description:
		"Bind a placed actor to a login identity with one actor_identities row and grant it capabilities with one " +
		"actor_capabilities row each; the identity row is always written (see `identity`). A 'primary' call " +
		"replaces the actor's primary row; a 'co-pilot' call adds one beside it, refuses a login holding a direct " +
		"row, and warns without a primary. A repeat call for one login replaces its row. " +
		"These checks read scratch rows only; '$sender' matches a hex login only on " +
		"a live connection naming it. Grants it does not repeat stay. To grant without binding use " +
		"spellkave_write_rows kind 'actor_capabilities', for frontier.* capabilities spellkave_grant_role; to " +
		"offer players a seat, use the server claim tag srd.player_character (spellkave_docs " +
		"doc=actor-identity-bindings). The answer names `bundle`, `entity_key` and any `warning`. " +
		PLACE_SAVE_TEXT,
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
			"Key of a placed entity, e.g. 'kavemouth/hero_1', with an entities row in the scratch workspace or the " +
			"active local target; an entity only in a live world is not found.",
	}),
	tags: Type.Array(Type.String(), {
		minItems: 1,
		description:
			"Tags to write, e.g. ['kavemouth.party_member']. A tag without a '.' (MF-VAL-297) or outside the " +
			"namespaces of the rows' bundle (MF-VAL-298) gets a warning.",
	}),
	mode: Type.Optional(
		Type.Union([Type.Literal("add"), Type.Literal("replace")], {
			description:
				"'add' (default) writes only the tags the entity lacks and keeps the rest. 'replace' first removes " +
				"every tag row of the entity in the scratch workspace, other bundles' included, but not tags already " +
				"applied to a target; use it only when this call owns all of the entity's tags.",
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_tag_entity",
	group: "inventory",
	label: "Tag Entity (verb)",
	description:
		"Add instance tags, one entity_tag row each, to an entity that an earlier call placed, also one of another " +
		"bundle; to tag while placing use spellkave_place `tags`. The rows carry this call's `bundle` even on " +
		"another bundle's entity, and `mode` decides whether existing tags stay. A tag is a label until a predicate " +
		"or grant reads it. On success the answer names " +
		"`bundle`, `entity_key` and `mode`, and `tag_capability_grants` lists each capability a tag grants through a " +
		"tag_capability_grant row, when there is one. " +
		PLACE_SAVE_TEXT,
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
	bundle: Type.Optional(Type.String({ description: headerBundleText("actor_equipment_slots") })),
	actor_entity_key: Type.String({ description: placedActorText("aoe_blast/caster_1") }),
	item_entity_key: Type.String({
		description:
			"Key of an item the actor holds, e.g. 'aoe_blast/lever': an entities row and a containment row in the " +
			"actor, both in the scratch workspace or the active local target (spellkave_stow_item).",
	}),
	slot_id: Type.String({
		description:
			"Equipment slot id, e.g. 'aoe_blast/slot/main_hand'; validation refuses a slot without an " +
			"equipment_slot_definitions row (MF-VAL-319), which spellkave_write_rows writes.",
	}),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_equip_item",
	group: "inventory",
	label: "Equip Item (verb)",
	description:
		"Put an item that an actor holds into one of its equipment slots: one actor_equipment_slots row. Stow the " +
		"item on the actor first with spellkave_stow_item. The call refuses a slot that holds another item in the " +
		"scratch workspace or the active local target, not seeing a live world's slots; equipping the same item " +
		"into the same slot again replaces the row. " +
		"On success the answer names `bundle`, `actor_entity_key`, `item_entity_key` and `slot_id`. " +
		PLACE_SAVE_TEXT,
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
	bundle: Type.Optional(Type.String({ description: headerBundleText("entity_containment") })),
	actor_entity_key: Type.Optional(
		Type.String({
			description:
				"Key of an actor, e.g. 'aoe_blast/caster_1', placed in the scratch workspace or the active local target, " +
				"or a player or npc of a live target. It is the container when container_entity_key is omitted.",
		}),
	),
	item_entity_key: Type.String({
		description:
			"Key of the entity to stow, e.g. 'aoe_blast/lever', with an entities row in the scratch workspace or the " +
			"active local target; not the container itself.",
	}),
	container_entity_key: Type.Optional(
		Type.String({
			description:
				"Key of the container, e.g. a chest or a kit the actor holds, in the scratch workspace or the active " +
				"local target, or a live player or npc; default actor_entity_key. For a live target, its key's " +
				"first segment must be its bundle id.",
		}),
	),
	slot_id: Type.Optional(
		Type.String({ description: "Machine-port slot stored on the row; default '' (loose carriage)." }),
	),
	direction: Type.Optional(
		Type.String({ description: "Machine-port direction stored on the row, 'in' or 'out'; default ''." }),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_stow_item",
	group: "inventory",
	label: "Stow Item (verb)",
	description:
		"Put an entity inside a container, one entity_containment row: into the actor when only `actor_entity_key` " +
		"is given, or into `container_entity_key`, such as a chest or a kit, with or without an actor. Stowing the " +
		"same item again moves it: the row is replaced. On success the answer names `bundle`, `item_entity_key` and `container_entity_key`; then " +
		"spellkave_equip_item can equip an item the actor holds. " +
		PLACE_SAVE_TEXT,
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
	group: "catalog",
	label: "Define Resource",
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
export const SHAPE_PARAMS = Type.Object({
	id: Type.String({ description: "Authored area_shape_definitions id with geometry NodeBall or Sphere." }),
	radius: Type.Number({ minimum: 0, description: "NodeBall: whole graph hops; Sphere: metres. Define the shape first." }),
}, { additionalProperties: false, description: "Area around the caster, filtered by per_target_gate. Omit for one target." });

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
	group: "actions",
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
					shape: { id: "aoe_blast/area/node_ball", radius: 0 },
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
	group: "catalog",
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
	group: "catalog",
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
		"omits it keeps the row; supply `remove_time_policy` explicitly on that call.",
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
		"omits it keeps the row; supply `stacking_rule` explicitly on that call.",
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
	group: "catalog",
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
const conditionReferenceText = (row: string, field: string): string =>
	`${row} id from your own bundle; required unless inline \`${field}\` supplies it. Omitting both is refused; ` +
	`no default. With \`${field}\`, omit this id or match its id. Reference existence is not validated.`;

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
	claim_lock: Type.Optional(
		Type.Boolean({
			description:
				"True marks this condition as the lock a steering claim applies; default false. Validation refuses a second one in a world.",
		}),
	),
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
			description: conditionReferenceText("Remove policy", "remove_policy"),
		}),
	),
	remove_policy: Type.Optional(REMOVE_POLICY_PARAMS),
	stacking_rule: Type.Optional(
		Type.String({ description: conditionReferenceText("Stacking rule", "stacking") }),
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
	group: "catalog",
	label: "Define Condition (verb)",
	description:
		"Write condition '<bundle>/<id>', tags and inline vocabulary to the scratch workspace. " +
		"Write before ApplyStatus or initial_conditions uses it; define modifier targets with " +
		"spellkave_define_modifier_target. Repeating bundle/id replaces the condition/tags; vocabulary " +
		"is replaced by its own ids, and omitted rows remain. " +
		"Returns condition_definition_id, rows_added and nonzero rows_replaced. Diagnostics cover the whole " +
		"scratch workspace; fatal ones block saving. Apply with spellkave_apply_manifest_delta.",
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
				"Writes aoe_blast/blinded and aoe_blast/blinded/attack_penalty (Disadvantage on aoe_blast/attack_roll); target first.",
			args: {
				bundle: "aoe_blast",
				id: "blinded",
				stacking: { id: "aoe_blast/single", stack_count_outcome_source: "1", expires_at_tick_outcome_source: "-1" },
				remove_policy: { id: "aoe_blast/lifetime", remove_predicate_source: "false" },
				modifiers: [
					{
						id: "blinded/attack_penalty",
						applies_to: "aoe_blast/attack_roll",
						modifier_expression_source: "let x = 0; x",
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
	provider: Type.Optional(
		Type.Union([Type.Literal("place"), Type.Literal("actor"), Type.Literal("entity")], {
			description:
				"Who provides the niche: 'place' (default), 'actor' for one an actor carries, such as its own body, " +
				"or 'entity' for one an entity is, such as an item to pick up.",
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
	group: "catalog",
	label: "Define Niche (verb)",
	description:
		"Write one niche '<bundle>/<id>', by default a place niche (`provider` 'place'), with its tags and its attachments to place " +
		"nodes or edges, such as the niche spellkave_define_affordance's `niche_id` needs. To attach a niche whose " +
		"id is not '<bundle>/<id>', such as one of another bundle, write a spatial_niche_attachments row with " +
		"spellkave_write_rows. Calling again with the same `bundle` and `id` replaces the row, its tags and every " +
		"attachment with this niche id, those written with spellkave_write_rows included. " +
		chainWriteTail("`niche_id` and `provider`", RULE_COUNT_NOTE),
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
// which uses them first; CHAIN_LOOKUP_TEXT above spellkave_author_place.
const CHAIN_PREDICATE_TEXT =
	"Bool DSL condition on the affordance, e.g. \"actor.has_capability('garden/walk')\"; omit for none, " +
	"which sets predicate_bool true. Keep dice rolls out of it; spellkave_docs " +
	"doc=interaction-dsl-and-world-authoring explains why.";
const NO_CAPABILITY_GATE_TEXT =
	"true writes the affordance without a capability gate of its own, as the answer reports; its action may " +
	"still require one. Not with a capability id.";
const ACCEPTS_GLOBAL_STORM_TEXT =
	"true allows a `predicate_source` that reads world-wide state, such as world.tick, which is otherwise " +
	"refused (MF-VAL-202); default false.";
const CHAIN_RANGE_TEXT =
	"Reach in metres stored on the affordance, default 0; e.g. 1.524 for 5 feet. spellkave_docs " +
	"doc=interaction-dsl-and-world-authoring explains the distance it gates.";
const CHAIN_EFFECT_REF_TEXT = "Effect definition id stored as the template's effect_refs_csv; omit for none.";
const CHAIN_FRAME_WRITES_TEXT =
	"Frame writes in order, each index becoming its row's ordinal: an object keyed by the operation, e.g. " +
	"{\"Inscribe\": {...}} or {\"ModifyResource\": {...}}, or the string 'BreakPlaceSeal'. Copy the fields from a " +
	"docs example, such as spellkave_docs doc=interaction-dsl-and-world-authoring; omit for none.";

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
		"`spends_channel` (MF-VAL-263; spellkave_docs doc=self-eligible-reaction-budget).",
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
			"Key stem of both rows, e.g. 'trap/plate'. spellkave_define_action_verb with the same `bundle` and " +
			"`id` writes the same two ids, so each call replaces the other's rows.",
	}),
	niche_id: Type.String({
		description:
			`Niche the affordance sits at, e.g. 'aoe_blast/trap/plate' from spellkave_define_niche. It needs a ` +
			`niche_definitions row in ${CHAIN_LOOKUP_TEXT}, or the call is refused.`,
	}),
	capability_id: Type.Optional(
		Type.String({
			description:
				"Capability the affordance requires, granted to nobody here; it must exist like " +
				"`niche_id`. Required unless `no_capability_gate` is true; '' is refused.",
		}),
	),
	no_capability_gate: Type.Optional(Type.Boolean({ description: NO_CAPABILITY_GATE_TEXT })),
	display_name: Type.Optional(
		Type.String({
			description:
				"Name of the outcome and the affordance, default the id in title case, e.g. 'Trap Plate'.",
		}),
	),
	predicate_source: Type.Optional(
		Type.String({
			description:
				CHAIN_PREDICATE_TEXT,
		}),
	),
	accepts_global_storm: Type.Optional(Type.Boolean({ description: ACCEPTS_GLOBAL_STORM_TEXT })),
	range_m: Type.Optional(
		Type.Number({
			description: CHAIN_RANGE_TEXT,
		}),
	),
	outcome_expression_source: Type.Optional(
		Type.String({
			description:
				"DSL outcome expression stored on the outcome, e.g. \"invoke_outcome_graph('aoe_blast/trap/plate/graph')\". " +
				"Without it the outcome gets outcome_bool true.",
		}),
	),
	manipulation_action_id: Type.Optional(
		Type.String({
			description:
				"Action the outcome names, e.g. 'aoe_blast/trigger_plate'; not checked, so write it with " +
				"spellkave_define_action.",
		}),
	),
	movement_descriptor: Type.Optional(
		Type.String({
			description: "Makes the outcome a movement, e.g. 'move' for travel along an edge; stored as given.",
		}),
	),
	sense_query_kind: Type.Optional(
		Type.String({
			description: "Makes the outcome a sense of this kind, e.g. 'smell'; stored as given.",
		}),
	),
	sense_visibility: Type.Optional(
		Type.String({
			description: "Visibility a sense carries: 'public', 'local' (default) or 'hidden'. Needs `sense_query_kind`.",
		}),
	),
	discovery_validated: Type.Optional(
		Type.Boolean({
			description: "True marks what a successful sense finds as validated; default false. Needs `sense_query_kind`.",
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_define_affordance",
	group: "actions",
	label: "Define Affordance (verb)",
	description:
		"Write an outcome '<bundle>/<id>/outcome' and an affordance '<bundle>/<id>/affordance' at an existing " +
		"niche for holders of `capability_id` or, with `no_capability_gate`, without " +
		"a gate of its own; it grants nothing. The outcome is an action (`manipulation_action_id`), a movement " +
		"(`movement_descriptor`) or a sense (`sense_query_kind`), each with or without an `outcome_expression_source`, or that expression alone. " +
		"Naming none, or two kinds, is refused; the second is this tool's rule, and spellkave_write_rows writes a mix. A blank string counts as not given. " +
		"It cannot set the affordance's `spends_channel` or `composes`; " +
		"spellkave_define_action_verb writes those, " +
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
	group: "catalog",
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
	group: "actions",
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
	group: "actions",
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
	group: "actions",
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
			"default `outcome_id_suffix` it shares these ids with spellkave_define_affordance, so each call " +
			"replaces the other's rows.",
	}),
	required_capability: Type.Optional(
		Type.String({
			description:
				"Capability the action requires, and the affordance unless `affordance_capability_id` or " +
				"`no_capability_gate` is set, e.g. 'aoe_blast/trigger/plate'; omit or '' for none. A non-empty id " +
				`must exist in ${CHAIN_LOOKUP_TEXT}, or the call is refused.`,
		}),
	),
	affordance_capability_id: Type.Optional(
		Type.String({
			description:
				"Capability the affordance requires instead of `required_capability`; '' leaves the affordance without one. A non-empty id must exist like " +
				"`required_capability`.",
		}),
	),
	no_capability_gate: Type.Optional(Type.Boolean({ description: NO_CAPABILITY_GATE_TEXT })),
	niche_id: Type.String({
		description:
			"Niche the affordance sits at; not checked. For 'capability:<capability id>' it writes that niche " +
			"with provider 'actor' when the scratch workspace has none, without looking in the live world or " +
			"target, so it can shadow a target-only 'place' row; a scratch row's provider is kept. Give any other niche a row with spellkave_define_niche (place) or spellkave_write_rows " +
			"(entity); spellkave_docs doc=getting-started-with-verbs explains providers.",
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
				CHAIN_PREDICATE_TEXT,
		}),
	),
	range_m: Type.Optional(
		Type.Number({
			description: CHAIN_RANGE_TEXT,
		}),
	),
	accepts_global_storm: Type.Optional(Type.Boolean({ description: ACCEPTS_GLOBAL_STORM_TEXT })),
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
	group: "actions",
	label: "Define Action Verb (verb)",
	description:
		"Write an action chain in one call: action '<bundle>/<id>', its outcome '<action>/outcome' naming " +
		"it, affordance '<action>/affordance' at `niche_id`, and success consequence '<action>/success' with " +
		"the frame writes in `consequence`; it grants nothing. Use it for an action on a capability actors " +
		"already hold, or none, with your own frame writes; use spellkave_define_behavior for a new ability " +
		"granted to actors, spellkave_define_affordance for an affordance whose outcome names an existing " +
		"action, spellkave_define_action for a reaction, and spellkave_define_consequence to change only a " +
		"consequence. Calling again with the same `bundle` and `id` replaces the earlier rows " +
		"only while `outcome_id_suffix` and `consequence_id_suffix` stay the same; the answer names a changed " +
		"gate in `replaced_required_capability` or `replaced_affordance_capability_id`. " +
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

// What the write_rows text states is checked offline in
// packages/spellkave-author-tools/src/__tests__/write-and-grant-text.test.ts.
export const WRITE_ROWS_PARAMS = Type.Object({
	bundle: Type.Optional(
		Type.String({
			description:
				"Bundle filled into rows without bundle_id, required anyway; its header is added if missing, except for kind 'bundles'. " +
				WRITE_BUNDLE_DEFAULT_TEXT,
		}),
	),
	kind: Type.String({
		description:
			"Row kind, a top-level manifest table; spellkave_query with schema true lists its fields.",
	}),
	rows: Type.Array(Type.Record(Type.String(), Type.Unknown({ description: "A column value." })), {
		description: "Rows as column objects; an unknown column throws.",
	}),
	also: Type.Optional(
		Type.Array(
			Type.Object(
				{
					kind: Type.String({ description: "A further row kind, named once per call." }),
					rows: Type.Array(Type.Record(Type.String(), Type.Unknown({ description: "A column value." })), {
						description: "Its rows as column objects.",
					}),
				},
				{ additionalProperties: false },
			),
			{
				description:
					"Rows of further kinds, saved with `rows` or not at all, e.g. outcome_graphs with the outcome_graph_nodes of its root.",
			},
		),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_write_rows",
	promptSnippet: "Write generic authored rows into the scratch workspace",
	group: "core",
	label: "Write Rows (generic escape hatch)",
	description:
		"Write rows of any row kind into the scratch workspace as given, plus a header for `bundle`; spellkave_apply_manifest_delta sends them. " +
		"Prefer a narrower tool (spellkave_define_*, spellkave_place, spellkave_set_metadata and others), which fills defaults and related rows; this one adds only the header and warns in attachment_warnings about an action or affordance niche without attachment. " +
		"A row replaces a scratch row of its kind that matches it on every key column; a row lacking a key column is added. " +
		"binding_preconditions, consequence_frame_writes, place_graph_instances and retractions have no key and are added on every call: write consequence_frame_writes with spellkave_define_consequence, which replaces a template's set. " +
		"`also` adds rows of further kinds to the same check and save. " +
		"A fatal validation finding saves nothing and answers ok false with diagnostics. " +
		"An unknown kind, a kind named twice, empty rows or a missing bundle throws. " +
		"Otherwise the answer has ok, kind, kinds when `also` is used, bundle or bundles, rows_added (header included), rows_replaced when above zero and diagnostics.",
	examples: [
		{
			description: "Write the round-robin turn scheduler 'aoe_blast/rounds'; bundle_id 'aoe_blast' is filled in.",
			args: {
				bundle: "aoe_blast",
				kind: "turn_scheduler",
				rows: [{ id: "aoe_blast/rounds", scheduler_kind: "round_robin", active: true }],
			},
		},
		{
			description: "Write outcome graph 'aoe_blast/pit' and its root node 'burst' together in bundle 'aoe_blast'.",
			args: {
				bundle: "aoe_blast",
				kind: "outcome_graphs",
				rows: [
					{ outcome_graph_id: "aoe_blast/pit", display_name: "Trap", root_node_id: "burst", max_depth: 1, max_draws: 1, max_nodes: 1 },
				],
				also: [
					{
						kind: "outcome_graph_nodes",
						rows: [
							{
								outcome_graph_node_id: "aoe_blast/pit/burst",
								outcome_graph_id: "aoe_blast/pit",
								node_id: "burst",
								terminal: true,
								outcome_template_id: "aoe_blast/trap/burst",
							},
						],
					},
				],
			},
		},
	],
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
	kind: "Target kind, e.g. 'place_node', 'place_edge' or 'place_graph'.",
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
		"Registers the namespace if needed, e.g. 'public'; a registered one must be this bundle's with this audience. In updates[], once per namespace.",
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
					"Several updates, each shaped like one target/key/value update with its own source, audience and description. " +
					"Do not combine with the top-level target, key or value, and do not repeat a root key, namespace registration or annotation.",
			}),
		),
	},
	{ additionalProperties: false },
);

declareTool({
	name: "spellkave_set_metadata",
	group: "map",
	label: "Set Metadata",
	description:
		"Write open metadata into the scratch workspace: a top-level [metadata] key of the manifest, a namespace registration, or an annotation on one target such as a place node, place edge or place graph. " +
		"Pass target, key and value for one update, or updates[] for several; nothing is saved unless every update is valid. " +
		"target 'manifest' replaces one root key; target 'namespace' replaces this bundle's whole registration of a namespace; target {kind, ref} sets the annotation in namespace key. " +
		"An annotation is identified by target, namespace and bundle: calling again replaces its value and source, and an identity that already has more than one row is refused. " +
		"On success the answer reports ok, rows_added (an added header included), rows_replaced when above zero, diagnostics and the number of updates. " +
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
			"Bundle ids this bundle depends on, e.g. ['terrain']; [] for none. Required: this call has no default.",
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
				"Area shape a place node of this bundle takes when it names no extent of its own, e.g. 'garden/area/cube'. " +
				"Without it, every place node of the bundle needs its own extent.",
		}),
	),
	default_extent_params_json: Type.Optional(
		Type.String({
			description:
				"Parameters for default_extent_shape_id as a JSON string, e.g. '{\"extent_m\": 9}' for 'garden/area/cube'.",
		}),
	),
}, { additionalProperties: false });

declareTool({
	name: "spellkave_define_bundle",
	promptSnippet: "Write a bundle header in the scratch workspace",
	group: "core",
	label: "Define Bundle",
	description:
		"Write a bundle's [[bundles]] header in the scratch workspace, replacing a header with the same bundle_id. " +
		"Most write tools add a default header for their bundle when the scratch workspace has none, with depends_on []; " +
		"use this tool to name dependencies and spatial defaults. " +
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
	kernel_role: Type.Optional(
		Type.String({
			description:
				"Makes this the kind of a trace the world writes itself: 'Departure' when a body leaves a place node, " +
				"'InterruptedWork' when a promoted action is interrupted; omit for an ordinary kind. Validation refuses " +
				"another value or a second kind of one role (MF-VAL-396).",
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
	group: "catalog",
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
			description: "DSL source text to evaluate.",
		}),
		kind: Type.Union([Type.Literal("predicate"), Type.Literal("int"), Type.Literal("text")], {
			description: "Result type expected; a predicate gives a Bool.",
		}),
		facts: Type.Optional(
			Type.Record(
				Type.String(),
				Type.Unknown({ description: "Facts of one subject, or a top-level entry such as roll_tables." }),
				{
					description:
						"Values the expression reads, keyed by subject such as 'actor', 'target' or 'actor.wielded_item', each with pools such as stat and tag, plus bindings, roll_tables and item_sources. " +
						"An unknown pool is rejected even when unread; full shape: spellkave_docs doc=rule-bench section='Fact shape'.",
				},
			),
		),
		dice: Type.Optional(
			Type.Array(Type.Integer({ minimum: 1 }), {
				description:
					"Faces drawn in order: one per die, one raw entropy value per roll-table draw; running out is rejected as dice_exhausted.",
			}),
		),
	},
	{ additionalProperties: false },
);

declareTool({
	name: "spellkave_eval",
	group: "actions",
	label: "Evaluate DSL Expression",
	description:
		"Evaluate one DSL expression offline against the facts and dice you supply, not world state; macros and roll-table entries come from the scratch workspace, then the host's target (a local folder or the connected world), and facts.roll_tables overrides both. " +
		"Success is ok true with value {type, value} (a false predicate included), draws and trace; failure is ok false with rejection {kind, message} or error. " +
		"spellkave_docs doc=rule-bench explains facts, dice and traces; to ask whether a body may act in the world use spellkave_can_i.",
	examples: [
		{
			description: "Rolls 12; 12 + 3 >= 15, so value is {type: 'Bool', value: true} with one draw.",
			args: {
				expression: "1d20 + actor.stat('demo/bonus') >= target.stat('demo/threshold')",
				kind: "predicate",
				facts: { actor: { stat: { "demo/bonus": 3 } }, target: { stat: { "demo/threshold": 15 } } },
				dice: [12],
			},
		},
	],
	executionMode: "parallel",
	promptSnippet: "Evaluate a DSL expression offline with traced execution and fixed dice",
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
			Type.Literal("table"),
			Type.Literal("view"),
			Type.Literal("reducer"),
		],
		{
			description:
				"What `id` names. role: merged capability_ids, capabilities, contributing bundles, bound_to bindings. " +
				"binding: state (planned in files, inert or realised live), capability_ids, derived_elevation_class. " +
				"capability: roles, affordance_templates, action_definitions using it. place: seal_state. " +
				"verb: a tool's description and admission; persona: its documented roles. " +
				"table, view, reducer: description, columns or params, and a reducer's authority and errors.",
		},
	),
	id: Type.Optional(Type.String({
		description: "Name to explain; required except for table, view and reducer lists. Verb names may omit spellkave_; persona names ignore case and accept spaces or underscores for hyphens.",
	})),
	prefix: Type.Optional(Type.String({
		maxLength: 80,
		pattern: "^[a-zA-Z0-9_]*$",
		description: "table, view, reducer lists only: narrow names by this literal prefix. Omit id to list.",
	})),
	source: Type.Optional(
		Type.Union([Type.Literal("files"), Type.Literal("live")], {
			description:
				"files (default): bootstrap, local folder and scratch workspace. live: connected public vocabulary (requires a live target). Ignored for verb, persona, table, view and reducer.",
		}),
	),
	full: Type.Optional(
		Type.Boolean({ description: "table, view, reducer: the whole answer, not cut to 3,000 characters." }),
	),
}, { additionalProperties: false });

// Since world epoch 3 the kernel bootstrap seeds no roles or capabilities, so
// a files answer finds them only where an authored bundle (such as the core
// fixture) defines them. An unknown `verb` id currently throws instead of
// returning ok false; the text asks for an existing tool name instead.
declareTool({
	name: "spellkave_explain",
	promptSnippet: "Explain a role, capability, tool or world table or reducer",
	group: "core",
	label: "Spellkave Explain",
	description: "Explain authored vocabulary, tools (verb), personas, or a public world table, view or reducer. For world API discovery, omit id; prefix narrows lists. An unknown id returns ok false with up to five nearest ids (place: graph ids only); verb requires an existing tool name. Files combine bootstrap, local and scratch rows; source live reads the connected world. The answer grants no authority; live answers redact others' identities unless your connection may see them. Query authored rows with spellkave_query. More in spellkave_docs doc=roles.",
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
			description: "Exact key of the placed entity, e.g. 'my_adventure/torch'.",
		}),
	},
	{ additionalProperties: false },
);

// Removal plans and refusals are checked in
// packages/spellkave-author-tools/src/node/__tests__/remove-entity.test.ts and
// src/__tests__/remove-entity.test.ts (no world write for any target kind).
declareTool({
	name: "spellkave_remove_entity",
	group: "inventory",
	label: "Remove Entity",
	description:
		"Delete a placed entity and the rows that hang on it, such as its tags, states, actor, location, " +
		"identity and metadata rows, from the scratch and, with a local target, from its root file, " +
		"so a later apply cannot write it back. It never writes to a live world, which keeps an entity applied " +
		"there; without a local target the answer has target 'scratch' and references only the live world " +
		"holds are not checked. spellkave_applyset_apply with `prune` retracts only an entity an applyset " +
		"applied and its files no longer name. It refuses, writing nothing, when another row names the entity, " +
		"as a binding's `subject` does, the scratch has include rows, rows hang on a key with no entities " +
		"row, or the result fails validation, applied to the local target or else as the scratch; a failed " +
		"write is restored unless the refusal says otherwise. No undo. The answer counts deleted rows per kind " +
		"in `removed.root` and `removed.workspace`; a key no row names answers ok false.",
	executionMode: "sequential",
	roles: ["AUTHOR"],
	admission: {
		anyOf: [
			{ kind: "all", capabilities: ["frontier.apply_manifest"] },
			{ kind: "publisher" },
		],
		ports: [],
	},
	parameters: REMOVE_ENTITY_PARAMS,
});
