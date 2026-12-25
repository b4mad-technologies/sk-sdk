// embedded-manifest: {"category": "production_empty_manifest", "rationale": "the public authoring runtime deliberately constructs the canonical empty manifest baseline"}
import { docsCallSyntax, type CallStyle } from "./call-style.ts";
import { isWorldApiName, worldApiExplainHint } from "./world-api-list.ts";
import {
	exportGrantsToolDef,
	type GrantsPort,
	grantRoleToolDef,
	listGrantsToolDef,
	revokeRoleToolDef,
} from "./grant-tools";
import { handOverRoleToolDef, prepareHandOverToolDef } from "./hand-over-tools";
import { renderSceneToolDef, type ScenesPort, stageSceneToolDef } from "./scene-tools";

// The canonical authoring facet (co-evolution-live-agents §4, design D6/D9).
//
// The agent-facing authoring surface lives here as a portable execution package. The
// facet is the four-step flow `discover-docs → write-manifest → validate → apply`;
// this module owns the two harness-independent pieces — the tool-name vocabulary
// and **doc discovery** — while the validator/apply bindings (fs + wasm) are wired
// by the consuming runner (world-explorer's Author), keeping this package
// host-neutral.
//

import type { InstanceRead } from "@spellkave/world-model/instance-read";
import type { DocsAudience, DocsMetadata } from "@spellkave/world-model/docs-metadata";
import {
	AUTHOR_TOOL_NAMES,
	type DocsVersionEvidence,
	TOOL_GROUP_IDS,
	TOOL_GROUPS,
	toolContractsForGroups,
	withDocsVersionEvidence,
} from "@spellkave/tool-contracts";
import {
	APPLY_MANIFEST_DELTA_PARAMS,
	APPLY_MANIFEST_DELTA_TOOL,
	APPLYSET_APPLY_TOOL,
	CAN_I_TOOL,
	DECLARE_INEXPRESSIBLE_TOOL,
	DESCRIBE_TOOL,
	DIFF_MANIFEST_PARAMS,
	DIFF_MANIFEST_TOOL,
	DOC_GAP_PARAMS,
	PUBLIC_READERS_TOOL, PUBLIC_READERS_PARAMS,
	DOCS_PARAMS,
	DOCS_TOOL,
	EXPORT_MANIFEST_PARAMS,
	EXPORT_MANIFEST_TOOL,
	GET_TOOL,
	INEXPRESSIBLE_PARAMS,
	NOTE_DOC_GAP_TOOL,
	REMOVE_ENTITY_PARAMS,
	REMOVE_ENTITY_TOOL,
} from "@spellkave/tool-contracts/schemas";
import {
	type BoundTool,
	bindTool,
	bindRosterOperations,
	type FilesystemPort,
	type NodeToolCapabilities,
} from "@spellkave/tool-contracts/runtime";
import {
	type Diagnostic,
	type DiffOnlyFilter,
	diffManifests,
	filteredRowCount,
	findAuthoringDocSection,
	filterManifestForActor,
	flattenManifestDiff,
	inspectManifest,
	type AuthoringDoc,
	type AuthoringDocSection,
	isAuthoringDocForAudience,
	isSupportedAuthoringDoc,
	listAuthoringDocSections,
	parseMapKey,
	parseSchemaManifestToml,
	type RefTagFamily,
	refTagOutboundRefs,
	renderManifestInclude,
	renderSchemaManifest,
	resolveRefTagValue,
	routeDamage,
	routeDamageMagnitude,
	type SchemaManifest,
	scopedInlineDeltaPreflight,
	splitIncludedManifestMetadata,
	stripManifestHeaders,
	validateManifestToml,
} from "@spellkave/world-manifest/tooling";
import { type OperationContext } from "@spellkave/tool-contracts/operation";
import {
	authoringCollectionMetadata,
	authoringDocMetadata,
	getAuthoringDoc,
	isIndexedAuthoringDoc,
	listAuthoringDocs,
	queryAuthoringDocs,
} from "./docs-corpus";
import { createAuthorFacingOperations } from "./operations.ts";
import type { Static, TSchema } from "typebox";
import { type ApplysetPort, applysetApplyToolDef } from "./applyset-tools";
import { type AuthorTargetRef, type AuthorTargetRemoveResult, resolveAuthorTarget } from "./author-target";
import { removalValidationDetail, removeEntityFromScratch } from "./remove-entity.ts";
import {
	ATTACH_MAP_LAYER_TOOL,
	AUTHOR_PLACE_TOOL,
	attachMapLayerToolDef,
	authorPlaceToolDef,
	BIND_ACTOR_TOOL,
	BIND_EDGE_AFFORDANCE_TOOL,
	bindActorToolDef,
	bindEdgeAffordanceToolDef,
	DEFINE_ACTION_TOOL,
	DEFINE_ACTION_VERB_TOOL,
	DEFINE_AFFORDANCE_TOOL,
	DEFINE_BEHAVIOR_TOOL,
	DEFINE_BUNDLE_TOOL,
	DEFINE_CAPABILITY_TOOL,
	DEFINE_MODIFIER_TARGET_TOOL,
	DEFINE_CONDITION_TOOL,
	DEFINE_CONSEQUENCE_TOOL,
	DEFINE_ENTITY_TYPE_TOOL,
	DEFINE_NICHE_TOOL,
	DEFINE_RESOURCE_TOOL,
	DEFINE_ROLL_TABLE_TOOL,
	DEFINE_SESSION_TOOL,
	DEFINE_TRACE_KIND_TOOL,
	defineActionToolDef,
	defineActionVerbToolDef,
	defineAffordanceToolDef,
	defineBehaviorToolDef,
	defineBundleToolDef,
	defineCapabilityToolDef,
	defineModifierTargetToolDef,
	defineConditionToolDef,
	defineConsequenceToolDef,
	defineEntityTypeToolDef,
	defineNicheToolDef,
	defineResourceToolDef,
	defineRollTableToolDef,
	defineSessionToolDef,
	defineTraceKindToolDef,
	EQUIP_ITEM_TOOL,
	EVAL_TOOL,
	equipItemToolDef,
	evalToolDef,
	LINK_PLACES_TOOL,
	linkPlacesToolDef,
	MAP_GRAPH_TOOL,
	mapGraphToolDef,
	PLACE_TOOL,
	placeToolDef,
	QUERY_TOOL,
	queryToolDef,
	SET_METADATA_TOOL,
	SET_MOVEMENT_DEFAULT_TOOL,
	STOW_ITEM_TOOL,
	setMetadataToolDef,
	setMovementDefaultToolDef,
	stowItemToolDef,
	TAG_ENTITY_TOOL,
	tagEntityToolDef,
	WRITE_ROWS_TOOL,
	assertModifierTargetAdmission,
	assertLiveScaffoldPrerequisites,
	redundantScaffoldBundleIds,
	withoutRedundantScaffoldBundles,
	writeRowsToolDef,
} from "./authoring-verbs";
import {
	cutLine,
	DOC_FETCH_ENVELOPE_CHARS,
	DOC_SECTION_CHARS,
	type DocsAnswer,
	DOCS_ECHO_CHARS,
	type DocsIndexDetails,
	type DocsIndexPage,
	DOCS_QUERY_LIMIT_MAX,
	docsEnvelopeChars,
	docsIndexAnswer,
	docsLine,
	docsQualityLabel,
	docsPathBase,
	echo,
	insertAfter,
	mismatchLine,
	type OutlineSection,
	outlineSectionLines,
	parsePartSelector,
	sectionPart,
	selectDocsPages,
	WORKED_EXAMPLE_SECTION,
} from "./docs-answer";
export * from "./docs-answer";
import { canIToolDef } from "./can-i-tools";
import { explainToolDef } from "./explain-tools";
import { describeToolDef, getToolDef } from "./get-describe-tools";
import { defineTool, type ToolDefinition, type ToolResult } from "./tool-registry.ts";

// Re-export the PoC verb tool names (#1968 "verb-based authoring tools") from
// this module too, so a consumer importing `AUTHOR_FACING_TOOL_NAMES`-adjacent
// constants doesn't also need to know about `./authoring-verbs` as a second
// entry point.
export {
	type AuthorTarget,
	type AuthorTargetApplyResult,
	type AuthorTargetLookupFilter,
	type AuthorTargetRef,
	type ManifestRow,
	resolveAuthorTarget,
} from "./author-target";
export {
	ATTACH_MAP_LAYER_TOOL,
	AUTHOR_PLACE_TOOL,
	BIND_ACTOR_TOOL,
	BIND_EDGE_AFFORDANCE_TOOL,
	TAG_ENTITY_TOOL,
	LINK_PLACES_TOOL,
	DEFINE_ACTION_TOOL,
	DEFINE_ACTION_VERB_TOOL,
	DEFINE_AFFORDANCE_TOOL,
	DEFINE_BEHAVIOR_TOOL,
	DEFINE_BUNDLE_TOOL,
	DEFINE_CAPABILITY_TOOL,
	DEFINE_MODIFIER_TARGET_TOOL,
	DEFINE_CONDITION_TOOL,
	DEFINE_CONSEQUENCE_TOOL,
	DEFINE_ENTITY_TYPE_TOOL,
	DEFINE_NICHE_TOOL,
	DEFINE_RESOURCE_TOOL,
	DEFINE_ROLL_TABLE_TOOL,
	DEFINE_SESSION_TOOL,
	EQUIP_ITEM_TOOL,
	DEFINE_TRACE_KIND_TOOL,
	MAP_GRAPH_TOOL,
	QUERY_TOOL,
	EVAL_TOOL,
	PLACE_TOOL,
	SET_MOVEMENT_DEFAULT_TOOL,
	SET_METADATA_TOOL,
	STOW_ITEM_TOOL,
	WRITE_ROWS_TOOL,
};

/** Canonical ergonomic input shapes for spellkave_set_metadata callers. */
export type { SetMetadataParams, SetMetadataUpdate } from "@spellkave/tool-contracts/schemas";

