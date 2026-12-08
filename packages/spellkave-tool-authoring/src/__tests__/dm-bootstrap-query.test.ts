import { bindTool } from "@spellkave/tool-contracts/runtime";
import { describe, expect, it } from "vitest";
import { type AuthorTarget, queryToolDef } from "../index.ts";

// World epoch 3: the kernel bootstrap carries no capabilities, so the DM's
// genesis vocabulary comes from authored files (the core fixture bundle).
const AFFLICT = {
	capability_id: "frontier.afflict",
	bundle_id: "core",
	actor_kind: "entity",
	display_name: "Afflict",
	description: "Apply a condition to a target.",
};

function query(kind: AuthorTarget["kind"], authored: Record<string, unknown>[] = []) {
	const target: AuthorTarget = {
		kind,
		lookup: (table: string) => (table === "capability_definitions" ? authored : []),
		resolveRef: () => false,
		applyBatch: async () => ({ ok: true }),
	};
	return bindTool(queryToolDef, {
		context: {
			workspace: { readToml: () => null, writeToml: () => "unused" },
			target,
		},
		capabilities: {},
	});
}

describe("DM act references to genesis vocabulary", () => {
	it.each([
		undefined,
		"local",
	] as const)("resolves the genesis capability authored in file targets (%s)", async (target) => {
		const result = await query("local", [AFFLICT]).execute("genesis", {
			kind: "capability_definitions",
			id: "frontier.afflict",
			...(target === undefined ? {} : { target }),
		});
		expect(result.details).toMatchObject({
			shape: "detail",
			found: true,
			row: { capability_id: "frontier.afflict" },
		});
	});
	it("finds no genesis capability when no file authors it (the bootstrap carries none)", async () => {
		const result = await query("local").execute("genesis", {
			kind: "capability_definitions",
			id: "frontier.afflict",
		});
		expect(result.details).toMatchObject({ found: false });
	});
	it("does not invent genesis rows in live reads", async () => {
		const result = await query("live").execute("live", {
			kind: "capability_definitions",
			id: "frontier.afflict",
		});
		expect(result.details).toMatchObject({ found: false });
	});
	it("keeps an explicit workspace read confined to authored rows", async () => {
		const result = await query("local").execute("workspace", {
			kind: "capability_definitions",
			id: "frontier.afflict",
			target: "workspace",
		});
		expect(result.details).toMatchObject({ found: false });
	});
});
