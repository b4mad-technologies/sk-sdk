/** Manifest-shaped entity removal plans; world retraction remains the applyset's job. */
import {
	type Diagnostic,
	inspectManifest,
	ROW_KIND_NATURAL_KEY,
	ROW_KIND_STORAGE_KEY,
	renderSchemaManifest,
} from "@spellkave/world-manifest/tooling";
import type { AuthorTarget, AuthorTargetRemoveResult, ManifestRow } from "./author-target.ts";
import { validateScratchAgainstTarget } from "./authoring-verbs.ts";

/** Fields of `row` that name `entityKey` as an entity reference. */
export function entityReferenceFields(row: ManifestRow, entityKey: string): string[] {
	return Object.entries(row).flatMap(([field, value]) =>
		value === entityKey &&
		(field === "entity_key" ||
			field.endsWith("_entity_key") ||
			field === "item_key" ||
			(field === "target_ref" && row.target_kind === "entity"))
			? [field]
			: [],
	);
}

function nestedStrings(value: unknown): string[] {
	if (typeof value === "string") return [value];
	if (Array.isArray(value)) return value.flatMap(nestedStrings);
	if (value !== null && typeof value === "object") return Object.values(value).flatMap(nestedStrings);
	return [];
}

/** The value at `path` in `value`, or undefined. */
function at(value: unknown, path: readonly string[]): unknown {
	let current = value;
	for (const field of path) {
		if (current === null || typeof current !== "object" || Array.isArray(current)) return undefined;
		current = (current as Record<string, unknown>)[field];
	}
	return current;
}

// A subject of 64 hex digits is a login identity, as explain-core and the binding
// disclosure read it; only another subject names an authored actor.
const IDENTITY_SUBJECT = /^(?:0x)?[0-9a-f]{64}$/i;

// Namespace of the DM duties document the NPC/DM compiler attaches as `payload_json`
// (world-manifest npc-dm-documents), and the actor-key lists metadata-attachments documents in it.
const DM_DUTIES_NAMESPACE = "npc/dm/duties/v1";
const DM_DUTY_ACTOR_KEY_PATHS: readonly (readonly string[])[] = [
	["watches", "initiative", "hostile_actor_keys"],
	["watches", "initiative", "on_sight", "actor_keys"],
];

function dmDutyActorKeys(row: ManifestRow): unknown[] {
	if (row.namespace !== DM_DUTIES_NAMESPACE || typeof row.payload_json !== "string") return [];
	let duties: unknown;
	try {
		duties = JSON.parse(row.payload_json);
	} catch {
		return []; // An unreadable payload is the validator's to report.
	}
	return DM_DUTY_ACTOR_KEY_PATHS.flatMap((path) => {
		const keys = at(duties, path);
		return Array.isArray(keys) ? keys : [];
	});
}

/**
 * Entity references the removal refuses on by itself. `entityReferenceFields` already reads the
 * key-named fields on every row kind: `entity_key` and `*_entity_key` (manifest-format names
 * entities by key, e.g. entity_containment.container_entity_key), `item_key` on equipment and
 * `target_ref` with target_kind 'entity' on metadata. This table adds the references in other
 * fields. Every other reference is left to validating the state after removal, which is the
 * authority on what would dangle.
 */
const ENTITY_REFERENCE_RULES: readonly {
	kind: string;
	field: string;
	/** Where the reference is documented. */
	source: string;
	refers(row: ManifestRow, entityKey: string): boolean;
}[] = [
	{
		kind: "role_bindings",
		field: "subject",
		source: "manifest-format role_bindings; MF-VAL-370 names a non-playable authored actor subject",
		refers: (row, key) => row.subject === key && !IDENTITY_SUBJECT.test(key),
	},
	{
		kind: "metadata_attachments",
		field: "payload_json watches.initiative hostile_actor_keys / on_sight.actor_keys",
		source: "metadata-attachments: the DM duties initiative watch lists of actor keys",
		refers: (row, key) => dmDutyActorKeys(row).includes(key),
	},
	{
		kind: "consequence_frame_writes",
		field: "frame_write.…machine_port_key:<entity_key>",
		source: "manifest-format consequence_frame_writes: InsertItem MachinePort machine_port_ref",
		refers: (row, key) =>
			nestedStrings(row.frame_write).includes(`machine_port_key:${key}`),
	},
];