// Minimal pass-throughs (`@spellkave/srd-cc` finding #1, ledger/findings.md):
// a package bound to "no direct @spellkave/world-manifest
// dependency, only companion-agent's re-exports" needs (1) the SAME header-
// stripping helper `packages/spellkave-srd/src/author/verb-fixture.ts` already
// uses to turn a verb-driven workspace's rendered TOML into an `[[include]]`
// fragment, and (2) the SAME whole-bundle validator every verb call already
// runs internally, but invoked directly so a consumer can prove ITS OWN fully
// assembled multi-fragment bundle (root manifest + every fragment
// concatenated) clean in one pass, not just each individual verb call in
// isolation. Both symbols were already one hop away (world-author) with no
// existing companion-agent re-export; this adds nothing new to
// `@spellkave/world-manifest` itself, just widens this package's own public
// surface by two names.
export {
	type Diagnostic,
	renderManifestInclude,
	splitIncludedManifestMetadata,
	stripManifestHeaders,
	validateManifestToml,
};

/** Render a standalone loader root that owns no rows and includes only the
 * named generated fragments. This keeps deployment deltas on the typed wasm
 * renderer without inventing a bundle row or embedding TOML in a generator. */
export function renderManifestIncludeRoot(includePaths: readonly string[]): string {
	return renderSchemaManifest({
		schema_version: "1.0.0",
		include: includePaths.map((path) => ({ path })),
	});
}

// Ref-tag mechanism pass-throughs (`@spellkave/srd-cc` executable finding
// #2's 2026-07-27 rename): `@spellkave/world-manifest` no longer seeds a
// shared `RefTagFamily` vocabulary — a content package declaring its own
// families (e.g. `@spellkave/srd-cc`'s `src/ref-tag-families.ts`) needs the
// TYPE plus the two functions that consume it, through this package's own
// re-exports only (no direct `@spellkave/world-manifest` dependency per this
// package's "one authoring engine" invariant). `resolveRefTagValue` /
// `refTagOutboundRefs` are also usable directly (bypassing `spellkave_query`)
// wherever a caller wants ref-tag resolution today, since the tool layer
// itself threads no families yet (see `authoring-verbs.ts`'s
// `resolveQueryDetail` comment).
export { type RefTagFamily, refTagOutboundRefs, resolveRefTagValue };

// Damage-routing pass-through (operator ruling 2026-08-13): a content package authoring a weapon-
// like item's own `entity_definition_item_dsl_source` slot needs the bare
// positive damage-magnitude ladder (`@spellkave/world-manifest`'s
// `damage-type-routing.md` pattern, un-negated sibling of `routeDamage`)
// through this package's own re-export surface only — same "no direct
// @spellkave/world-manifest dependency" posture as the
// `stripManifestHeaders`/`validateManifestToml` pass-throughs above.
// `routeDamage` (negated, write-site) is the spell/trap form — re-exported
// for BL-57 spell adoption (srd-cc spell-behaviors).
export { routeDamage, routeDamageMagnitude };

/**
 * The four-step authoring facet, named so the flow is greppable and stable. The
 * Author drives them in order: discover the doc set, write a manifest, validate it
 * in-process against the server's validator, apply the validated bundle.
 */
export const AUTHORING_FACET_STEPS = [
	"discover-docs",
	"write-manifest",
	"validate",
	"apply",
] as const;
export type AuthoringFacetStep = (typeof AUTHORING_FACET_STEPS)[number];

/** Resolve the repo root from this module's location (package is 3 dirs deep). */
export function repoRoot(_filesystem: FilesystemPort): string {
	throw new Error("repoRoot is a Node host convenience; compose it in the host adapter.");
}

/**
 * The indexed overview and topic pages as stable corpus ids, sorted for
 * determinism. Includes unverified pages; planned/historical pages are direct-fetch only.
 */
export function discoverDocs(_root?: string, audience: DocsAudience = "author"): string[] {
	return listAuthoringDocs()
		.filter((doc) => isIndexedAuthoringDoc(doc) && isAuthoringDocForAudience(doc, audience))
		.map((doc) => doc.id)
		.sort();
}

/**
 * Load the packaged doc set as one concatenated reference string. Kept for
 * compatibility with older author prompts that expect framed bodies.
 */
export function loadAuthoringDocs(_root?: string): string {
	return listAuthoringDocs()
		.filter((doc) => isIndexedAuthoringDoc(doc) && doc.kind !== "reference")
		.map((doc) => `===== ${doc.id} =====\n${doc.body}`)
		.join("\n\n");
}

// --- Doc index + deterministic doc-query (the pull-not-dump retrieval, design D1/D2). ---
//
// The Author no longer carries the whole corpus. It carries a compact INDEX (what
// docs exist) and PULLS the body it needs through `query-docs`. Retrieval is a
// simple, offline, deterministic keyword ranking over the DISCOVERED set —
// no LLM, no embeddings (OQ-1). The firewall is structural: every candidate comes
// from `discoverDocs`, so a result can NEVER originate outside the packaged corpus
// (`./docs-corpus`).

/** One row of the bounded doc index: a discovered path and its title. */
export interface DocIndexEntry {
	metadata?: DocsMetadata;
	/** General-to-specific navigation group used by human index renderers. */
	topic: string;
	/** Stable packaged corpus id, e.g. `dsl-grammar`. */
	rel: string;
	/** Human-readable corpus title. */
	title: string;
	/** Page kind, e.g. `overview`, `recipe`, `guide`, `repair` or `example`. */
	kind: string;
	/** One-line summary from corpus metadata. */
	summary: string;
	/**
	 * Whether this doc is backed by a worked manifest (#1983). The index and
	 * hit shapes advertise it rather than carrying the TOML, so a caller learns
	 * a copyable example exists without every result paying for one — then
	 * fetches it by id through the `doc` shape.
	 */
	has_example: boolean;
}

/**
 * A scored doc hit from {@link queryDocs}.
 * Progressive exposure: hits carry the page summary only — never the body
 * (pull that with `doc` / `section` / `full`).
 */
export interface DocQueryHit {
	metadata?: DocsMetadata;
	rel: string;
	title: string;
	kind: string;
	summary: string;
	/** Relevance score (higher = more keyword/heading matches). */
	score: number;
	/** Full packaged body size in characters (so callers know the cost of `--doc`). */
	body_chars: number;
	/** See {@link DocIndexEntry.has_example}. */
	has_example: boolean;
}

export interface DocQueryOptions {
	/** Optional corpus-id filter (substring match). Narrows the packaged set. */
	docPaths?: string[];
	/** Max number of doc slices to return. Default 5. */
	limit?: number;
	/** Host-fixed reader view; default `author`, the whole corpus. */
	audience?: DocsAudience;
}

const DEFAULT_QUERY_LIMIT = 5;
const DOC_TOPIC_ORDER = [
	"Start here",
	"Recipes",
	"Guides",
	"Patterns",
	"Troubleshooting",
	"Reference",
	"Changelog",
] as const;

const firstLifeSeries = ["first-life", "first-meal", "currents", "food-particles", "sensing", "harm-and-shelter"];

function docTopic(doc: ReturnType<typeof listAuthoringDocs>[number]): string {
	if (firstLifeSeries.includes(doc.id)) return "Start here";
	if (doc.id === "first-world" || doc.id === "first-place" || doc.id === "topics/first-place") return "Recipes";
	switch (doc.kind) {
		case "overview":
		case "tutorial":
			return "Start here";
		case "recipe":
			return "Recipes";
		case "guide":
			return "Guides";
		case "pattern":
			return "Patterns";
		case "repair":
			return "Troubleshooting";
		case "reference":
			return "Reference";
		case "changelog":
			return "Changelog";
	}
}

/**
 * The bounded index of the packaged corpus — topic + id + title for every
 * authoring doc. Topics run from general orientation to specific examples;
 * the First Life chapters lead in reading order, then entries sort by id.
 */
export function docIndex(_root?: string, audience: DocsAudience = "author"): DocIndexEntry[] {
	return listAuthoringDocs()
		.filter((doc) => isIndexedAuthoringDoc(doc) && isAuthoringDocForAudience(doc, audience))
		.map((doc) => ({
			metadata: authoringDocMetadata(doc.id, "", audience),
			topic: docTopic(doc),
			rel: doc.id,
			title: doc.title,
			kind: doc.kind,
			summary: doc.summary,
			has_example: doc.toml !== undefined,
		}))
		.sort((left, right) => {
			const topic =
				DOC_TOPIC_ORDER.indexOf(left.topic as (typeof DOC_TOPIC_ORDER)[number]) -
				DOC_TOPIC_ORDER.indexOf(right.topic as (typeof DOC_TOPIC_ORDER)[number]);
			if (topic !== 0) return topic;
			const a = firstLifeSeries.indexOf(left.rel), b = firstLifeSeries.indexOf(right.rel);
			if (a !== b) return a < 0 ? 1 : b < 0 ? -1 : a - b;
			return left.rel < right.rel ? -1 : left.rel > right.rel ? 1 : 0;
		});
}

/*
 * Fetch ONE doc whole by its exact corpus id — the direct-fetch shape beside
 * `docIndex` (browse) and {@link queryDocs} (search). Same firewall as every
 * other path here: the id is resolved against the packaged corpus, so a result
 * can never originate outside it.
 */

/** First sentence / clause of a description, capped. */
function firstSummaryLine(text: string, max = 160): string {
	const flat = text.replace(/\s+/g, " ").trim();
	if (flat.length === 0) return "";
	const m = /^(.+?[.!?])(?:\s|$)/.exec(flat);
	const sentence = (m?.[1] ?? flat).trim();
	return sentence.length <= max ? sentence : `${sentence.slice(0, max - 1)}…`;
}

/**
 * Parse the generated tool-reference body into one row per top-level tool
 * (`## \`name\``), with label + one-line summary — the index humans and agents
 * should see instead of every nested Example/field heading.
 */
