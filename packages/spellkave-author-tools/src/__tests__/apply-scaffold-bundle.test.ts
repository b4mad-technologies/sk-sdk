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
	it.each(["spellkave_define_capability", "spellkave_author_place"])(
		"refuses %s core scaffolding in an empty live world with a foundational recovery", async (name) => {
			const target = { ...recordingTarget([]), kind: "live" as const };
			const context: AuthorToolContext = { workspace: workspace(), target };
			await expect(tool(context, name).execute("stage", name === "spellkave_define_capability"
				? { bundle: "foundation", id: "look", actor_kind: "entity", description: "Look around" }
				: { bundle: "foundation", nodes: [{ id: "foundation/arena/room", name: "Room" }], edges: [] },
			)).rejects.toThrow(/core.*absent.*spellkave_define_bundle.*depends_on=\[\]/);
			expect(context.workspace.readToml()).toBeNull();
			expect(target.sent).toEqual([]);
			await tool(context, "spellkave_define_bundle").execute("bundle", { bundle_id: "foundation", depends_on: [] });
			const capability = await tool(context, "spellkave_define_capability").execute("cap", {
				bundle: "foundation", id: "look", actor_kind: "entity", description: "Look around",
			});
			expect(capability.details).toMatchObject({ ok: true });
			await tool(context, "spellkave_apply_manifest_delta").execute("apply", {});
			expect(target.sent).toHaveLength(1);
			expect(target.sent[0]).not.toContain('"core"');
		},
	);

	it("refuses an offline scaffold at live flush if core is absent", async () => {
		const scratch = workspace();
		await tool({ workspace: scratch }, "spellkave_define_capability").execute("cap", {
			bundle: "foundation", id: "look", actor_kind: "entity", description: "Look around",
		});
		const target = { ...recordingTarget([]), kind: "live" as const };
		await expect(tool({ workspace: scratch, target }, "spellkave_apply_manifest_delta").execute("flush", {}))
			.rejects.toThrow("depends_on=[]");
		expect(target.sent).toEqual([]);
	});

	it("keeps core defaults when core exists live", async () => {
		const target = { ...recordingTarget(["core"]), kind: "live" as const };
		const context: AuthorToolContext = { workspace: workspace(), target };
		const staged = await tool(context, "spellkave_define_capability").execute("cap", {
			bundle: "adventure", id: "look", actor_kind: "entity", description: "Look around",
		});
		expect(staged.details).toMatchObject({ ok: true });
		await tool(context, "spellkave_apply_manifest_delta").execute("apply", {});
		expect(target.sent[0]).toContain('"core"');
	});

	it("drops the verb-scaffolded header when the target already defines the bundle", async () => {
		const target = recordingTarget(["adventure"]);
		const context: AuthorToolContext = { workspace: workspace(), target };
		await tool(context, "spellkave_author_place").execute("place", {
			bundle: "adventure",
			nodes: [{ id: "cellar/stair", name: "Stair" }],
			edges: [],
		});
		const applied = await tool(context, "spellkave_apply_manifest_delta").execute("apply", {});
		expect((applied.details as { ok: boolean }).ok).toBe(true);
		expect(bundlesOf(target.sent[0])).toEqual([]);
		expect(target.sent[0]).toContain("cellar/stair");
	});

	it("keeps the scaffolded header for a bundle the target does not define yet", async () => {
		const target = recordingTarget([]);
		const context: AuthorToolContext = { workspace: workspace(), target };
		await tool(context, "spellkave_author_place").execute("place", {
			bundle: "adventure",
			nodes: [{ id: "cellar/stair", name: "Stair" }],
			edges: [],
		});
		await tool(context, "spellkave_apply_manifest_delta").execute("apply", {});
		expect(bundlesOf(target.sent[0])).toEqual(["adventure"]);
	});

	it("always sends a deliberate define_bundle row", async () => {
		const target = recordingTarget(["adventure"]);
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
