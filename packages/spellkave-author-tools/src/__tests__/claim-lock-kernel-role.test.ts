// embedded-manifest: {"category": "dynamic_authoring_proof", "rationale": "A claim lock condition and a Departure trace kind are authored through their define tools and read back from scratch."}
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import { inspectManifest, memoryWorkspace } from "@spellkave/world-manifest";
import { expect, it } from "vitest";
import { createAuthorFacingBoundTools } from "./helpers/authoring";

function session() {
	const workspace = memoryWorkspace();
	const tools = createAuthorFacingBoundTools({ workspace }, {
		host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal,
	});
	const call = async (name: string, params: object) =>
		(await tools.find((tool) => tool.name === name)!.execute(name, params)).details as {
			ok: boolean; diagnostics?: { code: string; severity: string }[]; [field: string]: unknown;
		};
	const rows = (kind: string) =>
		workspace.readToml() === null
			? []
			: ((inspectManifest(workspace.readToml()!).manifest as Record<string, Record<string, unknown>[]>)[kind] ?? []);
	return { workspace, call, rows };
}

const VOCABULARY = {
	stacking: { id: "pond/single", stack_count_outcome_source: "1", expires_at_tick_outcome_source: "-1" },
	remove_policy: { id: "pond/independent", remove_predicate_source: "false" },
};
const condition = (id: string, extra: object = {}) => ({
	bundle: "pond", id, gate_predicate_source: "1 == 1", ...VOCABULARY, ...extra,
});
const fatal = (result: { diagnostics?: { code: string; severity: string }[] }) =>
	(result.diagnostics ?? []).filter((d) => d.severity === "fatal").map((d) => d.code);

it("marks a condition as the claim lock only when asked", async () => {
	const { call, rows } = session();
	expect(await call("spellkave_define_condition", condition("stunned"))).toMatchObject({ ok: true });
	const ordinary = { ...rows("condition_definitions")[0] };
	expect(ordinary.claim_lock ?? false).toBe(false);

	expect(await call("spellkave_define_condition", condition("claimed", { claim_lock: true })))
		.toMatchObject({ ok: true, condition_definition_id: "pond/claimed" });
	const byId = (id: string) => rows("condition_definitions").find((row) => row.condition_definition_id === id);
	expect(byId("pond/claimed")).toMatchObject({ claim_lock: true });
	// The ordinary condition is the row it was before the claim lock existed.
	expect(byId("pond/stunned")).toEqual(ordinary);

	// claim_lock false is the ordinary condition again.
	expect(await call("spellkave_define_condition", condition("stunned", { claim_lock: false }))).toMatchObject({ ok: true });
	expect(byId("pond/stunned")).toEqual(ordinary);
});

it("leaves a second claim lock to the validator", async () => {
	const { call, rows } = session();
	expect(await call("spellkave_define_condition", condition("claimed", { claim_lock: true }))).toMatchObject({ ok: true });
	const second = await call("spellkave_define_condition", condition("held", { claim_lock: true }));
	expect(second.ok).toBe(false);
	expect(fatal(second).length).toBeGreaterThan(0);
	expect(rows("condition_definitions").map((row) => row.condition_definition_id)).toEqual(["pond/claimed"]);
});

it("writes a Departure trace kind that fades after two ticks", async () => {
	const { call, rows } = session();
	expect(await call("spellkave_define_trace_kind", {
		bundle: "pond", id: "trail", description: "A ribbon of dissolved chemicals hangs in the water.",
		kernel_role: "Departure", perceptible_for_ticks: 2,
	})).toMatchObject({ ok: true, kind_id: "pond/trail" });
	expect(rows("trace_kind_definitions")).toMatchObject([{
		kind_id: "pond/trail", bundle_id: "pond", kernel_role: "Departure", location_kinds: "place_node", perceptible_for_ticks: 2,
	}]);

	// An ordinary kind names no role.
	expect(await call("spellkave_define_trace_kind", { bundle: "pond", id: "mark" })).toMatchObject({ ok: true });
	const mark = rows("trace_kind_definitions").find((row) => row.kind_id === "pond/mark")!;
	expect(mark.kernel_role ?? "").toBe("");
});

it("leaves an unknown role and a second kind of one role to the validator", async () => {
	const { call, rows } = session();
	const unknown = await call("spellkave_define_trace_kind", { bundle: "pond", id: "odd", kernel_role: "Arrival" });
	expect(unknown.ok).toBe(false);
	expect(fatal(unknown)).toContain("MF-VAL-396");
	expect(await call("spellkave_define_trace_kind", { bundle: "pond", id: "trail", kernel_role: "Departure" })).toMatchObject({ ok: true });
	const second = await call("spellkave_define_trace_kind", { bundle: "pond", id: "wake", kernel_role: "Departure" });
	expect(second.ok).toBe(false);
	expect(fatal(second)).toContain("MF-VAL-396");
	expect(rows("trace_kind_definitions").map((row) => row.kind_id)).toEqual(["pond/trail"]);
});
