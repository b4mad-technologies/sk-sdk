import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { LINT_RULES, inspectManifest, lintManifest } from "../index";

function fixture(): Record<string, unknown> {
	return inspectManifest(readFileSync(new URL("./fixtures/movement-lint.toml", import.meta.url), "utf8")).manifest;
}

function movementFindings(manifest: Record<string, unknown>) {
	return lintManifest(manifest).filter((finding) => finding.rule.startsWith("movement-"));
}

describe("offline movement authoring lint", () => {
	it("accepts a wildcard-edge attachment from another bundle in the closure", () => {
		expect(movementFindings(fixture())).toEqual([]);
	});

	it.each([undefined, "", "traverse_edge", "Move", "move "])(
		"warns when the movement outcome descriptor is %s",
		(descriptor) => {
			const manifest = fixture();
			manifest.outcome_templates = [{ outcome_template_id: "rules/moved", movement_descriptor: descriptor }];
			expect(movementFindings(manifest)).toEqual([
				expect.objectContaining({ rule: "movement-outcome-descriptor", severity: "warning", id: "rules/step", bundleId: "rules" }),
			]);
		},
	);

	it("warns for an outcome outside the supplied closure", () => {
		const manifest = fixture();
		delete manifest.outcome_templates;
		expect(movementFindings(manifest).map((finding) => finding.rule)).toEqual(["movement-outcome-descriptor"]);
	});

	it.each([
		{ attachments: [] },
		{ attachments: [{ niche_id: "rules/passable", place_node_id: "scene/start" }] },
		{ attachments: [{ niche_id: "rules/passable", place_edge_id: null }] },
		{ attachments: [{ niche_id: "other/passable", place_edge_id: 0 }] },
	])("warns when no matching edge attachment exists: %j", ({ attachments }) => {
		const manifest = fixture();
		manifest.spatial_niche_attachments = attachments;
		expect(movementFindings(manifest).map((finding) => finding.rule)).toEqual(["movement-edge-attachment"]);
	});

	it("accepts a per-edge attachment and explicit edge traversal consumer", () => {
		const manifest = fixture();
		delete manifest.movement_defaults;
		manifest.place_edge_affordance = [{ edge_key: "scene/path", affordance_template_id: "rules/step" }];
		manifest.spatial_niche_attachments = [{ niche_id: "rules/passable", place_edge_id: 42 }];
		expect(movementFindings(manifest)).toEqual([]);
	});

	it.each(["actor.status('rules/ready') == true", 'actor . status ("rules/ready") == false'])(
		"warns for a movement condition read: %s", (predicate) => {
			const manifest = fixture();
			const template = (manifest.affordance_templates as Record<string, unknown>[])[0]!;
			template.predicate_source = predicate;
			expect(movementFindings(manifest)).toEqual([
				expect.objectContaining({ rule: "movement-actor-status", severity: "warning", bundleId: "rules" }),
			]);
		},
	);

	it("leaves manipulate-only condition predicates alone and ignores quoted status text", () => {
		const manifest = fixture();
		const template = (manifest.affordance_templates as Record<string, unknown>[])[0]!;
		template.predicate_source = `actor.has_capability("actor.status('ready')")`;
		expect(movementFindings(manifest)).toEqual([]);
		template.predicate_source = "actor.status('rules/ready') == true";
		delete manifest.movement_defaults;
		expect(movementFindings(manifest)).toEqual([]);
	});

	it("emits independent registered warnings in deterministic order", () => {
		const manifest = fixture();
		delete manifest.outcome_templates;
		delete manifest.spatial_niche_attachments;
		(manifest.affordance_templates as Record<string, unknown>[])[0]!.predicate_source = "actor.status('rules/ready') == true";
		const findings = movementFindings(manifest);
		expect(findings.map((finding) => finding.rule)).toEqual([
			"movement-actor-status", "movement-edge-attachment", "movement-outcome-descriptor",
		]);
		for (const finding of findings) expect(LINT_RULES).toContain(finding.rule);
	});
});
