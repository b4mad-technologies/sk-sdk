// embedded-manifest: {"category":"schema_object_oracle","rationale":"Synthetic offline target for measuring validation borrowing independently of a server."}
/** Run with node --import tsx [--cpu-prof --cpu-prof-dir=/tmp] scripts/bench-author-target.ts [rows-per-kind]. */
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineResourceToolDef } from "../packages/spellkave-author-tools/src/authoring-verbs.ts";
import { createLocalAuthorTarget } from "../packages/spellkave-author-tools/src/node/authoring/local-target.ts";
import { renderSchemaManifest } from "../packages/spellkave-world-manifest/src/manifest.ts";

const size = Number(process.argv[2] ?? 2000);
const dir = mkdtempSync(join(tmpdir(), "author-target-bench-"));
const rows = (make: (i: number) => object) => Array.from({ length: size }, (_, i) => ({ bundle_id: "rules", ...make(i) }));
try {
	const manifest = {
		schema_version: "1.0.0", bundles: [{ bundle_id: "rules", display_name: "Rules", author: "bench", version: "1", depends_on: [] }],
		resource_definitions: rows(i => ({ resource_definition_id: `rules/resource-${i}`, display_name: "Resource", value_kind: "int", min_value: 0, max_value: 100, recovery_rule: "none" })),
		object_state_definitions: rows(i => ({ state_id: `rules/state-${i}`, display_name: "State", target_kind: "entity", default_visibility: "Public" })),
		capability_definitions: rows(i => ({ capability_id: `rules/capability-${i}`, display_name: "Capability", actor_kind: "Any", description: "" })),
		entity_definitions: rows(i => ({ entity_def_id: `rules/entity-${i}`, display_name: "Entity" })),
		modifier_target_definitions: rows(i => ({ target_id: `rules/target-${i}`, display_name: "Target", shape: "Numeric" })),
		modifier_templates: rows(i => ({ modifier_template_id: `rules/modifier-${i}`, display_name: "Modifier", applies_to: `rules/target-${i}`, predicate_source: "true == true", modifier_expression_source: "1" })),
	};
	writeFileSync(join(dir, "manifest.toml"), renderSchemaManifest(manifest));
	const target = createLocalAuthorTarget(dir);
	// Measure a warm target snapshot; loading it from disk is reported separately.
	let start = performance.now();
	target.lookup("bundles");
	const loadMs = performance.now() - start;
	let scratch: string | null = null;
	start = performance.now();
	const result = await defineResourceToolDef.run({ target, workspace: { readToml: () => scratch, writeToml: text => { scratch = text; return "memory"; } } }, { bundle: "rules", id: "new-resource", min_value: 0, max_value: 10 }, "benchmark");
	console.log(JSON.stringify({ rowsPerKind: size, targetRows: size * 6, loadMs, verbMs: performance.now() - start, result: result.details }));
	if (!result.details.ok) process.exitCode = 1;
} finally { rmSync(dir, { recursive: true, force: true }); }