export function parseToolReferenceCatalog(
	body: string,
): Array<{ name: string; label: string; summary: string }> {
	const lines = body.split("\n");
	const tools: Array<{ name: string; label: string; summary: string }> = [];
	let i = 0;
	while (i < lines.length) {
		const heading = /^## `([^`]+)`\s*$/.exec(lines[i] ?? "");
		if (!heading) {
			i += 1;
			continue;
		}
		const name = heading[1] ?? "";
		i += 1;
		let label = name;
		const prose: string[] = [];
		while (i < lines.length && !/^## /.test(lines[i] ?? "")) {
			const line = lines[i] ?? "";
			const labelMatch = /^\*\*([^*]+)\*\*/.exec(line.trim());
			if (labelMatch && prose.length === 0 && label === name) {
				// Generated shape: **Label** — execution mode `…`. Description is the NEXT paragraph.
				label = (labelMatch[1] ?? name).trim();
				i += 1;
				continue;
			}
			// Stop at parameter tables / examples — summary is the lead prose only.
			if (line.startsWith("|") || line.startsWith("### ") || line.startsWith("```")) {
				break;
			}
			if (line.trim() !== "") prose.push(line.trim());
			i += 1;
		}
		tools.push({
			name,
			label,
			summary: firstSummaryLine(prose.join(" ")),
		});
	}
	return tools;
}

type ToolCatalogEntry = { name: string; label: string; summary: string; group?: string };

/** The catalog with each tool's contract group, ordered by group, then page order. */
function groupToolCatalog(tools: ReadonlyArray<{ name: string; label: string; summary: string }>): ToolCatalogEntry[] {
	const groupOf = new Map(
		toolContractsForGroups("AUTHOR", TOOL_GROUP_IDS).map((tool) => [tool.name, tool.group]),
	);
	const rank = (group: string | undefined) => {
		const index = TOOL_GROUPS.findIndex(({ id }) => id === group);
		return index === -1 ? TOOL_GROUPS.length : index;
	};
	return tools
		.map((tool, index) => ({ tool: { ...tool, ...(groupOf.has(tool.name) ? { group: groupOf.get(tool.name) } : {}) }, index }))
		.sort((a, b) => rank(a.tool.group) - rank(b.tool.group) || a.index - b.index)
		.map(({ tool }) => tool);
}

function renderToolReferenceIndex(tools: readonly ToolCatalogEntry[], callStyle?: CallStyle): string {
	const syntax = docsCallSyntax(callStyle);
	const names = (group: string | undefined) => tools.filter((tool) => tool.group === group).map((tool) => tool.name);
	const ungrouped = names(undefined);
	return [
		"# Tool reference — AUTHOR verbs",
		"",
		`${tools.length} tools by group. Open one tool's whole entry (description, parameters, examples) with its name as ${syntax.section}, e.g. ${syntax.section} "spellkave_define_session"; ${syntax.full} gives the whole reference.`,
		"",
		...TOOL_GROUPS.flatMap(({ id, purpose }) => {
			const group = names(id);
			return group.length ? [`- ${id} (${purpose.replace(/\.$/, "")}): ${group.join(", ")}`] : [];
		}),
		...(ungrouped.length ? [`- other: ${ungrouped.join(", ")}`] : []),
	].join("\n");
}

/** Structured facts of one fetched page; its text travels in the answer's content. */
export interface DocFetchDetails {
	metadata?: DocsMetadata;
	rel: string;
	kind: string;
	/** General-to-specific navigation group, as in the index order. */
	topic: string;
	tags: string[];
	/** Characters of the whole page body. */
	body_chars: number;
	/** Whether the page has a worked example, opened with section {@link WORKED_EXAMPLE_SECTION}. */
	has_example: boolean;
	/** Characters of the worked example text. */
	example_chars?: number;
	/** The heading answered, when `section` was set: a name `section` accepts. */
	section?: string;
	section_anchor?: string;
	/** True when the text is the page outline rather than its body. */
	outline?: boolean;
	/** True when a long section came in parts; `section_chars` gives its whole size. */
	truncated?: boolean;
	section_chars?: number;
	/** The part answered and the number of parts, when `truncated`. */
	part?: number;
	parts?: number;
}

type UnknownSection = {
	error: "unknown_section";
	id: string;
	section: string;
	/** Section names as `section` accepts them. */
	sections: OutlineSection[];
	/** Set when more than one heading matches; each as `Parent > Heading`. */
	matches?: string[];
	/** Set when the section exists but has fewer parts than asked. */
	heading?: string;
	parts?: number;
};

/** The worked example as text: walkthrough, the manifest, and the diagnostics it is checked against. */
function workedExampleText(doc: AuthoringDoc): string | undefined {
	if (doc.toml === undefined) return undefined;
	return [
		...(doc.walkthrough ? [doc.walkthrough.trim(), ""] : []),
		"```toml",
		doc.toml.trimEnd(),
		"```",
		...(doc.expectedDiagnostics?.length ? ["", `Expected diagnostics: ${doc.expectedDiagnostics.join(", ")}`] : []),
	].join("\n");
}

/** A fetched page as the answer's details: its metadata once, at the top. */
function docDetails(details: DocFetchDetails): DocsResult {
	const { metadata, ...doc } = details;
	return { shape: "doc", ...(metadata === undefined ? {} : { metadata }), doc };
}

/**
 * Every heading of a page under the name `section` accepts for it: its own
 * text, or `Parent > Heading` when that text is not unique.
 */
export function docSectionNames(body: string): OutlineSection[] {
	const sections = listAuthoringDocSections(body);
	const parents: (number | undefined)[] = [];
	const stack: number[] = [];
	sections.forEach((section, index) => {
		while (stack.length > 0 && (sections[stack[stack.length - 1] as number]?.level ?? 0) >= section.level) stack.pop();
		parents.push(stack[stack.length - 1]);
		stack.push(index);
	});
	// A heading's name is its own text when no other heading has the same
	// text; else it is prefixed by as many ancestors as make it unique
	// ('Parent > Heading', 'Grand > Parent > Heading'). A test resolves every name.
	const chains = sections.map((section, index) => {
		const chain = [section.heading];
		for (let up = parents[index]; up !== undefined; up = parents[up]) chain.unshift((sections[up] as AuthoringDocSection).heading);
		return chain;
	});
	const counts = new Map<string, number>();
	const key = (chain: readonly string[], depth: number) => chain.slice(-depth - 1).join(" > ").toLowerCase();
	for (const chain of chains) for (let depth = 0; depth < chain.length; depth += 1) {
		counts.set(key(chain, depth), (counts.get(key(chain, depth)) ?? 0) + 1);
	}
	return sections.map((section, index) => {
		const chain = chains[index] as string[];
		let depth = 0;
		while (depth < chain.length - 1 && (counts.get(key(chain, depth)) ?? 0) > 1) depth += 1;
		return { name: chain.slice(-depth - 1).join(" > "), level: section.level };
	});
}

/** Whether `section` names the worked example. */
function isWorkedExample(section: string): boolean {
	return section.trim().toLowerCase() === WORKED_EXAMPLE_SECTION.toLowerCase();
}

/** Room a section part leaves for its own note at the top. */
const PART_NOTE_CHARS = 600;
/** Subsection names a part's note lists, at most this many characters. */
const PART_SUBSECTIONS_CHARS = 300;

/**
 * Fetch ONE page by its exact corpus id: the whole body when the answer fits
 * {@link DOC_FETCH_ENVELOPE_CHARS}, else its outline; one `section` (in parts of
 * at most {@link DOC_SECTION_CHARS} unless `full`, the next one named
 * `Heading (part 2)`); or with `full` the whole body and its worked example.
 * The id is resolved against the packaged corpus only.
 */
