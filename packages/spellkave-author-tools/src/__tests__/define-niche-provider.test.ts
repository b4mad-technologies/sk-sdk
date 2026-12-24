// embedded-manifest: {"category": "dynamic_authoring_proof", "rationale": "Actor, entity and place niches are authored through define_niche and their provider is read back from scratch."}
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import { inspectManifest, memoryWorkspace } from "@spellkave/world-manifest";
import { expect, it } from "vitest";
import { createAuthorFacingBoundTools } from "./helpers/authoring";

const TOOL = "spellkave_define_niche";

function session() {
	const workspace = memoryWorkspace();
	const tools = createAuthorFacingBoundTools({ workspace }, {
		host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal,
	});
	const call = async (params: object) =>
		(await tools.find((tool) => tool.name === TOOL)!.execute(TOOL, params)).details as Record<string, unknown>;
	const rows = (kind: string) =>
		((inspectManifest(workspace.readToml()!).manifest as Record<string, Record<string, unknown>[]>)[kind] ?? []);
	return { workspace, call, rows };
}

it("writes an actor niche and an entity niche without attachments", async () => {
	const { call, rows } = session();
	expect(await call({ bundle: "pond", id: "self", description: "The cell itself.", provider: "actor" }))
		.toMatchObject({ ok: true, niche_id: "pond/self", provider: "actor" });
	expect(await call({
		bundle: "pond", id: "particle", description: "A food particle.", provider: "entity",
		predicate_source: "target.has_niche('pond/particle')",
	})).toMatchObject({ ok: true, niche_id: "pond/particle", provider: "entity" });
	expect(rows("niche_definitions").map((row) => [row.niche_id, row.provider])).toEqual([
		["pond/self", "actor"],
		["pond/particle", "entity"],
	]);
	expect(rows("spatial_niche_attachments")).toEqual([]);
});

it("keeps provider place when none is given", async () => {
	const { call, rows } = session();
	expect(await call({ bundle: "pond", id: "current", description: "A current." }))
		.toMatchObject({ ok: true, provider: "place" });
	expect(rows("niche_definitions")).toMatchObject([{ niche_id: "pond/current", provider: "place" }]);
});

it("refuses an unknown provider", async () => {
	const { workspace, call } = session();
	// The parameter schema lists the three values, so the call is refused as invalid arguments.
	for (const provider of ["weather", "", "Place", "place "]) {
		await expect(call({ bundle: "pond", id: "odd", description: "Odd.", provider }))
			.rejects.toThrow(/Invalid arguments for 'spellkave_define_niche'/);
	}
	expect(workspace.readToml()).toBeNull();
});