/** Fields of `row` that the reference table names as pointing at `entityKey`. */
export function entityMentionFields(kind: string, row: ManifestRow, entityKey: string): string[] {
	return [
		...entityReferenceFields(row, entityKey),
		...ENTITY_REFERENCE_RULES.filter((rule) => rule.kind === kind && rule.refers(row, entityKey)).map(
			(rule) => rule.field,
		),
	];
}

function rowLabel(kind: string, row: ManifestRow, index: number): string {
	const fields = ROW_KIND_STORAGE_KEY[kind] ?? [ROW_KIND_NATURAL_KEY[kind]];
	const values = fields.flatMap((field) =>
		field !== undefined && typeof row[field] === "string" && row[field] !== ""
			? [String(row[field])]
			: [],
	);
	return values.length > 0 ? values.join(", ") : `#${index}`;
}

/**
 * Plan the removal of one entity from a manifest: rows it owns (identity fields entity_key or
 * actor_entity_key) and dependent placed-item references go. A surviving row that names the
 * entity through a field of ENTITY_REFERENCE_RULES refuses the plan without mutating the input
 * and names that row's kind and key; other references are caught by validating the result.
 */
export function planEntityRemoval(
	manifest: Record<string, unknown>,
	entityKey: string,
	options: { refuseReferences?: boolean } = {},
): {
	manifest: Record<string, unknown>;
	removed: Record<string, number>;
	detail?: string;
} {
	if (entityKey.length === 0)
		return { manifest, removed: {}, detail: "cannot remove an entity with an empty entity_key." };
	const next = { ...manifest };
	const removed: Record<string, number> = {};
	for (const [kind, rows] of Object.entries(manifest)) {
		if (!Array.isArray(rows)) continue;
		const identity = ROW_KIND_STORAGE_KEY[kind] ?? [ROW_KIND_NATURAL_KEY[kind]];
		const kept: ManifestRow[] = [];
		for (const [index, row] of (rows as ManifestRow[]).entries()) {
			const refs = entityReferenceFields(row, entityKey);
			const owns = refs.some(
				(field) =>
					identity.includes(field) && (field === "entity_key" || field === "actor_entity_key"),
			);
			// Equipment refers to a placed item through the legacy item_key field;
			// metadata attaches to a typed target_ref rather than an entity_key.
			const dependent =
				refs.includes("item_key") || (row.target_kind === "entity" && refs.includes("target_ref"));
			if (owns || dependent) {
				removed[kind] = (removed[kind] ?? 0) + 1;
				continue;
			}
			const mentions =
				options.refuseReferences === false ? [] : entityMentionFields(kind, row, entityKey);
			if (mentions.length > 0)
				return {
					manifest,
					removed: {},
					detail: `cannot remove '${entityKey}': surviving ${kind} row '${rowLabel(kind, row, index)}' refers to it through '${mentions.join(", ")}'; remove or revise that row first.`,
				};
			kept.push(row);
		}
		next[kind] = kept;
	}
	return { manifest: next, removed };
}

/**
 * Fatal diagnostics of `after` that `before` does not have, compared one by one by code,
 * message and path (the message names the row or key), so a new fatal cannot hide behind an
 * existing one with the same code.
 */
export function newFatalDiagnostics(before: Diagnostic[], after: Diagnostic[]): Diagnostic[] {
	const identity = (d: Diagnostic) => `${d.code}\u0000${d.message}\u0000${d.path}`;
	const seen = new Map<string, number>();
	for (const d of before)
		if (d.severity === "fatal") seen.set(identity(d), (seen.get(identity(d)) ?? 0) + 1);
	return after.filter((d) => {
		if (d.severity !== "fatal") return false;
		const left = seen.get(identity(d)) ?? 0;
		if (left > 0) {
			seen.set(identity(d), left - 1);
			return false;
		}
		return true;
	});
}

