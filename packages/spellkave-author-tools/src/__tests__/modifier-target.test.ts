// embedded-manifest: {"category":"schema_object_oracle","rationale":"Minimal owner headers and target rows prove explicit target authoring and dependency-scoped refusal without a server."}
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import { createAuthorFacingBoundTools } from "./helpers/authoring";
import { readFileSync } from "node:fs";
import {
	inspectManifest,
	renderSchemaManifest,
	validateManifestToml,
} from "@spellkave/world-manifest";
import { describe, expect, it, vi } from "vitest";
import type { AuthorTarget } from "../index";

const bundle = (id: string, depends_on: string[] | string = []) => ({
	bundle_id: id,
	display_name: id,
	author: "test",
	version: "1",
	depends_on,
});
const definition = (owner: string, target_id = "custom/roll") => ({
	bundle_id: owner,
	target_id,
	display_name: "Roll",
	shape: "Numeric",
	roll_axis: "Actor",
});

function harness(manifest: Record<string, unknown>, target?: AuthorTarget) {
	let toml = renderSchemaManifest({ schema_version: "1.0.0", ...manifest });
	const writeToml = vi.fn((value: string) => {
		toml = value;
		return "memory";
	});
	const tools = createAuthorFacingBoundTools(
		{
			workspace: { readToml: () => toml, writeToml },
			defaultBundle: "house",
			target,
		}, authorInvocation(),
		{},
	);
	return {
		writeToml,
		read: () => inspectManifest(toml).manifest as Record<string, unknown>,
		toml: () => toml,
		execute: (name: string, params: Record<string, unknown>) => {
			const tool = tools.find((tool) => tool.name === `spellkave_${name}`);
			if (!tool) throw new Error(`Missing ${name}`);
			return tool.execute("test", params);
		},
	};
}
const condition = (applies_to = "custom/roll") => ({
	id: "penalty",
	stacking_rule: "house/stacking/single",
	remove_time_policy: "house/remove_policy/lifetime",
	modifiers: [{ id: "penalty", applies_to, modifier_expression_source: "let bonus = 1; bonus" }],
});

