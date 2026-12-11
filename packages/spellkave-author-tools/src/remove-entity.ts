/** Manifest-shaped entity removal plans; world retraction remains the applyset's job. */
import {
	inspectManifest,
	ROW_KIND_NATURAL_KEY,
	ROW_KIND_STORAGE_KEY,
	renderSchemaManifest,
} from "@spellkave/world-manifest/tooling";
import type { AuthorTargetRemoveResult, ManifestRow } from "./author-target.ts";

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

/**
 * Plan the removal of one entity from a manifest: its own rows (identity fields such as
 * entity_key or actor_entity_key) and dependent placed-item references. A surviving row that
 * names the entity elsewhere refuses the plan without mutating the input.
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
		for (const row of rows as ManifestRow[]) {
			const refs = entityReferenceFields(row, entityKey);
			if (refs.length === 0) {
				kept.push(row);
				continue;
			}
			const owns = refs.some(
				(field) =>
					identity.includes(field) && (field === "entity_key" || field === "actor_entity_key"),
			);
			// Equipment refers to a placed item through the legacy item_key field;
			// metadata attaches to a typed target_ref rather than an entity_key.
			const dependent =
				refs.includes("item_key") || (row.target_kind === "entity" && refs.includes("target_ref"));
			if (!owns && !dependent)
				return {
					manifest,
					removed: {},
					detail: `cannot remove '${entityKey}': surviving ${kind} row refers to it through '${refs.join(", ")}'; remove its contents or revise that reference first.`,
				};
			removed[kind] = (removed[kind] ?? 0) + 1;
		}
		next[kind] = kept;
	}
	return { manifest: next, removed };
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
		return { ok: false, detail: `scratch write failed: ${String(error)}` };
	}
	return { ok: true, removed: { root: {}, workspace: plan.removed } };
}
