// embedded-manifest: {"category": "production_manifest_constructor", "rationale": "The owner comparison wraps public resource rows in a schema manifest for the Rust live diff."}
import {
	classifyAndBuildDelta,
	INSTANCE_ROW_KINDS,
	liveManifestRowIdentities,
	manifestRowIdentities,
	type ApplysetDiffInput,
	type ApplysetDiffOutput,
} from "@spellkave/world-manifest/tooling";
import { resolveAuthorTarget } from "./author-target";
import type { AuthorToolContext } from "./authoring";

type Row = { kind: string; key: string };
export const rowName = (row: Row) => row.kind + ":" + row.key;

// The schema's actor export closure, plus mutable manifest rows outside that
// closure. The clock and seat tables themselves are not manifest inputs.
const stateKinds = new Set<string>([
	...INSTANCE_ROW_KINDS,
	"actor_identities",
	"role_bindings",
	"entity_resource_bound",
	"target_conditions",
	"spatial_environment_state",
	"turn_scheduler",
	"autonomy_jobs",
	"place_node_traces",
	"location_traces",
]);

async function digest(value: unknown): Promise<string> {
	const bytes = new TextEncoder().encode(JSON.stringify(value));
	const hash = await crypto.subtle.digest("SHA-256", bytes);
	return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function ownerComparison(context: AuthorToolContext, bundles: string[]) {
	const port = context.applyset!;
	const live: NonNullable<ApplysetDiffInput["live"]> = [];
	const not_exported: NonNullable<ApplysetDiffInput["not_exported"]> = [];
	const resources = new Set<string>();
	for (const bundle_id of bundles) {
		try {
			if (!port.readOwnerExport) throw new Error("reader_unavailable");
			const manifest_json = await port.readOwnerExport(bundle_id);
			liveManifestRowIdentities(manifest_json);
			live.push({ bundle_id, manifest_json });
		} catch {
			not_exported.push({ bundle_id, reason: "reader_unavailable" });
			continue;
		}
		// r_export_manifest omits resources. The owner port also subscribes to
		// the public resource catalog. Use the same mapping as live query.
		try {
			const target = resolveAuthorTarget(context.target);
			const rows =
				target?.kind === "live" && target.readRows?.("resource_definitions", { bundle: bundle_id });
			if (!rows) continue;
			const manifest_json = JSON.stringify({ schema_version: "1.0.0", resource_definitions: rows });
			liveManifestRowIdentities(manifest_json);
			live.push({ bundle_id, manifest_json });
			resources.add(bundle_id);
		} catch {
			// Leave Rust's coverage gap intact.
		}
	}
	return { live, not_exported, resources };
}

export async function ownerPlan(
	input: ApplysetDiffInput,
	out: ApplysetDiffOutput,
	resources: Set<string>,
	world: string | undefined,
	overwriteState: boolean,
) {
	// Ask Rust to compare even rows that have no applyset history. The
	// previous applyset is still used for generation and conflict checks.
	const observed = classifyAndBuildDelta({ ...input, memory: null, prune: false });
	const gaps = new Map(observed.not_checked.map((row) => [rowName(row), row]));
	const values = new Map(observed.values.map((row) => [rowName(row), row]));
	const wanted = new Set<string>();
	const preserved = new Set<string>();
	const rows = observed.rows.map((row) => {
		const name = rowName(row);
		const value = values.get(name);
		if (row.kind === "resource_definitions" && resources.has(row.bundle_id ?? "")) gaps.delete(name);
		// Do not claim a match for a position that only the publisher can verify.
		if (row.live === "drift" && !value)
			gaps.set(name, { kind: row.kind, key: row.key, reason: "missing comparison values" });
		const change = gaps.has(name)
			? "unknown"
			: row.live === "same"
				? "unchanged"
				: row.live === "drift"
					? "update"
					: "create";
		const state = stateKinds.has(row.kind) && change !== "create";
		if (state && !overwriteState) preserved.add(name);
		else if (change !== "unchanged") wanted.add(name);
		return {
			kind: row.kind,
			key: row.key,
			part: row.part,
			class: change,
			state,
			preserved: preserved.has(name),
			...(value && change === "update"
				? { before: JSON.parse(value.live), after: JSON.parse(value.file) }
				: {}),
		};
	});
	const counts = { create: 0, update: 0, unchanged: 0, unknown: 0 };
	for (const row of rows) counts[row.class as keyof typeof counts]++;
	out.not_checked = [...gaps.values()];
	out.conflicts = out.conflicts.filter((row) => wanted.has(rowName(row)));
	out.values = observed.values.filter((row) => wanted.has(rowName(row)) && !gaps.has(rowName(row)));
	out.placement_server_decides = out.placement_server_decides.filter((row) => wanted.has(rowName(row)));
	// Render only selected changes with Rust's storage identities and renderer.
	// Retain the real previous entry for skipped rows. Never record the file's
	// initial values as applied when the world kept its played state.
	const prior = input.memory?.parts ?? [];
	const skipped = observed.parts.map((part) => ({
		path: part.path,
		entries: part.entries.filter((row) => !wanted.has(rowName(row))),
	}));
	const delta = classifyAndBuildDelta({
		...input,
		live: [],
		prune: false,
		memory: {
			root_path: out.root_path,
			base_state: "known",
			generation: out.generation,
			parts: skipped,
		},
	});
	const paths = new Set([...prior, ...delta.parts].map((part) => part.path));
	out.parts = [];
	for (const path of paths) {
		const old = prior.find((part) => part.path === path)?.entries ?? [];
		const next = delta.parts.find((part) => part.path === path)?.entries ?? [];
		const kept = old.filter((row) => !wanted.has(rowName(row)));
		const changes = next.filter((row) => wanted.has(rowName(row)));
		if (changes.length || kept.length !== old.length)
			out.parts.push({ path, entries: [...kept, ...changes] });
	}
	out.delta_toml = delta.delta_toml;
	const emitted = manifestRowIdentities(out.delta_toml, true);
	if (
		emitted.untrackable.length ||
		emitted.rows.some((row) => !wanted.has(rowName(row))) ||
		new Set(emitted.rows.map(rowName)).size !== wanted.size
	)
		throw new Error("owner delta does not match the reviewed rows");
	out.send = wanted.size > 0;
	const evidence = input.live
		?.flatMap((item) => liveManifestRowIdentities(item.manifest_json).rows)
		.sort((a, b) => rowName(a).localeCompare(rowName(b)));
	const request = await digest([
		world,
		input.applying_identity,
		input.root_path,
		input.root,
		input.files,
		input.dependencies,
		overwriteState,
		input.prune,
	]);
	const preview = await digest([request, out.generation, input.memory?.root_path, evidence, rows]);
	return {
		wanted,
		request,
		report: {
			rows,
			counts,
			preview,
			differences: out.send,
			preserved_state: rows.filter((row) => preserved.has(rowName(row))),
		},
	};
}