export function fetchDoc(
	id: string,
	opts: {
		callStyle?: CallStyle;
		section?: string;
		outline?: boolean;
		full?: boolean;
		meta?: boolean;
		versionEvidence?: Readonly<DocsVersionEvidence>;
		/** Host-fixed reader view; a doc outside it answers like an unknown id. */
		audience?: DocsAudience;
	} = {},
): DocsAnswer<DocFetchDetails> | undefined | UnknownSection {
	const audience = opts.audience ?? "author";
	const syntax = docsCallSyntax(opts.callStyle);
	const doc = listAuthoringDocs().find(
		(candidate) => candidate.id === id && isAuthoringDocForAudience(candidate, audience),
	);
	if (doc === undefined) return undefined;
	const metadata = withDocsVersionEvidence(authoringDocMetadata(id, "", audience), opts.versionEvidence);
	// Keep existing warning and body contracts; requested facts precede the body.
	const notes = [
		...(doc.publication?.content_status === "unverified"
			? ["Unverified: Not yet verified against the current world; may be wrong."]
			: []),
		...(mismatchLine(metadata) ? [mismatchLine(metadata) as string] : []),
	];
	const facts = opts.meta ? [
		`Quality: ${doc.quality}`,
		`Evidence: ${doc.quality_evidence?.join("; ") || "none"}`,
		...(doc.updated ? [`Updated: ${doc.updated}`] : []),
		...(doc.provenance ? [`Provenance: ${doc.provenance.package}@${doc.provenance.version} | ${doc.provenance.path}`] : []),
	].join("\n") : !opts.full && !opts.section ? `Page metadata: ${syntax.meta}.` : "";
	const noted = (text: string) =>
		`${notes.length ? `${notes.join("\n")}\n\n` : ""}${facts ? `${facts}\n\n` : ""}${opts.meta || (!opts.full && !opts.section) ? text.trimEnd() : text}`;
	const example = workedExampleText(doc);
	// A page may have its own 'Worked example' heading; the example file then joins that section.
	const ownExample = listAuthoringDocSections(doc.body).some((section) => isWorkedExample(section.heading));
	const sectionNames = (): OutlineSection[] => {
		const named = docSectionNames(doc.body);
		return example === undefined || ownExample ? named : [...named, { name: WORKED_EXAMPLE_SECTION, level: 2 }];
	};
	const details = (extra: Partial<DocFetchDetails> = {}): DocFetchDetails => ({
		// The page's links are in its text; the metadata does not list them again.
		metadata,
		rel: doc.id,
		kind: doc.kind,
		topic: docTopic(doc),
		tags: doc.tags,
		body_chars: doc.body.length,
		has_example: example !== undefined,
		...(example === undefined ? {} : { example_chars: example.length }),
		...extra,
	});

	if (opts.section !== undefined && opts.section.trim() !== "") {
		// The whole name first: a real heading may read 'Migration (part 2)'.
		const whole_ = findAuthoringDocSection(doc.body, opts.section);
		const wantsExampleWhole = example !== undefined && !ownExample && isWorkedExample(opts.section);
		const asked = whole_.kind === "found" || wantsExampleWhole ? { section: opts.section, part: 1 } : parsePartSelector(opts.section);
		let text: string;
		let heading: string;
		let anchor: string | undefined;
		let subsections: string[] = [];
		if (example !== undefined && !ownExample && isWorkedExample(asked.section)) {
			text = example;
			heading = WORKED_EXAMPLE_SECTION;
		} else {
			const lookup = asked.section === opts.section ? whole_ : findAuthoringDocSection(doc.body, asked.section);
			if (lookup.kind !== "found") {
				return {
					error: "unknown_section",
					id,
					section: opts.section,
					sections: sectionNames(),
					...(lookup.kind === "ambiguous" ? { matches: lookup.matches } : {}),
				};
			}
			heading = lookup.section.heading;
			anchor = lookup.section.anchor;
			subsections = lookup.subsections;
			text = example !== undefined && isWorkedExample(heading)
				? `${lookup.section.body.trimEnd()}\n\n${example}`
				: lookup.section.body;
		}
		const whole = text.length;
		const room = DOC_SECTION_CHARS - noted("").length;
		if (opts.full === true || (whole <= room && asked.part === 1)) {
			return {
				text: noted(text),
				details: details({ section: heading, ...(anchor === undefined ? {} : { section_anchor: anchor }) }),
			};
		}
		const piece = sectionPart(text, asked.part, room - PART_NOTE_CHARS);
		if (piece === undefined) {
			const parts = sectionPart(text, 1, room - PART_NOTE_CHARS)?.parts ?? 1;
			return { error: "unknown_section", id, section: opts.section, sections: sectionNames(), heading, parts };
		}
		const name = cutLine(heading, DOCS_ECHO_CHARS);
		const listed: string[] = [];
		for (const subsection of subsections) {
			const quoted = `"${cutLine(subsection, DOCS_ECHO_CHARS)}"`;
			if ([...listed, quoted].join(", ").length > PART_SUBSECTIONS_CHARS) break;
			listed.push(quoted);
		}
		const more = subsections.length - listed.length;
		const note = [
			`_Part ${asked.part} of ${piece.parts} of section "${name}" (${whole} chars)`,
			piece.last ? "" : `; next: ${syntax.section} "${name} (part ${asked.part + 1})"`,
			`; ${syntax.full} gives all of it`,
			listed.length ? `; or open a subsection: ${listed.join(", ")}${more ? ` and ${more} more` : ""}` : "",
			"._",
		].join("");
		return {
			text: noted(`${note}\n\n${piece.text}`),
			details: details({
				section: heading,
				...(anchor === undefined ? {} : { section_anchor: anchor }),
				truncated: true,
				section_chars: whole,
				part: asked.part,
				parts: piece.parts,
			}),
		};
	}

	if (opts.full === true) {
		let text = doc.body;
		if (example !== undefined) {
			const own = ownExample ? findAuthoringDocSection(doc.body, WORKED_EXAMPLE_SECTION) : undefined;
			text = own?.kind === "found"
				? insertAfter(doc.body, own.section.body, example)
				: `${doc.body.trimEnd()}\n\n## ${WORKED_EXAMPLE_SECTION}\n\n${example}`;
		}
		return { text: noted(text), details: details() };
	}

	if (opts.outline !== true) {
		const whole = { text: noted(doc.body), details: details() };
		if (docsEnvelopeChars({ text: whole.text, details: docDetails(whole.details) }) <= DOC_FETCH_ENVELOPE_CHARS) return whole;
	}

	// tool-reference: the verb catalog by group, not its nested headings.
	if (doc.id === "tool-reference") {
		return {
			text: noted(renderToolReferenceIndex(groupToolCatalog(parseToolReferenceCatalog(doc.body)), opts.callStyle)),
			details: details({ outline: true }),
		};
	}
	return {
		text: noted(
			[
				`# ${doc.title}`,
				"",
				doc.summary,
				"",
				`Sections (pass one as ${syntax.section}):`,
				...outlineSectionLines(sectionNames()),
				"",
				`${syntax.full} gives the whole page, ${doc.body.length} chars` +
					(example === undefined ? "." : `, with the worked example (${example.length} chars, also ${syntax.section} "${WORKED_EXAMPLE_SECTION}").`),
			].join("\n"),
		),
		details: details({ outline: true }),
	};
}

/** Render {@link docIndex} as a compact `- path — title` list for a prompt. */
export function renderDocIndex(root?: string): string {
	return docIndex(root)
		.map((e) => `- ${e.rel} — ${e.title}${docsQualityLabel({ quality: e.metadata?.quality })}`)
		.join("\n");
}

/**
 * Deterministic retrieval over the indexed overview and topic pages. No LLM,
 * no embeddings — offline-testable. Hits carry the page summary only
 * (progressive exposure); pull a full/section body with `fetchDoc` / `--doc`.
 */
export function queryDocs(query: string, opts: DocQueryOptions = {}): DocQueryHit[] {
	const limit = opts.limit && opts.limit > 0 ? Math.trunc(opts.limit) : DEFAULT_QUERY_LIMIT;
	const audience = opts.audience ?? "author";
	const visible = new Set(discoverDocs(undefined, audience));
	// Narrow FIRST, truncate second. `docPaths` restricts the SEARCH, so it
	// applies to the candidate set, not to an already-truncated result page.
	// Reference pages match metadata only. A path ending in '/' names a folder.
	const candidate = opts.docPaths
		? (doc: AuthoringDoc) =>
				selectDocsPages([doc], opts.docPaths ?? []).length > 0 &&
				isIndexedAuthoringDoc(doc) &&
				isAuthoringDocForAudience(doc, audience)
		: (doc: AuthoringDoc) => visible.has(doc.id);
	return queryAuthoringDocs(query, Number.MAX_SAFE_INTEGER, candidate)
		.slice(0, limit)
		.map(({ item, score }) => ({
			metadata: authoringDocMetadata(item.id, "", audience),
			rel: item.id,
			title: item.title,
			kind: item.kind,
			summary: item.summary,
			score,
			body_chars: item.body.length,
			has_example: item.toml !== undefined,
		}));
}

/**
 * Structure of a `spellkave_docs` answer; the text a model reads travels beside
 * it (see {@link answerDocs}). Nothing the text carries is repeated here except
 * the selectors a program passes back: `ids`, `groups` and `matches`.
 */
export type DocsResult = { metadata?: DocsMetadata } & (
	| ({ shape: "index" } & DocsIndexDetails)
	| { shape: "hits"; ids: string[] }
	| { shape: "doc"; doc: Omit<DocFetchDetails, "metadata"> }
	| ({ shape: "doc"; ok: false; doc: null; error: "unknown_doc" } & DocsIndexDetails)
	| { shape: "doc"; ok: false; doc: null; error: "unknown_section"; matches?: string[] }
);

/** Closest names to `wanted` among `names`: shared start first, then shared characters. */
function nearestDocNames(wanted: string, names: readonly string[], count = 5): string[] {
	const shared = (name: string) => {
		let prefix = 0;
		while (prefix < Math.min(name.length, wanted.length) && name[prefix] === wanted[prefix]) prefix += 1;
		const letters = [...new Set(wanted.toLowerCase())].filter((c) => name.toLowerCase().includes(c)).length;
		return prefix * 100 + letters;
	};
	return [...names].sort((a, b) => shared(b) - shared(a) || a.localeCompare(b)).slice(0, count);
}

/**
 * Answer one `spellkave_docs` call: `doc` => one page, else `query` => ranked
 * hits, else the index (or, with `doc_paths`, the docs it selects). Index and
 * hits list every eligible quality; the index groups non-verified pages by directory and quality, with
 * only the ids in the details; a large index degrades (see {@link docsIndexAnswer}).
 */
