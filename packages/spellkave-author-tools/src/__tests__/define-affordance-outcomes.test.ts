// embedded-manifest: {"category": "dynamic_authoring_proof", "rationale": "Movement, sense and action-with-expression outcomes are authored through define_affordance and read back from scratch."}
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import { inspectManifest, memoryWorkspace, validateManifestToml } from "@spellkave/world-manifest";
import { expect, it } from "vitest";
import { createAuthorFacingBoundTools } from "./helpers/authoring";

const TOOL = "spellkave_define_affordance";

async function session() {
	const workspace = memoryWorkspace();
	const tools = createAuthorFacingBoundTools({ workspace }, {
		host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal,
	});
	const call = async (name: string, params: object) =>
		(await tools.find((tool) => tool.name === name)!.execute(name, params)).details as Record<string, unknown>;
	expect(await call("spellkave_define_capability", { bundle: "pond", id: "swim", actor_kind: "player", description: "Swim." }))
		.toMatchObject({ ok: true });
	expect(await call("spellkave_write_rows", { bundle: "pond", kind: "niche_definitions", rows: [
		{ niche_id: "pond/current", display_name: "Current", description: "A current.", provider: "place" },
	] })).toMatchObject({ ok: true });
	// The validator refuses an outcome whose action is missing (MF-VAL-221).
	expect(await call("spellkave_write_rows", { bundle: "pond", kind: "consequence_templates", rows: [
		{ template_id: "pond/done", description: "Done.", effect_refs_csv: "", traces_json: "[]" },
	] })).toMatchObject({ ok: true });
	expect(await call("spellkave_write_rows", { bundle: "pond", kind: "action_definitions", rows: ["bask", "act"].map((id) => ({
		action_id: `pond/${id}`, display_name: id, description: id, required_capability: "pond/swim",
		resolution_mode: "Deterministic", resolution_predicate_source: "1 == 1", on_success: "pond/done",
	})) })).toMatchObject({ ok: true });
	const base = { bundle: "pond", niche_id: "pond/current", capability_id: "pond/swim" };
	const outcome = (id: string) =>
		((inspectManifest(workspace.readToml()!).manifest as Record<string, Record<string, unknown>[]>).outcome_templates ?? [])
			.find((row) => row.outcome_template_id === id);
	return { workspace, call, base, outcome };
}

it("writes a movement outcome without an action or expression", async () => {
	const { workspace, call, base, outcome } = await session();
	expect(await call(TOOL, { ...base, id: "swim", movement_descriptor: "move" }))
		.toMatchObject({ ok: true, outcome_template_id: "pond/swim/outcome" });
	const row = outcome("pond/swim/outcome")!;
	expect(row).toMatchObject({ movement_descriptor: "move", outcome_bool: true });
	expect(row.manipulation_action_id ?? "").toBe("");
	expect(row.outcome_expression_source ?? "").toBe("");
	expect(validateManifestToml(workspace.readToml()!).filter((d) => d.severity === "fatal")).toEqual([]);
});

it("writes a sense outcome with its visibility and discovery mark", async () => {
	const { call, base, outcome } = await session();
	expect(await call(TOOL, { ...base, id: "smell", sense_query_kind: "smell", sense_visibility: "local", discovery_validated: true }))
		.toMatchObject({ ok: true });
	expect(outcome("pond/smell/outcome")).toMatchObject({
		sense_query_kind: "smell", sense_visibility: "local", discovery_validated: true, outcome_bool: true,
	});
});

it("writes an action together with an outcome expression", async () => {
	const { call, base, outcome } = await session();
	expect(await call(TOOL, { ...base, id: "bask", manipulation_action_id: "pond/bask", outcome_expression_source: "1 == 1" }))
		.toMatchObject({ ok: true });
	const row = outcome("pond/bask/outcome")!;
	expect(row).toMatchObject({ manipulation_action_id: "pond/bask", outcome_expression_source: "1 == 1" });
	// The expression decides the outcome; the boolean stand-in is not set beside it.
	expect(row.outcome_bool ?? false).toBe(false);
});

it("keeps the single forms as they were", async () => {
	const { call, base, outcome } = await session();
	expect(await call(TOOL, { ...base, id: "act", manipulation_action_id: "pond/act" })).toMatchObject({ ok: true });
	expect(outcome("pond/act/outcome")).toMatchObject({ manipulation_action_id: "pond/act", outcome_bool: true });
	expect(await call(TOOL, { ...base, id: "expr", outcome_expression_source: "1 == 1" })).toMatchObject({ ok: true });
	const expr = outcome("pond/expr/outcome")!;
	expect(expr).toMatchObject({ outcome_expression_source: "1 == 1" });
	expect(expr.outcome_bool ?? false).toBe(false);
});

it("refuses an affordance that names no outcome, mixed kinds and sense fields without a sense", async () => {
	const { workspace, call, base } = await session();
	const before = workspace.readToml();
	await expect(call(TOOL, { ...base, id: "none" })).rejects.toThrow(/at least one of/);
	// A blank string is not an outcome, whichever field carries it.
	for (const field of ["movement_descriptor", "sense_query_kind", "manipulation_action_id", "outcome_expression_source"]) {
		await expect(call(TOOL, { ...base, id: "blank", [field]: " " })).rejects.toThrow(/at least one of/);
	}
	await expect(call(TOOL, { ...base, id: "mixed", movement_descriptor: "move", sense_query_kind: "smell" }))
		.rejects.toThrow(/movement_descriptor.*sense_query_kind/);
	await expect(call(TOOL, { ...base, id: "mixed", movement_descriptor: "move", manipulation_action_id: "pond/act" }))
		.rejects.toThrow(/movement_descriptor.*manipulation_action_id.*rule of this tool/);
	await expect(call(TOOL, { ...base, id: "lone", manipulation_action_id: "pond/act", discovery_validated: true }))
		.rejects.toThrow(/sense_query_kind/);
	expect(workspace.readToml()).toBe(before);
});

it("stores an expression beside a movement and drops a blank field beside a real one", async () => {
	const { call, base, outcome } = await session();
	expect(await call(TOOL, { ...base, id: "swim", movement_descriptor: "move", outcome_expression_source: "1 == 1", manipulation_action_id: "" }))
		.toMatchObject({ ok: true });
	const row = outcome("pond/swim/outcome")!;
	expect(row).toMatchObject({ movement_descriptor: "move", outcome_expression_source: "1 == 1" });
	expect(row.manipulation_action_id ?? "").toBe("");
	expect(row.outcome_bool ?? false).toBe(false);
});
