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

// Free text and provenance never reference an entity; `*_id` fields name definitions,
// while manifests name entities by key.
const NON_REFERENCE_FIELDS = new Set(["name", "display_name", "description", "label", "source"]);
const KEY_CHAR = /[A-Za-z0-9_\-/.]/;

/** Whether `text` holds `entityKey` as a whole token, e.g. 'machine_port_key:w/hero' but not 'w/hero2'. */
function holdsKey(text: string, entityKey: string): boolean {
	for (let at = text.indexOf(entityKey); at >= 0; at = text.indexOf(entityKey, at + 1)) {
		const before = at === 0 ? "" : (text[at - 1] ?? "");
		const after = text[at + entityKey.length] ?? "";
		if (!KEY_CHAR.test(before) && !KEY_CHAR.test(after)) return true;
	}
	return false;
}

function mentionsKey(value: unknown, entityKey: string): boolean {
	if (typeof value === "string") return holdsKey(value, entityKey);
	if (Array.isArray(value)) return value.some((item) => mentionsKey(item, entityKey));
	if (value !== null && typeof value === "object")
		return Object.values(value).some((item) => mentionsKey(item, entityKey));
	return false;
}

/**
 * Every field of `row` whose value names `entityKey`, at any depth and inside strings such as
 * 'machine_port_key:<key>', lists of actor keys or a role binding's `subject`.
 */
export function entityMentionFields(row: ManifestRow, entityKey: string): string[] {
	return Object.entries(row).flatMap(([field, value]) =>
		NON_REFERENCE_FIELDS.has(field) ||
		field === "bundle_id" ||
		(typeof value === "string" && field.endsWith("_id")) ||
		!mentionsKey(value, entityKey)
			? []
			: [field],
	);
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
 * actor_entity_key) and dependent placed-item references go. A surviving row of anything else
 * that names the entity, in any field and at any depth, refuses the plan without mutating the
 * input and names that row's kind and key.
 */
export function planEntityRemoval(
	manifest: Record<string, unknown>,
	entityKey: string,
): {
	manifest: Record<string, unknown>;
	removed: Record<string, number>;
	detail?: string;
} {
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
			const mentions = entityMentionFields(row, entityKey);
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
	const fatalCounts = (diagnostics: Diagnostic[]) => {
		const counts = new Map<string, number>();
		for (const d of diagnostics)
			if (d.severity === "fatal") counts.set(d.code, (counts.get(d.code) ?? 0) + 1);
		return counts;
	};
	const was = fatalCounts(validateScratchAgainstTarget(scratch, target));
	const checked = validateScratchAgainstTarget(planned.manifest, after);
	const now = fatalCounts(checked);
	const added = checked.filter(
		(d) => d.severity === "fatal" && (now.get(d.code) ?? 0) > (was.get(d.code) ?? 0),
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