export function answerDocs(
	params: Static<typeof DOCS_PARAMS>,
	versionEvidence?: Readonly<DocsVersionEvidence>,
	/** Fixed by the host from the role it serves; never a model argument. */
	audience: DocsAudience = "author",
	callStyle: CallStyle = "tool-call",
): DocsAnswer<DocsResult> {
	const syntax = docsCallSyntax(callStyle);
	const collection = withDocsVersionEvidence(authoringCollectionMetadata(audience), versionEvidence);
	const preface = mismatchLine(collection);
	const indexPages = (): DocsIndexPage[] =>
		docIndex(undefined, audience).map(({ rel, title, kind, summary, metadata }) => ({ id: rel, title, kind, summary, quality: metadata?.quality }));
	if (params.doc !== undefined) {
		const doc = fetchDoc(params.doc, {
			callStyle,
			section: params.section,
			outline: params.outline,
			full: params.full,
			meta: params.meta,
			versionEvidence,
			audience,
		});
		// Keep failure semantics while giving the caller a small set of next steps.
		if (doc === undefined) {
			const ids = nearestDocNames(params.doc, listAuthoringDocs()
				.filter((page) => isIndexedAuthoringDoc(page) && isAuthoringDocForAudience(page, audience))
				.map(({ id }) => id));
			return {
				text: [
					...(preface ? [preface] : []),
					`Unknown doc "${echo(params.doc)}". Nearest: ${ids.join(", ")}.`,
					syntax.index,
					...(syntax.pluginPage ? [syntax.pluginPage] : []),
					worldApiExplainHint(params.doc, callStyle),
				].join("\n"),
				details: { shape: "doc", ok: false, doc: null, error: "unknown_doc", metadata: collection,
					ids, index_form: "ids", total: ids.length },
			};
		}
		if ("error" in doc) {
			const choices = doc.matches
				? outlineSectionLines(doc.matches.map((name) => ({ name, level: 1 })))
				: outlineSectionLines(doc.sections);
			if (doc.parts !== undefined && doc.heading !== undefined) {
				const name = cutLine(doc.heading, DOCS_ECHO_CHARS);
				const metadata = withDocsVersionEvidence(authoringDocMetadata(params.doc, "", audience), versionEvidence);
				const mismatch = mismatchLine(metadata);
				return {
					text: [
						...(mismatch ? [mismatch] : []),
						`Section "${name}" has ${doc.parts} part${doc.parts === 1 ? "" : "s"}: pass ${callStyle === "cli" ? "--section " : ""}"${name} (part 1)" to "${name} (part ${doc.parts})", or ${syntax.full}.`,
					].join("\n"),
					details: { shape: "doc", metadata, ok: false, doc: null, error: "unknown_section" },
				};
			}
			const head = doc.matches
				? `Section "${echo(doc.section)}" matches several headings in ${doc.id}; pass ${callStyle === "cli" ? "--section with " : ""}one of:`
				: `No section "${echo(doc.section)}" in ${doc.id}; pass ${callStyle === "cli" ? "--section with " : ""}one of:`;
			const metadata = withDocsVersionEvidence(authoringDocMetadata(params.doc, "", audience), versionEvidence);
			const mismatch = mismatchLine(metadata);
			return {
				text: [...(mismatch ? [mismatch] : []), head, ...choices].join("\n"),
				details: {
					shape: "doc",
					metadata,
					ok: false,
					doc: null,
					error: "unknown_section",
					...(doc.matches === undefined ? {} : { matches: doc.matches }),
				},
			};
		}
		return { text: doc.text, details: docDetails(doc.details) };
	}
	if (params.query === undefined) {
		if (!params.doc_paths?.length) {
			return docsIndexAnswer(indexPages(), {
				callStyle,
				...(preface ? { preface } : {}),
				metadata: collection,
				extra: { shape: "index" as const },
			});
		}
		const listable = indexPages();
		const pages = selectDocsPages(listable, params.doc_paths);
		const paths = echo(params.doc_paths.join(", "));
		if (pages.length === 0) {
			const folders = [...new Set(listable.flatMap(({ id }) => (id.includes("/") ? [id.slice(0, id.indexOf("/") + 1)] : [])))];
			const nearest = nearestDocNames(params.doc_paths[0] ?? "", [...folders, ...listable.map(({ id }) => id)]);
			return {
				text: [
					...(preface ? [preface] : []),
					`No docs in ${paths}. Nearest: ${nearest.join(", ")}. A folder ends in '/', a prefix in '*'.`,
				].join("\n"),
				details: { shape: "index", metadata: collection, ids: [], index_form: "full", total: 0 },
			};
		}
		return docsIndexAnswer(pages, {
			callStyle,
			lead: `Docs in ${paths}:`,
			...(preface ? { preface } : {}),
			metadata: collection,
			extra: { shape: "index" as const },
			base: docsPathBase(params.doc_paths),
			listMembers: true,
		});
	}
	// Hits always keep their summaries: at most ten lines fit the list ceiling.
	const limit = Math.min(params.limit && params.limit > 0 ? Math.trunc(params.limit) : DEFAULT_QUERY_LIMIT, DOCS_QUERY_LIMIT_MAX);
	const hits = queryDocs(params.query, { docPaths: params.doc_paths, limit, audience });
	const query = echo(params.query);
	const explainHint = isWorldApiName(params.query) ? worldApiExplainHint(params.query, callStyle) : undefined;
	return {
		text: [
			...(preface ? [preface] : []),
			...(explainHint ? [explainHint] : []),
			...(hits.length
				? [
						`${hits.length} hits for "${query}". Open one with ${syntax.open}.`,
						"id | title | kind | summary",
						...hits.map((hit) => docsLine({ id: hit.rel, title: hit.title, kind: hit.kind, summary: hit.summary, quality: hit.metadata?.quality })),
					]
				: [`No hits for "${query}". ${callStyle === "cli" ? "Run sk docs for the index." : "Call without query for the index."}`]),
		].join("\n"),
		details: { shape: "hits", metadata: collection, ids: hits.map((hit) => hit.rel) },
	};
}

/** The structure of a `spellkave_docs` answer, without its text. */
export function resolveDocsResult(
	params: Static<typeof DOCS_PARAMS>,
	versionEvidence?: Readonly<DocsVersionEvidence>,
	audience: DocsAudience = "author",
): DocsResult {
	return answerDocs(params, versionEvidence, audience).details;
}

/**
 * A `spellkave_docs` answer as a tool result: the text in `content`, the
 * structure in `details`, nothing in both. Every host serves this.
 */
export function docsToolResult(
	params: Static<typeof DOCS_PARAMS>,
	versionEvidence?: Readonly<DocsVersionEvidence>,
	audience: DocsAudience = "author",
	callStyle: CallStyle = "tool-call",
): AuthorToolResult<DocsResult> {
	const { text, details } = answerDocs(params, versionEvidence, audience, callStyle);
	return { content: [{ type: "text", text }], details };
}

/**
 * Transport-neutral author result with content and structured details.
 */
export type AuthorToolResult<T> = ToolResult<T>;

function authoringToolResult<T>(details: T): AuthorToolResult<T> {
	return { content: [{ type: "text", text: JSON.stringify(details, null, 2) }], details };
}

/** Error fields are non-enumerable; expose the cause without losing its message to JSON. */
function applyToolResult<T extends { ok: boolean; cause?: unknown }>(result: T): AuthorToolResult<T> {
	const serialize = (cause: unknown, seen = new Set<Error>()): unknown => {
		if (!(cause instanceof Error)) return cause;
		if (seen.has(cause)) return { name: cause.name, message: cause.message };
		seen.add(cause);
		return {
			...cause,
			name: cause.name,
			message: cause.message,
			...(cause.cause === undefined ? {} : { cause: serialize(cause.cause, seen) }),
		};
	};
	return authoringToolResult({ ...result, ...(result.cause === undefined ? {} : { cause: serialize(result.cause) }) });
}

// `defineTool`/`toAgentTool` (`./tool-registry`, issue #1380) is the same
// single-registration-point helper `tools.ts` uses; here the host "context" is
// just the corpus root path (`root: string`) rather than a `SpellkaveToolContext`.

const docsToolDef = defineTool({
	contract: DOCS_TOOL,
	schema: DOCS_PARAMS,
	exampleParams: {},
	run: async (_root: string, params: Static<typeof DOCS_PARAMS>) =>
		docsToolResult(params),
});

/**
 * `spellkave_docs` tool: dual-shape doc orientation. No `query` => the bounded
 * doc index; `query` => ranked summary+excerpt hits; `doc` => section/outline/full.
 * Progressive exposure keeps token use bounded (design D1/D2/D6 + token gate).
 * Reads ONLY the packaged `@spellkave/world-manifest` corpus.
 */
export function createDocsTool(
	root = "",
): BoundTool<typeof DOCS_PARAMS, AuthorToolResult<DocsResult>> {
	return bindTool(docsToolDef, { context: root, capabilities: {} });
}

// --- The AUTHOR-facing tool subset (unified-authoring spike D4/Q6, #1968 phase 5). ---
//
// Mirrors the PLAYER subset (`playerFacingToolDefinitions` in `tools.ts`) exactly in
// shape: one `AuthorToolContext` every tool in the subset binds against, a superset
// `authorFacingToolDefinitions` tuple, a derived `AUTHOR_FACING_TOOL_NAMES` list, and
// `createAuthorFacingTools(context)`. "One package for all author operations" (D4)
// applies to the OPS — `@spellkave/world-manifest` (Rust-backed wasm sugar) — this
// module stays thin `defineTool` wrappers over those ops, exactly like the two
// doc-pull tools above.

/*
 * Host-provided scratch-bundle persistence. Bound lazily (a function reference, not
 * a materialized value) so the SAME tool definitions work against any host's
 * storage — the CLI backs this with a cwd-derived scratch directory, a test backs it with an in-memory string. `writeToml` returns a
 * location descriptor (e.g. the bundle dir) for the tool result, mirroring
 * `DmMutationPort`'s admission-result convention.
 */
/** One successful `r_export_manifest` row, as the live port returns it. */
export interface ManifestExportRow {
	bundleId: string;
	status: string;
	rowCount: number;
	diagnostics: string;
	manifestJson: string;
}

/**
 * Host-owned scratch-manifest persistence. The writer returns a location descriptor for tool
 * results and owns the host’s persistence policy.
 */
export interface AuthorWorkspace {
	/** Serialize a complete author read-modify-write, before the first read. */
	withWriteLock?<T>(write: () => Promise<T>): Promise<T>;
	/** Current scratch-bundle TOML, or `null` if nothing has been written yet. */
	readToml(): string | null;
	/**
	 * Persist `toml` as the scratch bundle. Host-owned: the ONE fence the
	 * validator does not itself hold — "never poison the core profile" — is
	 * this function's job to enforce (mirrors world-explorer's
	 * `assertScratchTomlShape`, moved host-side since it is policy, not
	 * validation). Throws on a shape violation; callers catch and surface it
	 * as a rejection rather than writing a poisoned bundle.
	 */
	writeToml(toml: string): string;
	/**
	 * The file the scratch is stored in, when it is one. A local target refuses a removal that
	 * would write a file it also reads as an include or dependency.
	 */
	filePath?(): string | undefined;
}

/**
 * A finding the AUTHOR subset routes out via callback rather than shared mutable
 * state, so a host (or a test) observes findings without polling a run-state
 * object. Mirrors `spellkave_declare_inexpressible`/`spellkave_note_doc_gap`'s
 * legacy world-explorer behavior of pushing onto an `AuthorRunState` array, but as
 * a push (callback) instead of a pull (shared array) — the host decides what to do
 * with a finding (log it, persist it, forward it upstream).
 */
export type AuthorFinding =
	| { kind: "doc_gap"; doc: string; expected: string; actual: string; truncated_fields?: readonly string[] }
	| { kind: "inexpressible"; reason: string; truncated_fields?: readonly string[] };

/** Longest kept text field of a finding, in code points; longer text is cut. */
export const AUTHOR_FINDING_TEXT_LIMIT = 2000;
/** Longest kept doc id of a finding, in code points. */
export const AUTHOR_FINDING_DOC_LIMIT = 200;

/**
 * Canonical `where` of a finding kept in the default findings log. A hosted
 * tool host keeps it on its own machine, so the wording names that machine's
 * operator as the reader rather than the caller.
 */
export const AUTHOR_FINDINGS_STATE_WHERE =
	"the author-findings log in the Spellkave state directory on the machine running this tool host; that machine's operator can read it";

