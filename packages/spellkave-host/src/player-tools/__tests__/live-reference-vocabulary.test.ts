// embedded-manifest: {"category":"schema_object_oracle","rationale":"Live adapter rows prove trace and combat-grid vocabulary reaches the author validator with current manifest field names."}
import { createAuthorFacingBoundTools } from "@spellkave/author-tools";
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import { inspectManifest, renderSchemaManifest, validateManifestToml } from "@spellkave/world-manifest";
import { describe, expect, it } from "vitest";
import { createLiveAuthorTarget } from "../../authoring";

function targetFor(rows: Record<string, Record<string, unknown>[]>) {
	return createLiveAuthorTarget({ db: Object.fromEntries(Object.entries(rows).map(([table, rows]) => [table, { iter: () => rows }])) });
}

describe("live reference vocabulary projection", () => {
	it("projects every trace definition field, preserving large optional ticks and enum roles", () => {
		const target = targetFor({ trace_kind_definition: [{
			kindId: "garden/mark", bundleId: "garden", locationKinds: "place_node", description: "Mark",
			schemaJson: "{}", perceptibleForTicks: 1n << 60n, kernelRole: { tag: "Departure" },
		}] });
		expect(target.lookup("trace_kind_definitions")).toEqual([{
			kind_id: "garden/mark", bundle_id: "garden", location_kinds: "place_node", description: "Mark",
			schema_json: "{}", perceptible_for_ticks: "1152921504606846976", kernel_role: "Departure",
		}]);
		expect(target.resolveRef("trace_kind_definitions", "garden/mark")).toBe(true);
	});

	it("renders current combat-grid fields rather than the retired cell_size field", () => {
		const target = targetFor({ combat_grid_blueprint: [{
			blueprintId: "rules/grid", bundleId: "rules", width: 2, height: 2, topology: "Square",
			cellSizeM: 1.5, cellShapeId: "rules/cube", distanceMetricId: "rules/metric",
			elevationComponentId: "rules/elevation", acceptsStackedOccupancy: true,
			edgeAffordanceTemplateId: "rules/step", edgeAffordanceBindingsJson: "{}", edgeOverridesJson: "[]",
		}] });
		const rows = target.lookup("combat_grid_blueprints");
		expect(rows).toMatchObject([{ cell_size_m: 1.5, cell_shape_id: "rules/cube", distance_metric_id: "rules/metric", elevation_component_id: "rules/elevation", accepts_stacked_occupancy: true }]);
		expect(rows[0]).not.toHaveProperty("cell_size");
		expect(() => renderSchemaManifest({ schema_version: "1.0.0", combat_grid_blueprints: rows })).not.toThrow();
	});

	it("projects source catalogs, port enums and frame-write JSON without compiled columns", () => {
		const target = targetFor({
			entity_port_definition: [{ bundleId: "rules", entityDefId: "rules/machine", slotId: "rules/out", direction: { tag: "Out" } }],
			consequence_template_frame_write: [{ key: "rules/c:0", templateId: "rules/c", ordinal: 0, frameWriteJson: '{"OpenSession":{"session_def_id":"rules/session"}}' }],
			roll_table_entry: [{ rollTableId: "rules/table", rollTableEntryId: "rules/entry", authoredOrder: 0, weight: 1, resultRef: "rules/outcome" }],
		});
		expect(target.lookup("entity_port_definitions")).toEqual([{ bundle_id: "rules", entity_def_id: "rules/machine", slot_id: "rules/out", direction: "out" }]);
		expect(target.lookup("consequence_frame_writes")).toEqual([{ template_id: "rules/c", ordinal: 0, frame_write: { OpenSession: { session_def_id: "rules/session" } } }]);
		expect(target.lookup("roll_table_entries")).toMatchObject([{ roll_table_entry_id: "rules/entry", result_ref: "rules/outcome" }]);
	});

	it("defines a trace, applies it, then authors the first-place mark action in fresh scratch", async () => {
		const rows: Record<string, Record<string, unknown>[]> = {
			resource_definition: [], object_state_definition: [], tag_value_definition: [], entity_definition: [],
			dsl_macro_definition: [], modifier_target_definition: [], equipment_slot_definition: [],
			mod_bundle: [{ bundleId: "garden", displayName: "Garden", author: "test", version: "1", dependsOn: "" }],
			capability_definition: [{ bundleId: "garden", capabilityId: "garden/walk", displayName: "Walk", actorKind: "entity", defaultVisibility: { tag: "Public" }, description: "" }],
			trace_kind_definition: [], action_definition: [], affordance_template: [], consequence_template: [], outcome_template: [],
		};
		const target = targetFor(rows);
		let scratch: string | null = null;
		const tools = createAuthorFacingBoundTools({ target, workspace: { readToml: () => scratch, writeToml: next => ((scratch = next), "scratch") } }, {
			host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal,
		});
		const call = async (name: string, params: object) => await tools.find(tool => tool.name === name)!.execute(name, params as never) as { details: { ok: boolean; diagnostics?: unknown[] } };
		expect((await call("spellkave_define_trace_kind", { bundle: "garden", id: "mark", location_kinds: "place_node" })).details).toMatchObject({ ok: true });
		rows.trace_kind_definition!.push(...inspectManifest(scratch!).manifest.trace_kind_definitions as Record<string, unknown>[]);
		scratch = null;
		expect((await call("spellkave_define_action_verb", {
			bundle: "garden", id: "mark", niche_id: "garden/path", required_capability: "garden/walk", display_name: "Leave a mark", cost_time_ms: 100,
			consequence: { frame_writes: [{ Inscribe: { kind: "garden/mark", location_kind: "binding", location_ref: "TargetSpatialRef", payload_json: "{}" } }] },
		})).details).toMatchObject({ ok: true, diagnostics: [] });
		expect(inspectManifest(scratch!).manifest.trace_kind_definitions ?? []).toEqual([]);
		expect(validateManifestToml(scratch!).some(d => d.code === "MF-VAL-417")).toBe(true);
	});
});