describe("explicit modifier targets", () => {
	it.each(["cross-party-capability-gate", "equip-gated-modifier"])(
		"validates the documented %s example with explicit targets",
		(name) => {
			const doc = readFileSync(
				new URL(`../../../spellkave-world-manifest/docs/patterns/${name}.md`, import.meta.url),
				"utf8",
			);
			const toml = doc.match(/```toml\n([\s\S]*?)```/)?.[1];
			if (toml === undefined) throw new Error(`Missing TOML in ${name}`);
			expect(validateManifestToml(toml)).toEqual([]);
		},
	);
	it("authors exact ids, replaces the same owner's row and removes omitted routing", async () => {
		const h = harness({ bundles: [bundle("house")] });
		await h.execute("define_modifier_target", {
			target_id: "ResolutionCheck",
			shape: "Numeric",
			roll_axis: "Target",
		});
		await h.execute("define_modifier_target", {
			target_id: "ResolutionCheck",
			display_name: "Ordinary mode",
			shape: "Mode",
		});
		expect(h.read().modifier_target_definitions).toEqual([
			{
				bundle_id: "house",
				target_id: "ResolutionCheck",
				display_name: "Ordinary mode",
				shape: "Mode",
				roll_axis: null,
			},
		]);
		expect(validateManifestToml(h.toml()).filter((d) => d.severity === "fatal")).toEqual([]);
	});

	it("rejects Reference routing and cross-owner workspace replacement without writing", async () => {
		const h = harness({
			bundles: [bundle("house"), bundle("other")],
			modifier_target_definitions: [definition("other")],
		});
		await expect(
			h.execute("define_modifier_target", {
				target_id: "new",
				shape: "Reference",
				roll_axis: "Actor",
			}),
		).rejects.toThrow(/Reference.*roll_axis/);
		await expect(
			h.execute("define_modifier_target", { target_id: "custom/roll", shape: "Numeric" }),
		).rejects.toThrow(/owned by bundle 'other'.*add it to depends_on or pick another id/);
		expect(h.writeToml).not.toHaveBeenCalled();
	});

	it.each(["live", "local"] as const)(
		"refuses visible %s ownership collisions on definition and rechecks at apply",
		async (kind) => {
			const rows: Record<string, Record<string, unknown>[]> = { bundles: [bundle("library")] };
			const target: AuthorTarget = {
				kind,
				lookup: (kind) => rows[kind] ?? [],
				resolveRef: () => true,
				applyBatch: vi.fn(),
			};
			const h = harness({ bundles: [bundle("house")] }, target);
			await h.execute("define_modifier_target", { target_id: "custom/roll", shape: "Numeric" });
			rows.modifier_target_definitions = [definition("library")];
			h.writeToml.mockClear();
			await expect(
				h.execute("define_modifier_target", { target_id: "custom/roll", shape: "Mode" }),
			).rejects.toThrow(/owned by bundle 'library'.*add it to depends_on or pick another id/);
			await expect(h.execute("apply_manifest_delta", {})).rejects.toThrow(
				/owned by bundle 'library'/,
			);
			await expect(h.execute("apply_manifest_delta", { toml: h.toml() })).rejects.toThrow(
				/owned by bundle 'library'/,
			);
			expect(h.writeToml).not.toHaveBeenCalled();
			expect(target.applyBatch).not.toHaveBeenCalled();
		},
	);

	it.each(["ResolutionCheck", "ActorResolutionCheck", "custom/roll"])(
		"refuses missing %s and names the explicit tool",
		async (id) => {
			const h = harness({ bundles: [bundle("house")] });
			await expect(h.execute("define_condition", condition(id))).rejects.toThrow(
				`modifier target '${id}'`,
			);
			await expect(h.execute("define_condition", condition(id))).rejects.toThrow(
				/spellkave_define_modifier_target/,
			);
			expect(h.writeToml).not.toHaveBeenCalled();
		},
	);

	it("accepts a workspace definition only through the author's dependency closure", async () => {
		for (const reachable of [true, false]) {
			const h = harness({
				bundles: [
					bundle("house", reachable ? ["bridge"] : []),
					bundle("bridge", ["library"]),
					bundle("library"),
				],
				modifier_target_definitions: [definition("library")],
			});
			if (reachable) {
				const result = await h.execute("define_condition", condition());
				expect(result.details, JSON.stringify(result.details)).toMatchObject({ ok: true });
			} else {
				await expect(h.execute("define_condition", condition())).rejects.toThrow(
					/depends_on closure/,
				);
				expect(h.writeToml).not.toHaveBeenCalled();
			}
		}
	});

	it("keeps target-only intermediate headers when the definition is in the workspace", async () => {
		const rows: Record<string, Record<string, unknown>[]> = { bundles: [bundle("bridge", ["library"])] };
		const target: AuthorTarget = { kind: "live", lookup: (kind) => rows[kind] ?? [], resolveRef: () => true, applyBatch: vi.fn() };
		const h = harness({ bundles: [bundle("house", ["bridge"]), bundle("library")], modifier_target_definitions: [definition("library")] }, target);
		const result = await h.execute("define_condition", condition());
		expect(result.details, JSON.stringify(result.details)).toMatchObject({ ok: true });
		expect((h.read().bundles as Record<string, unknown>[]).map((row) => row.bundle_id)).toEqual(["house", "library"]);
	});

	it.each(["live", "local"] as const)(
		"checks %s owner headers rather than world-wide resolveRef",
		async (kind) => {
			for (const dependency of ["library", "bridge", "outside"]) {
				const rows: Record<string, Record<string, unknown>[]> = {
					bundles: [bundle("library"), bundle("bridge", kind === "live" ? "library" : ["library"])],
					modifier_target_definitions: [definition("library")],
				};
				const target: AuthorTarget = {
					kind,
					lookup: (kind) => rows[kind] ?? [],
					resolveRef: () => true,
					applyBatch: vi.fn(),
				};
				const h = harness({ bundles: [bundle("house", [dependency])] }, target);
				if (dependency === "outside") {
					await expect(h.execute("define_condition", condition())).rejects.toThrow(
						/custom\/roll.*depends_on closure/,
					);
					expect(h.writeToml).not.toHaveBeenCalled();
				} else {
					const result = await h.execute("define_condition", condition());
					expect(result.details, JSON.stringify(result.details)).toMatchObject({ ok: true });
					expect(h.read().modifier_target_definitions ?? []).toEqual([]);
				}
				expect(target.applyBatch).not.toHaveBeenCalled();
			}
		},
	);
});

function authorInvocation() { return { host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal }; }