/**
 * `text` cut to `limit` code points. Walks at most `limit + 1` code points,
 * so a huge argument is never expanded into an array.
 */
export function boundFindingText(text: string, limit: number): { text: string; cut: boolean } {
	let count = 0;
	let end = 0;
	for (const point of text) {
		if (count === limit) return { text: text.slice(0, end), cut: true };
		end += point.length;
		count += 1;
	}
	return { text, cut: false };
}

/** The finding with every text field bounded and cut fields listed in `truncated_fields`. */
export function boundAuthorFinding(finding: AuthorFinding): AuthorFinding {
	const cut = new Set(finding.truncated_fields ?? []);
	const bound = (field: string, text: string, limit: number) => {
		const result = boundFindingText(String(text), limit);
		if (result.cut) cut.add(field);
		return result.text;
	};
	const fields: AuthorFinding =
		finding.kind === "doc_gap"
			? {
					kind: "doc_gap",
					doc: bound("doc", finding.doc, AUTHOR_FINDING_DOC_LIMIT),
					expected: bound("expected", finding.expected, AUTHOR_FINDING_TEXT_LIMIT),
					actual: bound("actual", finding.actual, AUTHOR_FINDING_TEXT_LIMIT),
				}
			: { kind: "inexpressible", reason: bound("reason", finding.reason, AUTHOR_FINDING_TEXT_LIMIT) };
	return cut.size === 0 ? fields : { ...fields, truncated_fields: [...cut] };
}

/**
 * What the host did with a finding, as the finding tools report it to the
 * caller. `where` names the record in words that hold on every host; `detail`
 * says why nothing was kept.
 */
export type AuthorFindingReceipt =
	| { recorded: true; where: string }
	| { recorded: false; detail: string };

function isFindingReceipt(value: unknown): value is AuthorFindingReceipt {
	if (typeof value !== "object" || value === null) return false;
	const receipt = value as Record<string, unknown>;
	return receipt.recorded === true
		? typeof receipt.where === "string"
		: receipt.recorded === false && typeof receipt.detail === "string";
}

/** Hand a finding to the host's port. Never throws: a failed or absent port
 * is reported as not recorded, so the tool still answers. */
function recordAuthorFinding(context: AuthorToolContext, finding: AuthorFinding): AuthorFindingReceipt {
	if (context.onFinding === undefined)
		return { recorded: false, detail: "This host keeps no findings log." };
	try {
		const receipt = context.onFinding(finding);
		return isFindingReceipt(receipt)
			? receipt
			: { recorded: false, detail: "This host did not confirm that it kept the finding." };
	} catch {
		return { recorded: false, detail: "The host failed to write its findings log." };
	}
}

/** Bound the finding, hand it to the host, and answer the same bounded text
 * (with `truncated_fields` when cut) plus the host's receipt. */
function findingToolResult(context: AuthorToolContext, raw: AuthorFinding) {
	const finding = boundAuthorFinding(raw);
	const receipt = recordAuthorFinding(context, finding);
	const { kind: _kind, ...echo } = finding;
	return authoringToolResult({ ...echo, ...receipt });
}

/**
 * Host context the AUTHOR-facing subset binds against (parallel to
 * `SpellkaveToolContext` for the PLAYER subset). `applyDelta` is OPTIONAL: its
 * absence is the offline-authoring floor (write/patch/inspect/declare/note-doc-gap
 * work with no live connection at all); its presence is the connected floor that
 * additionally unlocks `spellkave_apply_manifest_delta`. See
 * `AUTHOR_OFFLINE_TOOL_NAMES` for the subset a host can activate with no
 * connection.
 */
export interface AuthorToolContext {
	/** Only the host chooses a world. Tool arguments cannot supply a URL or token. */
	publicReaders?: () => {
		discover(signal: AbortSignal): Promise<readonly { id: string; name: string }[]>;
		read(id: string, signal: AbortSignal): Promise<{ version: 1; reader: string; rows: object }>;
	};
	publicReadSignal?: AbortSignal;
	/** Host-selected follow-up syntax, shared by docs and explain. */
	callStyle?: CallStyle;
	scenes?: ScenesPort;
	grants?: GrantsPort;
	/** Admitted exploration snapshots only; never raw live database fallback. */
	exploration?: import("./exploration").ExplorationPort;
	workspace: AuthorWorkspace;
	/** Node hosts opt into file persistence through this narrow runtime capability. */
	filesystem?: FilesystemPort;
	/**
	 * Route a `declare_inexpressible`/`note_doc_gap` finding to the host. Return
	 * a receipt saying whether and where it was kept; a host that returns nothing
	 * or throws makes the tool answer "not recorded". Hosts keep findings locally:
	 * `@spellkave/host/node`'s `createAuthorFindingRecorder` is the shared port.
	 */
	onFinding?: (finding: AuthorFinding) => AuthorFindingReceipt | void;
	/**
	 * Dispatch a manifest-delta TOML to the live driver (ADR-0034 D-6/D-8,
	 * `r_apply_manifest_delta`, upsert semantics, validated server-side against
	 * live world ∪ delta). Landing in parallel (#1968 phase 3) — this package
	 * binds ONLY this port shape; absent = offline authoring, no live port at all.
	 */
	applyDelta?: (toml: string) => Promise<{ ok: boolean; detail?: string }>;
	/**
	 * Optional live read-model cache (#1968 phase 5 PoC — the verb tools in
	 * `./authoring-verbs`), mirroring the PLAYER subset's `SpellkaveToolContext.db`
	 * exactly (a value or a thunk, since a live connection's snapshot changes over
	 * time). Absent = `spellkave_query` answers from the workspace scratch bundle
	 * only (it says so in its result's `source` field); present = it ALSO reads the
	 * live world's catalog/vocabulary tables. Every other AUTHOR tool ignores this
	 * field entirely — only the PoC verbs consult it.
	 */
	db?:
		| import("./author-target.ts").AuthorSnapshotDb
		| (() => import("./author-target.ts").AuthorSnapshotDb | undefined);
	/**
	 * The connection-level backend (#1968 "Decision: connection-level target for
	 * the author tools") every write verb's reference checks run against
	 * (workspace FIRST, then this target when present) and
	 * `spellkave_apply_manifest_delta` flushes to when set. Absent = today's
	 * workspace-only behavior, fully backward compatible — every AUTHOR tool
	 * that predates this field keeps working unchanged with no `target` wired.
	 * `db`/`applyDelta` above are UNCHANGED (still the legacy live-only seam a
	 * host may wire directly); `target` supersedes them for hosts that wire it.
	 * A value OR a thunk (mirrors `db` above) — a host whose active target
	 * changes over the context's lifetime (e.g. toggling a live connection vs. a configured local folder) wires a thunk.
	 */
	target?: AuthorTargetRef;
	/** Same-session identity projection for binding explanations; absent means redacted. */
	explainDisclosure?: import("@spellkave/world-manifest/tooling").ExplainDisclosure;
	/**
	 * Live `r_export_manifest` port (sk-0m4.43, ADR-0149). Absent =
	 * `spellkave_export` refuses as not-connected. The reducer answers the
	 * module publisher only; a non-publisher is refused with AUTH-DIRECT-001.
	 * Hosts that already wire `--live` pass the same session they use for
	 * `applyDelta`.
	 */
	exportManifest?: (bundleId: string) => Promise<ManifestExportRow>;
	/**
	 * Live applyset port (ADR-0145): reads the world's applyset memory and
	 * sends one `r_apply_bundle` call. Absent = `spellkave_applyset_apply`
	 * refuses as not connected.
	 */
	applyset?: ApplysetPort;
	/** Live admission probe. Absent = spellkave_can_i refuses as no reachable world. */
	canI?: import("./can-i-tools").CanIPort;
	/**
	 * Explicit publisher or isolated caller-scoped instance reader for
	 * `spellkave_get` / `spellkave_describe`, also on CLI `LiveConnection`.
	 * Scoped answers carry their admitted source and coverage. An absent port
	 * refuses without an export fallback or arbitrary `context.db` access.
	 */
	readInstance?: InstanceRead;
	/**
	 * Optional configured local-folder target, independent of {@link target}.
	 * When a PLAYER/live connection is active, hosts often wire `target` to
	 * `live` — `spellkave_query`/`map_graph` with `source: "local"` still need
	 * the configured author.target directory. Absent = local override unavailable.
	 */
	localTarget?: AuthorTargetRef;
	/**
	 * #1968 verb-UX round ("smart defaults" — `bundle_id` from context): the
	 * workspace/connection-level default `bundle` every write verb's own
	 * `bundle` param falls back to when the CALLER omits it. A value or a
	 * thunk (mirrors `db`/`target` above) — a host authoring a single-bundle
	 * session (e.g. the core-fixture generator, a workspace scoped to one
	 * mod) wires this once instead of repeating `bundle: "<id>"` on every
	 * call; a host juggling multiple bundles in one session simply omits it
	 * and every verb call keeps passing `bundle` explicitly (fully backward
	 * compatible — no host that predates this field is affected). Per-call
	 * `bundle` ALWAYS wins when both are present.
	 */
	defaultBundle?: string | (() => string | undefined);
}

// The doc tool already exists above bound to a bare `root: string` context
// (back-compat: `createDocsTool` is used individually, e.g. by the legacy
// world-explorer author). The AUTHOR-subset registry needs every definition
// bound to the SAME `AuthorToolContext`, so this is a thin re-wrap sharing the
// label/description/params of the original (single source of truth) with a
// `run` that ignores the richer context and calls the same pure functions.

const publicReadersToolDef = defineTool({
	contract: PUBLIC_READERS_TOOL,
	schema: PUBLIC_READERS_PARAMS,
	run: async (context: AuthorToolContext, params) => {
		const port = context.publicReaders?.();
		if (!port) throw new Error("Public views require a configured world.");
		const timeout = AbortSignal.timeout(15000);
		const signal = context.publicReadSignal ? AbortSignal.any([timeout, context.publicReadSignal]) : timeout;
		const details = params.reader === undefined
			? { version: 1, readers: await port.discover(signal) }
			: await port.read(params.reader, signal);
		return { content: [{ type: "text" as const, text: JSON.stringify(details) }], details };
	},
});