/** A view of `target` without the rows `entityKey` owns, for validating a removal that also leaves the target. */
function targetWithout(target: AuthorTarget, entityKey: string): AuthorTarget {
	const owned = (row: ManifestRow) =>
		row.entity_key === entityKey || row.actor_entity_key === entityKey;
	return {
		kind: target.kind,
		lookup: (kind, filter) => target.lookup(kind, filter).filter((row) => !owned(row)),
		resolveRef: (kind, id) => !(kind === "entities" && id === entityKey) && target.resolveRef(kind, id),
		applyBatch: (toml) => target.applyBatch(toml),
	};
}

/**
 * Refuse a removal whose planned scratch gains a fatal diagnostic the current scratch does not
 * have, validated like the write tools (against the target when one is wired). A local target
 * loses the entity too, so its rows are hidden from that validation.
 */
export function removalValidationDetail(
	entityKey: string,
	workspace: { readToml(): string | null },
	target: AuthorTarget | undefined,
	plan: typeof planEntityRemoval = planEntityRemoval,
): string | undefined {
	const before = workspace.readToml();
	if (before === null || before.trim().length === 0) return undefined;
	let scratch: Record<string, unknown>;
	try {
		scratch = inspectManifest(before).manifest as Record<string, unknown>;
	} catch {
		return undefined; // the removal itself reports an unreadable scratch
	}
	const planned = plan(scratch, entityKey);
	if (planned.detail !== undefined || Object.keys(planned.removed).length === 0) return undefined;
	const after = target?.kind === "local" ? targetWithout(target, entityKey) : target;
	const added = newFatalDiagnostics(
		validateScratchAgainstTarget(scratch, target),
		validateScratchAgainstTarget(planned.manifest, after),
	);
	if (added.length === 0) return undefined;
	return (
		`cannot remove '${entityKey}': the scratch workspace would fail validation without it; nothing was removed. ` +
		added.map((d) => `${d.code}: ${d.message} (${d.path})`).join("; ")
	);
}

function rowsOf(manifest: Record<string, unknown>, kind: string): ManifestRow[] {
	const rows = manifest[kind];
	return Array.isArray(rows) ? (rows as ManifestRow[]) : [];
}

/**
 * Remove one entity's rows from the scratch workspace alone, for hosts without a local
 * target. Refusals write nothing; a scratch without the entity answers ok with empty counts,
 * which the tool reports as nothing found.
 */
export function removeEntityFromScratch(
	entityKey: string,
	workspace: { readToml(): string | null; writeToml(toml: string): string },
): AuthorTargetRemoveResult {
	const before = workspace.readToml();
	if (before === null || before.trim().length === 0)
		return { ok: true, removed: { root: {}, workspace: {} } };
	let scratch: Record<string, unknown>;
	try {
		scratch = inspectManifest(before).manifest as Record<string, unknown>;
	} catch (error) {
		return { ok: false, detail: `could not read the scratch workspace: ${String(error)}` };
	}
	if (rowsOf(scratch, "include").length > 0)
		return {
			ok: false,
			detail: "remove_entity requires a flat scratch; its include files were left unchanged.",
		};
	const plan = planEntityRemoval(scratch, entityKey);
	if (plan.detail !== undefined) return { ok: false, detail: plan.detail };
	if (Object.keys(plan.removed).length === 0)
		return { ok: true, removed: { root: {}, workspace: {} } };
	if (!rowsOf(scratch, "entities").some((row) => row.entity_key === entityKey))
		return {
			ok: false,
			detail: `entity '${entityKey}' is not authored in the scratch workspace; dependent rows were left unchanged.`,
		};
	try {
		workspace.writeToml(renderSchemaManifest(plan.manifest));
	} catch (error) {
		// A writer may have saved part of the text before failing: put the old text back.
		try {
			workspace.writeToml(before);
		} catch (restoreError) {
			return {
				ok: false,
				detail: `scratch write failed: ${String(error)}; restoring the previous scratch also failed: ${String(restoreError)}`,
			};
		}
		return {
			ok: false,
			detail: `scratch write failed: ${String(error)}; the previous scratch was restored`,
		};
	}
	return { ok: true, removed: { root: {}, workspace: plan.removed } };
}
