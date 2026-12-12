// embedded-manifest: {"category":"schema_object_oracle","rationale":"Large synthetic catalogs prove that scratch validation receives only reachable reference rows."}
import { afterEach, expect, it, vi } from "vitest";
import { inspectManifest, validateManifestToml } from "@spellkave/world-manifest/tooling";
import type { AuthorTarget } from "../author-target";
import { validateScratchAgainstTarget } from "../authoring-verbs";

vi.mock("@spellkave/world-manifest/tooling", async importOriginal => {
	const actual = await importOriginal<typeof import("@spellkave/world-manifest/tooling")>();
	return { ...actual, validateManifestToml: vi.fn(actual.validateManifestToml) };
});
afterEach(() => vi.mocked(validateManifestToml).mockClear());

const header = (bundle_id: string, depends_on: string[] = []) => ({ bundle_id, depends_on, display_name: bundle_id, author: "test", version: "1" });

it("validates a bounded reference closure and looks up each target kind once per call", () => {
	const targetRows: Record<string, Record<string, unknown>[]> = {
		bundles: [header("rules")],
		resource_definitions: [], object_state_definitions: [], entity_definitions: [],
		modifier_target_definitions: [], modifier_templates: [],
	};
	for (let i = 0; i < 2000; i++) {
		targetRows.resource_definitions!.push({ bundle_id: "rules", resource_definition_id: `rules/resource-${i}`, display_name: "Resource", value_kind: "int", min_value: 0, max_value: 10, recovery_rule: "none" });
		targetRows.object_state_definitions!.push({ bundle_id: "rules", state_id: `rules/state-${i}`, display_name: "State", target_kind: "entity", default_visibility: "Public" });
		targetRows.entity_definitions!.push({ bundle_id: "rules", entity_def_id: `rules/entity-${i}`, display_name: "Entity", on_equip_consequence_id: "rules/unrelated-broken-reference" });
		targetRows.modifier_target_definitions!.push({ bundle_id: "rules", target_id: `rules/target-${i}`, display_name: "Target", shape: "Numeric" });
		targetRows.modifier_templates!.push({ bundle_id: "rules", modifier_template_id: `rules/modifier-${i}`, display_name: "Modifier", applies_to: `rules/target-${i}`, predicate_source: "true == true", modifier_expression_source: "1" });
	}
	// Reach three reference rows; unrelated entity definitions must never reach
	// the validator (even their already admitted secondary references).
	targetRows.entity_definitions![0] = { bundle_id: "rules", entity_def_id: "rules/entity-0", display_name: "Item" };
	const lookup = vi.fn((kind: string) => targetRows[kind] ?? []);
	const target: AuthorTarget = { kind: "local", lookup, resolveRef: () => true, applyBatch: async () => ({ ok: true }) };
	const scratch = { schema_version: "1.0.0", bundles: [header("adventure", ["rules"])], entity_definition_equip_modifier: [{ bundle_id: "adventure", entity_def_id: "rules/entity-0", modifier_template_id: "rules/modifier-0" }] };
	const validate = () => {
		expect(validateScratchAgainstTarget(scratch, target).filter(d => d.severity === "fatal")).toEqual([]);
		expect(validateManifestToml).toHaveBeenCalledTimes(1);
		const validated = inspectManifest(vi.mocked(validateManifestToml).mock.calls[0]![0]).manifest;
		expect(validated.entity_definitions).toHaveLength(1);
		expect(validated.modifier_templates).toHaveLength(1);
		expect(validated.modifier_target_definitions).toHaveLength(1);
		expect(validated.resource_definitions ?? []).toHaveLength(0);
		expect(validated.object_state_definitions ?? []).toHaveLength(0);
		const counts = new Map<string, number>();
		for (const [kind] of lookup.mock.calls) counts.set(kind, (counts.get(kind) ?? 0) + 1);
		expect([...counts.values()].every(count => count === 1)).toBe(true);
	};
	validate();
	// A later call must see changed target facts, rather than a cross-call cache.
	vi.mocked(validateManifestToml).mockClear();
	lookup.mockClear();
	targetRows.modifier_templates![0] = { ...targetRows.modifier_templates![0], applies_to: "rules/target-1" };
	validate();
	const second = inspectManifest(vi.mocked(validateManifestToml).mock.calls[0]![0]).manifest;
	expect((second.modifier_target_definitions as Record<string, unknown>[])[0]!.target_id).toBe("rules/target-1");
});