const authorDocsToolDef = defineTool({
	contract: DOCS_TOOL,
	schema: DOCS_PARAMS,
	exampleParams: docsToolDef.exampleParams,
	run: async (context: AuthorToolContext, params: Static<typeof DOCS_PARAMS>) =>
		docsToolResult(params, undefined, "author", context.callStyle),
});

const declareInexpressibleToolDef = defineTool({
	contract: DECLARE_INEXPRESSIBLE_TOOL,
	schema: INEXPRESSIBLE_PARAMS,
	exampleParams: {
		reason:
			"No documented row kind expresses a resource pool that regenerates on a delay after combat ends — every recovery_rule is a fixed enum (e.g. long_rest/short_rest), not a scheduled predicate.",
	},
	run: async (context: AuthorToolContext, params: Static<typeof INEXPRESSIBLE_PARAMS>) => {
		return findingToolResult(context, { kind: "inexpressible", reason: params.reason });
	},
});

const noteDocGapToolDef = defineTool({
	contract: NOTE_DOC_GAP_TOOL,
	schema: DOC_GAP_PARAMS,
	exampleParams: {
		doc: "manifest-format",
		expected: "resource_definitions.recovery_rule accepts an arbitrary string.",
		actual: "The validator rejects any recovery_rule outside the documented closed set.",
	},
	run: async (context: AuthorToolContext, params: Static<typeof DOC_GAP_PARAMS>) => {
		return findingToolResult(context, {
			kind: "doc_gap",
			doc: params.doc,
			expected: params.expected,
			actual: params.actual,
		});
	},
});

const removeEntityToolDef = defineTool({
	contract: REMOVE_ENTITY_TOOL,
	schema: REMOVE_ENTITY_PARAMS,
	run: async (context: AuthorToolContext, params: Static<typeof REMOVE_ENTITY_PARAMS>) => {
		const target = resolveAuthorTarget(context.target);
		// A local target edits its root file and the scratch together; every other host
		// (live target or none) edits the scratch workspace alone and never sends rows.
		const removeLocal = target?.kind === "local" ? target.removeEntity : undefined;
		const local = removeLocal !== undefined;
		// A local target validates root, includes and scratch together itself.
		const invalid = local
			? undefined
			: removalValidationDetail(params.entity_key, context.workspace, target);
		let result: AuthorTargetRemoveResult;
		if (invalid !== undefined) result = { ok: false, detail: invalid };
		else if (local) result = await removeLocal.call(target, params.entity_key, context.workspace);
		else result = removeEntityFromScratch(params.entity_key, context.workspace);
		const where = local ? "local" : "scratch";
		const found =
			result.removed === undefined ||
			Object.keys(result.removed.root).length + Object.keys(result.removed.workspace).length > 0;
		return authoringToolResult({
			...result,
			...(result.ok && !found
				? {
						ok: false,
						detail: `${REMOVE_ENTITY_TOOL}: no rows name entity_key '${params.entity_key}' in the ${local ? "local target or the " : ""}scratch workspace; nothing was removed.`,
					}
				: {}),
			entity_key: params.entity_key,
			target: where,
			sent: false,
		});
	},
});

const applyManifestDeltaToolDef = defineTool<
	AuthorToolContext,
	typeof APPLY_MANIFEST_DELTA_PARAMS,
	unknown
>({
	contract: APPLY_MANIFEST_DELTA_TOOL,
	schema: APPLY_MANIFEST_DELTA_PARAMS,
	exampleParams: {},
	run: async (context: AuthorToolContext, params: Static<typeof APPLY_MANIFEST_DELTA_PARAMS>) => {
		const explicitToml = params.toml;
		const source: "scratch" | "toml" =
			explicitToml !== undefined && explicitToml.length > 0 ? "toml" : "scratch";
		let toml: string;
		if (source === "toml") {
			toml = explicitToml as string;
		} else {
			const scratch = context.workspace.readToml();
			if (scratch === null || scratch.trim().length === 0) {
				throw new Error(
					`${APPLY_MANIFEST_DELTA_TOOL}: workspace scratch is empty — author with write verbs ` +
						`(e.g. ${AUTHOR_PLACE_TOOL}, ${PLACE_TOOL}, ${WRITE_ROWS_TOOL}) first, or pass toml for an external delta.`,
				);
			}
			toml = scratch;
		}

		const target = resolveAuthorTarget(context.target);
		let manifest: Record<string, unknown> | undefined;
		try {
			manifest = inspectManifest(toml).manifest as Record<string, unknown>;
		} catch {
			// Parse refusals remain the apply target's responsibility.
		}
		if (manifest !== undefined) {
			assertLiveScaffoldPrerequisites(manifest, target);
			assertModifierTargetAdmission(manifest, target, APPLY_MANIFEST_DELTA_TOOL);
		}
		if (target !== undefined) {
			// A sent file is applied as given. A scaffold header in it, copied from a scratch
			// workspace, replaces the target's own bundle row; only the scratch path strips it.
			let scaffolded: string[] = [];
			if (source === "toml" && manifest !== undefined) {
				try {
					scaffolded = redundantScaffoldBundleIds(manifest, (bundleId) =>
						target.resolveRef("bundles", bundleId),
					);
				} catch {
					// A target that cannot be read cannot say; the apply reports it.
				}
			}
			const result = {
				...(source !== "scratch"
					? await target.applyBatch(toml)
					: target.applyScratch !== undefined
						? await target.applyScratch(toml)
						: await target.applyBatch(withoutRedundantScaffoldBundles(toml, target))),
				...(scaffolded.length === 0
					? {}
					: {
							warning:
								`${APPLY_MANIFEST_DELTA_TOOL}: the sent TOML carries a scaffold [[bundles]] header for ` +
								`${scaffolded.map((id) => `'${id}'`).join(", ")}, which the target already defines. A sent file is applied as given, ` +
								"so that header replaces the target's bundle row (its depends_on, default extent and other fields). " +
								"Only the scratch path leaves such a header out. Write a file without it: sk delta export --against <roots...>.",
						}),
			};
			return applyToolResult({
				...result,
				target: target.kind,
				source,
				waited: "seal_or_outcome",
			});
		}
		if (context.applyDelta === undefined) {
			throw new Error(
				`${APPLY_MANIFEST_DELTA_TOOL}: not connected — this session has no live world or local target to send to. ` +
					`Connect to a world or select a local target, or keep authoring into the scratch workspace with a write tool such as ${PLACE_TOOL}, ${AUTHOR_PLACE_TOOL} or ${WRITE_ROWS_TOOL}.`,
			);
		}
		if (context.applyset?.readsAsPublisher?.() === false && context.applyset.readsAsWorldAdmin?.() !== true) {
			try {
				// Binding-only D-6 operations need no instance read capability.
				let refusal = scopedInlineDeltaPreflight(toml);
				if (refusal !== undefined && context.applyset.readScopedSnapshot)
					refusal = scopedInlineDeltaPreflight(toml, await context.applyset.readScopedSnapshot());
				if (refusal)
					return authoringToolResult({ ok: false, detail: refusal, source, sent: false });
			} catch {
				return authoringToolResult({
					ok: false,
					detail: "reader_unavailable",
					source,
					sent: false,
				});
			}
		}
		const result = await context.applyDelta(toml);
		return applyToolResult({ ...result, source, waited: "seal_or_outcome" });
	},
});

const exportManifestToolDef = defineTool<
	AuthorToolContext,
	typeof EXPORT_MANIFEST_PARAMS,
	unknown,
	NodeToolCapabilities
>({
	contract: EXPORT_MANIFEST_TOOL,
	schema: EXPORT_MANIFEST_PARAMS,
	requiredCapabilities: ["node"],
	run: async (
		context: AuthorToolContext,
		params: Static<typeof EXPORT_MANIFEST_PARAMS>,
		_toolCallId,
		capabilities,
	) => {
		if (context.exportManifest === undefined) {
			throw new Error(
				`${EXPORT_MANIFEST_TOOL}: not connected — export needs a live connection to a running world.`,
			);
		}
		const hasOut = params.out !== undefined && params.out.length > 0;
		const hasOutDir = params.out_dir !== undefined && params.out_dir.length > 0;
		if (hasOut === hasOutDir) {
			throw new Error(
				`${EXPORT_MANIFEST_TOOL}: pass exactly one of out (a file path) or out_dir (a directory).`,
			);
		}
		let row: ManifestExportRow;
		try {
			row = await context.exportManifest(params.bundle);
		} catch (err) {
			const message = err instanceof Error ? err.message : String(err);
			const code = /MF-EXPORT-\d+/.exec(message)?.[0] ?? "";
			return authoringToolResult({
				ok: false,
				kind: "manifest_export",
				bundle_id: params.bundle,
				error: message,
				code,
				status: "",
				row_count: 0,
				diagnostics: "",
				out_path: "",
			});
		}
		let manifest = JSON.parse(row.manifestJson) as SchemaManifest;
		if (params.actor !== undefined && params.actor.length > 0) {
			try {
				manifest = filterManifestForActor(manifest, params.actor);
			} catch (err) {
				const message = err instanceof Error ? err.message : String(err);
				return authoringToolResult({
					ok: false,
					kind: "manifest_export",
					bundle_id: params.bundle,
					error: message,
					status: "",
					row_count: 0,
					diagnostics: "",
					out_path: "",
				});
			}
		}
		const toml = renderSchemaManifest(manifest);
		const rowCount =
			params.actor !== undefined && params.actor.length > 0
				? filteredRowCount(manifest)
				: row.rowCount;
		const slugSource =
			params.actor !== undefined && params.actor.length > 0 ? params.actor : params.bundle;
		const slug = slugSource.replace(/[/:]/g, "-");
		const filesystem = capabilities?.node?.filesystem;
		if (filesystem === undefined)
			throw new Error(`${EXPORT_MANIFEST_TOOL} requires Node filesystem capability.`);
		const outPath = hasOut
			? filesystem.resolve(params.out as string)
			: filesystem.resolve(params.out_dir as string, `${slug}.toml`);
		filesystem.ensureDirectory(filesystem.dirname(outPath));
		filesystem.writeText(outPath, toml);
		return authoringToolResult({
			ok: true,
			kind: "manifest_export",
			bundle_id: row.bundleId,
			error: "",
			status: row.status,
			row_count: rowCount,
			diagnostics: row.diagnostics,
			out_path: outPath,
		});
	},
});

