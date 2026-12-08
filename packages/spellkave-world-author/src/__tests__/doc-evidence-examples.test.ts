// embedded-manifest: {"category": "handwritten_toml_oracle", "rationale": "executable documentation examples use a deliberately invalid counterexample", "signatures": ["toml_version", "schema_directive", "schema_shape"]}
// Offline doc-evidence anchors for packaged authoring examples.
// End-to-end tests run outside sk-sdk.

// ci-allow(embedded-manifest-schema): documentation counterexamples - deliberately invalid TOML under test
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect } from "vitest";
import { inspectManifest } from "../inspect";
import { lintManifest } from "../lint";
import { docEvidence } from "../test/doc-evidence/evidence";
import { validateManifestToml } from "../validate";

const EXAMPLES_DIR = fileURLToPath(new URL("../../docs/examples/", import.meta.url));

function exampleToml(id: string): string {
	return readFileSync(`${EXAMPLES_DIR}${id}.toml`, "utf8");
}

// ---------------------------------------------------------------------------
// Offline anchors
// ---------------------------------------------------------------------------

describe("doc-evidence: packaged example behaviour anchors (offline)", () => {
	// -------------------------------------------------------------------
	// aoe-damage-spell.md — native anchor (existing precedent, formalized).
	// -------------------------------------------------------------------

	docEvidence(
		{
			doc: "aoe-damage-spell",
			tier: "offline",
			claim:
				"casting is action-economy-gated (the caster is an unbound NPC — no r_manipulate path from a connecting SDK session), so the damage mechanism is anchored natively: the example's ForEachActorInRadius + negative-delta ModifyResource frame write, unit-tested against the kernel's ForEachActorInRadius apply slice in the world API",
		},
		() => {
			const toml = exampleToml("aoe-damage-spell");
			expect(toml).toContain("ForEachActorInRadius");
			expect(toml).toContain("ModifyResource");
			expect(toml).toMatch(/delta_source\s*=\s*"\s*-/);
		},
	);


	docEvidence(
		{
			doc: "damage-type-routing",
			tier: "offline",
			claim:
				"casting is action-economy-gated (the caster is an unbound NPC, same as aoe-damage-spell), so the has_tag/cond damage-routing ladder is anchored natively against modify_resource.rs's wielded_item_damage_source_honors_target_slashing_resistance_and_immunity, which proves the identical immune/resist/vulnerable/normal has_tag(...)-gated cond(...) ladder actually applies at the kernel's ModifyResource apply slice",
		},
		() => {
			const toml = exampleToml("damage-type-routing");
			expect(toml).toContain(
				"let dmg = 8d6; -cond(target.has_tag('damage_immune:fire'), 0, cond(target.has_tag('damage_resist:fire'), dmg / 2, cond(target.has_tag('damage_vulnerable:fire'), dmg * 2, dmg)))",
			);
		},
	);

	// -------------------------------------------------------------------
	// weighted-int-roll-table.md — validator-diagnostic claims, reachable
	// without a live node (the wasm validator, not r_apply_world_manifest).
	// -------------------------------------------------------------------

	docEvidence(
		{
			doc: "weighted-int-roll-table",
			tier: "offline",
			claim:
				"the committed weighted-int-roll-table.toml (weights 6:3:1, non-identity) validates clean",
		},
		() => {
			const diags = validateManifestToml(exampleToml("weighted-int-roll-table"));
			expect(diags.filter((d) => d.severity === "fatal")).toEqual([]);
		},
	);

	docEvidence(
		{
			doc: "weighted-int-roll-table",
			tier: "offline",
			claim:
				"the doc's own negative case holds: an identity-mapped uniform 1..N weight-1 int table (the shape the doc says NOT to author) is rejected with MF-VAL-317 Fatal",
		},
		() => {
			const badToml = `#:schema https://spellkave.dev/schema/world-manifest-1.0.0.json
schema_version = "1.0.0"

[metadata]
bundle = "doc_evidence_bad_roll_table"
profile = "doc_evidence_bad_roll_table"

[[bundles]]
allow_flat_tags = false
author = "world-author-agent"
bundle_id = "doc_evidence_bad_roll_table"
depends_on = []
description = "Negative case for MF-VAL-317 (weighted-int-roll-table.md)."
display_name = "Doc Evidence Bad Roll Table"
tag_prefixes = []
version = "1.0.0"

[[roll_tables]]
roll_table_id = "doc_evidence_bad_roll_table/d4"
bundle_id = "doc_evidence_bad_roll_table"
display_name = "Fake d4"
result_kind = "int"

[[roll_table_entries]]
roll_table_entry_id = "doc_evidence_bad_roll_table/d4:1"
roll_table_id = "doc_evidence_bad_roll_table/d4"
authored_order = 1
weight = 1
result_ref = "1"

[[roll_table_entries]]
roll_table_entry_id = "doc_evidence_bad_roll_table/d4:2"
roll_table_id = "doc_evidence_bad_roll_table/d4"
authored_order = 2
weight = 1
result_ref = "2"

[[roll_table_entries]]
roll_table_entry_id = "doc_evidence_bad_roll_table/d4:3"
roll_table_id = "doc_evidence_bad_roll_table/d4"
authored_order = 3
weight = 1
result_ref = "3"

[[roll_table_entries]]
roll_table_entry_id = "doc_evidence_bad_roll_table/d4:4"
roll_table_id = "doc_evidence_bad_roll_table/d4"
authored_order = 4
weight = 1
result_ref = "4"
`;
			const diags = validateManifestToml(badToml);
			expect(diags.some((d) => d.code === "MF-VAL-317" && d.severity === "fatal")).toBe(true);
		},
	);

	// -------------------------------------------------------------------
	// spell-identity-minimal.md — author-time lint claim.
	// -------------------------------------------------------------------

	docEvidence(
		{
			doc: "spell-identity-minimal",
			tier: "offline",
			claim:
				"`manifest lint` reports the committed spell-identity-minimal.toml clean (zero findings) — the twin-action, tag-repetition, spell-delimiter-drift, orphan-spell-capability, and dangling-required-capability rules all pass",
		},
		() => {
			const manifest = inspectManifest(exampleToml("spell-identity-minimal")).manifest as Record<
				string,
				unknown
			>;
			expect(lintManifest(manifest)).toEqual([]);
		},
	);
});
