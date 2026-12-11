import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import { createAuthorFacingBoundTools } from "./helpers/authoring";
import { inspectManifest } from "@spellkave/world-manifest";
import { describe, expect, it } from "vitest";
import type { AuthorTarget } from "../author-target";
import {
	type AuthorToolContext,
	type AuthorWorkspace,
} from "../authoring";

function workspace(): AuthorWorkspace {
	let toml: string | null = null;
	return {
		readToml: () => toml,
		writeToml: (next) => {
			toml = next;
			return "/scratch/apply-scaffold-bundle";
		},
	};
}

function tool(context: AuthorToolContext, name: string) {
	const found = createAuthorFacingBoundTools(context, authorInvocation()).find((candidate) => candidate.name === name);
	if (found === undefined) throw new Error(`missing ${name}`);
	return found;
}

/** A target that records each flushed delta and already defines `existing`. */
function recordingTarget(existing: string[]): AuthorTarget & { sent: string[] } {
	const sent: string[] = [];
	return {
		kind: "local",
		sent,
		resolveRef: (rowKind, id) => rowKind === "bundles" && existing.includes(id),
		lookup: () => [],
		applyBatch: async (toml) => {
			sent.push(toml);
			return { ok: true };
		},
	};
}

const bundlesOf = (toml: string | undefined) =>
	(
		(inspectManifest(toml ?? "").manifest as { bundles?: { bundle_id: string }[] }).bundles ?? []
	).map((row) => row.bundle_id);

describe("apply_manifest_delta keeps the target's own bundle row (sk-jay0.3.26.16)", () => {
	it.each([[[]], [["legacy"]]])("scaffolds without dependencies in a live world containing %j", async (existing) => {
		const target = { ...recordingTarget(existing), kind: "live" as const };
		const context: AuthorToolContext = { workspace: workspace(), target };
		const staged = await tool(context, "spellkave_define_capability").execute("cap", {
			bundle: "adventure", id: "look", actor_kind: "entity", description: "Look around",
		});
		expect(staged.details).toMatchObject({ ok: true });
		await tool(context, "spellkave_apply_manifest_delta").execute("apply", {});
		expect(inspectManifest(target.sent[0]!).manifest).toMatchObject({ bundles: [{ depends_on: [] }] });
		expect(target.sent[0]).not.toContain("core/");
	});

	it.each(["core", "terrain"])("refuses an unavailable declared dependency '%s' before live apply", async dependency => {
		const scratch = workspace();
		await tool({ workspace: scratch }, "spellkave_define_bundle").execute("bundle", { bundle_id: "adventure", depends_on: [dependency] });
		const target = { ...recordingTarget([]), kind: "live" as const };
		await expect(tool({ workspace: scratch, target }, "spellkave_apply_manifest_delta").execute("flush", {}))
			.rejects.toThrow(`depends on bundle '${dependency}', which is absent`);
		expect(target.sent).toEqual([]);
	});

	it("checks an existing bundle's real dependencies when dropping its scaffold", async () => {
		const target = { ...recordingTarget(["adventure"]), kind: "live" as const,
			lookup: (kind: string) => kind === "bundles" ? [{ bundle_id: "adventure", display_name: "Adventure", author: "test", version: "1", depends_on: ["terrain"] }] : [],
		};
		const context = { workspace: workspace(), target };
		await tool(context, "spellkave_define_capability").execute("cap", { bundle: "adventure", id: "look", actor_kind: "entity", description: "Look around" });
		await expect(tool(context, "spellkave_apply_manifest_delta").execute("apply", {})).rejects.toThrow("depends on bundle 'terrain'");
		expect(target.sent).toEqual([]);
	});

	it("accepts a dependency supplied in the same delta", async () => {
		const target = { ...recordingTarget([]), kind: "live" as const };
		const context = { workspace: workspace(), target };
		await tool(context, "spellkave_define_bundle").execute("dep", { bundle_id: "terrain", depends_on: [] });
		await tool(context, "spellkave_define_bundle").execute("bundle", { bundle_id: "adventure", depends_on: ["terrain"] });
		await tool(context, "spellkave_apply_manifest_delta").execute("apply", {});
		expect(target.sent).toHaveLength(1);
	});

	it("drops the verb-scaffolded header when the target already defines the bundle", async () => {
		const target = recordingTarget(["adventure"]);
		const context: AuthorToolContext = { workspace: workspace(), target };
		await tool(context, "spellkave_define_capability").execute("place", {
			bundle: "adventure", id: "look", actor_kind: "entity", description: "Look around",
		});
		const applied = await tool(context, "spellkave_apply_manifest_delta").execute("apply", {});
		expect((applied.details as { ok: boolean }).ok).toBe(true);
		expect(bundlesOf(target.sent[0])).toEqual([]);
		expect(target.sent[0]).toContain("adventure/look");
	});

	it("keeps the scaffolded header for a bundle the target does not define yet", async () => {
		const target = recordingTarget([]);
		const context: AuthorToolContext = { workspace: workspace(), target };
		await tool(context, "spellkave_define_capability").execute("place", {
			bundle: "adventure", id: "look", actor_kind: "entity", description: "Look around",
		});
		await tool(context, "spellkave_apply_manifest_delta").execute("apply", {});
		expect(bundlesOf(target.sent[0])).toEqual(["adventure"]);
	});

	it("always sends a deliberate define_bundle row", async () => {
		const target = recordingTarget(["adventure", "srd"]);
		const context: AuthorToolContext = { workspace: workspace(), target };
		await tool(context, "spellkave_define_bundle").execute("bundle", {
			bundle_id: "adventure",
			depends_on: ["srd"],
		});
		await tool(context, "spellkave_apply_manifest_delta").execute("apply", {});
		expect(bundlesOf(target.sent[0])).toEqual(["adventure"]);
	});
});

function authorInvocation() { return { host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal }; }