function splitCsv(value: string | undefined): string[] | undefined {
	if (value === undefined) return undefined;
	const parts = value
		.split(",")
		.map((part) => part.trim())
		.filter((part) => part.length > 0);
	return parts.length === 0 ? undefined : parts;
}

function loadSchemaManifest(
	filesystem: FilesystemPort,
	path: string,
	side: "left" | "right",
): SchemaManifest {
	let toml: string;
	try {
		toml = filesystem.readText(path);
	} catch (err) {
		const message = err instanceof Error ? err.message : String(err);
		throw new Error(`${DIFF_MANIFEST_TOOL}: cannot read ${side} '${path}': ${message}`);
	}
	try {
		return parseSchemaManifestToml(toml);
	} catch (err) {
		const message = err instanceof Error ? err.message : String(err);
		throw new Error(`${DIFF_MANIFEST_TOOL}: cannot parse ${side} '${path}': ${message}`);
	}
}

const diffManifestToolDef = defineTool<
	AuthorToolContext,
	typeof DIFF_MANIFEST_PARAMS,
	unknown,
	NodeToolCapabilities
>({
	contract: DIFF_MANIFEST_TOOL,
	schema: DIFF_MANIFEST_PARAMS,
	requiredCapabilities: ["node"],
	exampleParams: {
		left: "packages/spellkave-world-manifest/docs/examples/weighted-int-roll-table.toml",
		right: "packages/spellkave-world-manifest/docs/examples/spatial-minimal-cell.toml",
		only: "changed",
	},
	run: async (
		_context: AuthorToolContext,
		params: Static<typeof DIFF_MANIFEST_PARAMS>,
		_toolCallId,
		capabilities,
	) => {
		const filesystem = capabilities?.node?.filesystem;
		if (filesystem === undefined)
			throw new Error(`${DIFF_MANIFEST_TOOL} requires Node filesystem capability.`);
		const left = loadSchemaManifest(filesystem, params.left, "left");
		const right = loadSchemaManifest(filesystem, params.right, "right");
		const extraFields = splitCsv(params.ignore_fields);
		const kinds = splitCsv(params.kinds);
		const only = params.only as DiffOnlyFilter | undefined;
		const mapTokens = params.map_key ?? [];
		const mapKeys = mapTokens.map((token) => parseMapKey(token));
		const diff = diffManifests(left, right, {
			...(extraFields === undefined ? {} : { ignoreFields: { global: extraFields } }),
			...(kinds === undefined ? {} : { kinds }),
			...(mapKeys.length === 0 ? {} : { mapKeys }),
		});
		const flat = flattenManifestDiff(diff, only);
		return authoringToolResult({
			ok: true,
			kind: "manifest_diff",
			left: params.left,
			right: params.right,
			only_left: flat.gaps.length,
			only_right: flat.snapshot.length,
			changed: flat.changes.length,
			kinds: flat.kindCounts,
			gaps: flat.gaps,
			snapshot: flat.snapshot,
			changes: flat.changes,
			unkeyed_kinds: diff.unkeyedKinds,
		});
	},
});

/**
 * The AUTHOR-facing tool subset, in registration order (Q6/D4). Mirrors
 * `playerFacingToolDefinitions` exactly in shape: one tuple every host binds to
 * ONE `AuthorToolContext` via {@link createAuthorFacingTools}.
 */
const legacyAuthorFacingToolDefinitions = [
	publicReadersToolDef,
	prepareHandOverToolDef,
	handOverRoleToolDef,
	renderSceneToolDef,
	stageSceneToolDef,
	grantRoleToolDef,
	revokeRoleToolDef,
	listGrantsToolDef,
	exportGrantsToolDef,
	authorDocsToolDef,
	queryToolDef,
	evalToolDef,
	mapGraphToolDef,
	declareInexpressibleToolDef,
	noteDocGapToolDef,
	authorPlaceToolDef,
	linkPlacesToolDef,
	bindEdgeAffordanceToolDef,
	setMovementDefaultToolDef,
	setMetadataToolDef,
	attachMapLayerToolDef,
	defineResourceToolDef,
	placeToolDef,
	bindActorToolDef,
	tagEntityToolDef,
	equipItemToolDef,
	stowItemToolDef,
	defineBehaviorToolDef,
	defineEntityTypeToolDef,
	defineRollTableToolDef,
	defineModifierTargetToolDef,
	defineConditionToolDef,
	defineNicheToolDef,
	defineAffordanceToolDef,
	defineCapabilityToolDef,
	defineConsequenceToolDef,
	defineActionToolDef,
	defineSessionToolDef,
	defineActionVerbToolDef,
	defineBundleToolDef,
	defineTraceKindToolDef,
	setMetadataToolDef,
	writeRowsToolDef,
	applyManifestDeltaToolDef,
	removeEntityToolDef,
	exportManifestToolDef,
	diffManifestToolDef,
	applysetApplyToolDef,
	canIToolDef,
	getToolDef,
	describeToolDef,
	explainToolDef,
] as const;

/** Connected tools whose result can show placed instances. */
export const PLACED_INSTANCE_READ_TOOLS = new Set<string>([
	"spellkave_can_i",
	"spellkave_export",
	"spellkave_query",
	"spellkave_get",
	"spellkave_describe",
]);

/**
 * Connection attribution attached to connected author answers, with an optional scope
 * explanation for placed-instance reads.
 */
export interface ConnectedAuthorAnswer {
	reads_as_publisher: boolean;
	connected_identity: string;
	note?: string;
}

/** Fields every connected author-tool answer carries (ADR-0150). */
export function connectedAuthorAnswer(input: {
	readsAsPublisher: boolean;
	connectedIdentity: string;
	readsPlacedInstances: boolean;
}): ConnectedAuthorAnswer {
	const answer: ConnectedAuthorAnswer = {
		reads_as_publisher: input.readsAsPublisher,
		connected_identity: input.connectedIdentity,
	};
	if (!input.readsAsPublisher && input.readsPlacedInstances) {
		const identity =
			input.connectedIdentity.length > 0 ? input.connectedIdentity : "an unknown identity";
		answer.note =
			`Scoped instance reads use the current role grants for ${identity} and report coverage. ` +
			"When a reader is unavailable, check `sk config view` or request an appropriate read grant. Export and entity prune require publisher closure.";
	}
	return answer;
}

/**
 * Execution definitions in canonical AUTHOR presentation-roster order. Live composition
 * separately determines the tools currently admitted for the caller.
 */
export const authorFacingToolDefinitions = AUTHOR_TOOL_NAMES.map((name) => {
	const definition = legacyAuthorFacingToolDefinitions.find((candidate) => candidate.name === name);
	if (definition === undefined)
		throw new Error(`AUTHOR contract '${name}' has no companion execution body.`);
	return definition;
});

/**
 * One execution definition from the canonical author presentation roster.
 */
export type AuthorFacingToolDefinition = (typeof authorFacingToolDefinitions)[number];

/** Names of the AUTHOR-facing subset, in registration order. */
export const AUTHOR_FACING_TOOL_NAMES: readonly string[] = AUTHOR_TOOL_NAMES;

/**
 * The AUTHOR tools that need a destination (live connection or local target): the complement of {@link AUTHOR_OFFLINE_TOOL_NAMES}.
 */
export const AUTHOR_CONNECTED_TOOL_NAMES: readonly string[] = [
	PUBLIC_READERS_TOOL,
	stageSceneToolDef.name,
	APPLY_MANIFEST_DELTA_TOOL,
	EXPORT_MANIFEST_TOOL,
	APPLYSET_APPLY_TOOL,
	CAN_I_TOOL,
	GET_TOOL,
	DESCRIBE_TOOL,
	revokeRoleToolDef.name,
	listGrantsToolDef.name,
	exportGrantsToolDef.name,
	prepareHandOverToolDef.name,
	handOverRoleToolDef.name,
];

/**
 * Names of tools that need neither a live connection nor a local target.
 * ADR-0074: membership is exported by the registry. A host activates this list
 * unconditionally and gates the remaining tools on their destination requirements,
 * exactly like the PLAYER subset's connect/disconnect gate.
 */
export const AUTHOR_OFFLINE_TOOL_NAMES: readonly string[] = authorFacingToolDefinitions
	.filter(
		(
			def,
		): def is Exclude<
			AuthorFacingToolDefinition,
			| typeof applyManifestDeltaToolDef
			| typeof exportManifestToolDef
			| typeof applysetApplyToolDef
			| typeof canIToolDef
			| typeof getToolDef
			| typeof describeToolDef
		> => !AUTHOR_CONNECTED_TOOL_NAMES.includes(def.name),
	)
	.map((def) => def.name);

/**
 * Transport-neutral author tool bound to its parameter schema and host context.
 */
export type AuthorFacingBoundTool = BoundTool<AuthorFacingToolDefinition["parameters"], unknown>;

/**
 * Deliver native AUTHOR operations through the transport-neutral tool envelope.
 * Supply real host/config/cancellation ports and a per-call world grant for live
 * delivery. Each execute call has its own signal and ID; the caller owns the world.
 */
export function createAuthorFacingBoundTools(
	context: AuthorToolContext,
	invocation: OperationContext<"none" | "per-call">,
	capabilities: NodeToolCapabilities = {},
): AuthorFacingBoundTool[] {
	return bindRosterOperations(invocation, toolCallId => createAuthorFacingOperations({
		world: invocation.world?.kind ?? "none", context: () => context,
		capabilities: () => capabilities, toolCallId,
	})) as AuthorFacingBoundTool[];
}

export {
	APPLY_MANIFEST_DELTA_TOOL,
	APPLYSET_APPLY_TOOL,
	CAN_I_TOOL,
	DECLARE_INEXPRESSIBLE_TOOL,
	DIFF_MANIFEST_TOOL,
	DOCS_TOOL,
	EXPORT_MANIFEST_TOOL,
	NOTE_DOC_GAP_TOOL,
} from "@spellkave/tool-contracts/schemas";
export type { ApplyBundleCall, ApplysetPort } from "./applyset-tools";
