// What the contract texts of the action-chain tools (spellkave_define_capability,
// _consequence, _action, _affordance, _action_verb) state about refusals, defaults and
// re-runs, checked on the rows the bound tools write. Offline: in-memory workspace.
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import { inspectManifest } from "@spellkave/world-manifest";
import { describe, expect, it } from "vitest";
import { AuthorTargetUnreadableError } from "../author-target";
import type { AuthorToolContext } from "../authoring";
import { createAuthorFacingBoundTools } from "./helpers/authoring";

const invocation = () => ({ host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal });

type Details = { ok?: boolean; rows_added?: number; rows_replaced?: number; diagnostics?: { code: string; severity: string; param?: string }[] };

function setup(target?: AuthorToolContext["target"]) {
	let toml: string | null = null;
	const workspace: AuthorToolContext["workspace"] = { readToml: () => toml, writeToml: (next) => { toml = next; return "<memory>"; } };
	const tools = createAuthorFacingBoundTools({ workspace, ...(target ? { target } : {}) }, invocation());
	const call = async (name: string, args: object) =>
		(await tools.find((tool) => tool.name === name)!.execute(`call-${name}`, args as never)).details as Details;
	const rows = (kind: string) => ((inspectManifest(toml ?? "").manifest as Record<string, unknown>)[kind] ?? []) as Record<string, unknown>[];
	const codes = (details: Details) => (details.diagnostics ?? []).map((d) => `${d.severity}:${d.code}:${d.param ?? ""}`);
	return { call, rows, codes };
}

const capability = { bundle: "w", id: "trigger/plate", actor_kind: "entity", description: "Can trip the plate." };
const action = { bundle: "w", required_capability: "w/trigger/plate", on_success: "w/none" };
const verb = { bundle: "w", niche_id: "creature" };

describe("spellkave_define_capability writes what its text states", () => {
	it("accepts any actor_kind and an empty description, and title-cases the id for display_name", async () => {
		const { call, rows } = setup();
		expect(await call("spellkave_define_capability", { bundle: "w", id: "trigger/plate", actor_kind: "", description: "" })).toMatchObject({ ok: true });
		expect(rows("capability_definitions")[0]).toMatchObject({ capability_id: "w/trigger/plate", display_name: "Trigger Plate", default_visibility: "Public" });
		expect(await call("spellkave_define_capability", { ...capability, id: "odd", actor_kind: "not a kind" })).toMatchObject({ ok: true, diagnostics: [] });
		expect(rows("capability_definitions")[1]).toMatchObject({ actor_kind: "not a kind" });
	});

	it("accepts the visibility classes and refuses another value with MF-VAL-337", async () => {
		const { call, codes } = setup();
		for (const visibility of ["Public", "Local", "Hidden", "Internal", "Discoverable"]) {
			expect(await call("spellkave_define_capability", { ...capability, id: `v/${visibility}`, default_visibility: visibility })).toMatchObject({ ok: true });
		}
		const refused = await call("spellkave_define_capability", { ...capability, default_visibility: "Bogus" });
		expect(refused.ok).toBe(false);
		expect(codes(refused)).toContain("fatal:MF-VAL-337:default_visibility");
	});

	it("a tag without a namespace gets warnings that do not block the save", async () => {
		const { call, codes } = setup();
		const flat = await call("spellkave_define_capability", { ...capability, tags: ["trap"] });
		expect(flat.ok).toBe(true);
		expect(codes(flat)).toEqual(expect.arrayContaining(["warning:MF-VAL-297:tags[0].tag", "warning:MF-VAL-298:tags[0].tag"]));
		const namespaced = await setup().call("spellkave_define_capability", { ...capability, tags: ["w.trap"] });
		expect(namespaced).toMatchObject({ ok: true, diagnostics: [] });
	});

	it("diagnostics cover the whole scratch workspace, not only the rows of this call", async () => {
		const { call, codes } = setup();
		await call("spellkave_define_capability", { ...capability, tags: ["trap"] });
		const later = await call("spellkave_define_consequence", { bundle: "w", id: "trap/plate/success" });
		expect(later.ok).toBe(true);
		expect(codes(later)).toEqual(expect.arrayContaining(["warning:MF-VAL-297:", "warning:MF-VAL-298:"]));
	});
});

describe("spellkave_define_action writes what its text states", () => {
	it("over 5000 ms validation requires session_def_id (MF-VAL-395)", async () => {
		const { call, codes } = setup();
		await call("spellkave_define_capability", capability);
		expect(await call("spellkave_define_action", { ...action, id: "short", cost_time_ms: 5000 })).toMatchObject({ ok: true });
		const long = await call("spellkave_define_action", { ...action, id: "long", cost_time_ms: 5001 });
		expect(long.ok).toBe(false);
		expect(codes(long)).toContain("fatal:MF-VAL-395:session_def_id");
	});

	it("'Stochastic' requires resolution_predicate_source and on_failure (MF-VAL-348)", async () => {
		const { call, codes } = setup();
		await call("spellkave_define_capability", capability);
		const bare = await call("spellkave_define_action", { ...action, id: "roll", resolution_mode: "Stochastic" });
		expect(codes(bare)).toEqual(expect.arrayContaining(["fatal:MF-VAL-348:on_failure", "fatal:MF-VAL-348:resolution_predicate_source"]));
		const full = await call("spellkave_define_action", {
			...action, id: "roll", resolution_mode: "Stochastic", resolution_predicate_source: "d20 >= 13", on_failure: "w/miss",
		});
		expect(full.ok).toBe(true);
	});

	it("does not check the consequence ids, and refuses a reaction_trigger reading world state (MF-VAL-239)", async () => {
		const { call, codes } = setup();
		await call("spellkave_define_capability", capability);
		expect(await call("spellkave_define_action", { ...action, id: "free", on_failure: "w/also_none" })).toMatchObject({ ok: true });
		const global = await call("spellkave_define_action", {
			...action, id: "react", reaction_eligibility: "1 == 1", reaction_trigger: "world.tick > 1",
		});
		expect(codes(global)).toContain("fatal:MF-VAL-239:reaction_trigger");
		const session = await call("spellkave_define_action", {
			...action, id: "react", reaction_eligibility: "1 == 1", reaction_trigger: "session.round > 1",
		});
		expect(codes(session)).toContain("fatal:MF-VAL-239:reaction_trigger");
	});

	it("refuses an action without a capability", async () => {
		const { call } = setup();
		await expect(call("spellkave_define_action", { ...action, id: "free", required_capability: "" })).rejects.toThrow(/`required_capability`/);
	});

	it("a self_eligible reaction needs a budget in its success consequence (MF-VAL-263)", async () => {
		const { call, codes } = setup();
		await call("spellkave_define_capability", capability);
		await call("spellkave_define_consequence", { bundle: "w", id: "none" });
		expect(await call("spellkave_define_action", { ...action, id: "self", self_eligible: true })).toMatchObject({ ok: true });
		const reaction = await call("spellkave_define_action", {
			...action, id: "self", self_eligible: true, reaction_eligibility: "actor.has_capability('w/trigger/plate')",
		});
		expect(codes(reaction).some((code) => code.startsWith("fatal:MF-VAL-263"))).toBe(true);
	});
});

describe("worked routes of the guide's action-chain section", () => {
	it("a reaction: capability, consequence and an action with the reaction fields, without an affordance", async () => {
		const { call, rows } = setup();
		await call("spellkave_define_capability", capability);
		await call("spellkave_define_consequence", { bundle: "w", id: "react/success" });
		const reaction = await call("spellkave_define_action", {
			bundle: "w", id: "react", required_capability: "w/trigger/plate", on_success: "w/react/success",
			reaction_eligibility: "actor.has_capability('w/trigger/plate')", reaction_trigger: "$event.kind == 'r_move'",
			reaction_window_ms: 3000,
		});
		expect(reaction).toMatchObject({ ok: true, action_id: "w/react", diagnostics: [] });
		expect(rows("action_definitions")[0]).toMatchObject({
			reaction_eligibility: "actor.has_capability('w/trigger/plate')", reaction_trigger: "$event.kind == 'r_move'",
		});
		expect(String(rows("action_definitions")[0]?.reaction_window_ms)).toBe("3000");
		expect(rows("affordance_templates")).toEqual([]);
	});

	it("changing only the consequence: define_consequence on '<action>/success' replaces its frame writes", async () => {
		const { call, rows } = setup();
		expect(await call("spellkave_write_rows", {
			bundle: "w", kind: "trace_kind_definitions",
			rows: ["old", "older", "new"].map((kind_id) => ({ kind_id, bundle_id: "w", location_kinds: "place_node" })),
		})).toMatchObject({ ok: true });
		const inscribe = (kind: string) => ({ Inscribe: { kind, location_kind: "binding", location_ref: "ActorSpatialRef", payload_json: "{}" } });
		await call("spellkave_define_action_verb", { ...verb, id: "lever", consequence: { frame_writes: [inscribe("old"), inscribe("older")] } });
		const action = rows("action_definitions")[0];
		const replaced = await call("spellkave_define_consequence", { bundle: "w", id: "lever/success", frame_writes: [inscribe("new")] });
		expect(replaced).toMatchObject({ ok: true, template_id: "w/lever/success", rows_replaced: 3 });
		expect(rows("consequence_frame_writes")).toMatchObject([{ template_id: "w/lever/success", ordinal: 0, frame_write: inscribe("new") }]);
		expect(rows("action_definitions")).toEqual([action]);
	});
});

describe("spellkave_define_affordance writes what its text states", () => {
	it("refuses a niche without a niche_definitions row and a world-wide predicate (MF-VAL-202), not an unknown action", async () => {
		const { call, codes } = setup();
		await call("spellkave_define_capability", capability);
		await call("spellkave_define_niche", { bundle: "w", id: "plate", description: "A plate." });
		await call("spellkave_define_action", { ...action, id: "trip" });
		const args = { bundle: "w", id: "trap/plate", capability_id: "w/trigger/plate", manipulation_action_id: "w/trip" };
		await expect(call("spellkave_define_affordance", { ...args, niche_id: "creature" })).rejects.toThrow(/`niche_id`/);
		const global = await call("spellkave_define_affordance", { ...args, niche_id: "w/plate", predicate_source: "world.tick > 1" });
		expect(global.ok).toBe(false);
		expect(codes(global)).toContain("fatal:MF-VAL-202:accepts_global_storm");
		expect(await call("spellkave_define_affordance", { ...args, niche_id: "w/plate" })).toMatchObject({
			ok: true, outcome_template_id: "w/trap/plate/outcome", template_id: "w/trap/plate/affordance",
		});
	});

	it("accepts_global_storm, the parameter MF-VAL-202 names, admits a world-wide predicate", async () => {
		const { call, rows } = setup();
		await call("spellkave_define_capability", capability);
		await call("spellkave_define_niche", { bundle: "w", id: "plate", description: "A plate." });
		await call("spellkave_define_action", { ...action, id: "trip" });
		const args = { bundle: "w", id: "trap/plate", niche_id: "w/plate", capability_id: "w/trigger/plate", manipulation_action_id: "w/trip" };
		expect(await call("spellkave_define_affordance", { ...args, predicate_source: "world.tick > 1", accepts_global_storm: true })).toMatchObject({ ok: true });
		expect(rows("affordance_templates")).toMatchObject([{ predicate_source: "world.tick > 1", accepts_global_storm: true }]);
	});

	it("refuses capability_id '', writes no gate only on no_capability_gate, and reports a replaced gate", async () => {
		const { call, rows } = setup();
		await call("spellkave_define_capability", capability);
		await call("spellkave_define_niche", { bundle: "w", id: "lever", description: "A lever." });
		await call("spellkave_define_action", { ...action, id: "pull" });
		const lever = { bundle: "w", id: "lever", niche_id: "w/lever", manipulation_action_id: "w/pull" };
		await expect(call("spellkave_define_affordance", { ...lever, capability_id: "" })).rejects.toThrow(/no_capability_gate true/);
		await expect(call("spellkave_define_affordance", { ...lever, capability_id: "", no_capability_gate: true })).rejects.toThrow(
			/capability_id '' is refused/,
		);
		await expect(call("spellkave_define_affordance", lever)).rejects.toThrow(/`capability_id`/);
		await expect(
			call("spellkave_define_affordance", { ...lever, capability_id: "w/trigger/plate", no_capability_gate: true }),
		).rejects.toThrow(/contradict/);
		expect(await call("spellkave_define_affordance", { ...lever, capability_id: "w/trigger/plate" })).not.toHaveProperty("no_capability_gate");
		const open = await call("spellkave_define_affordance", { ...lever, no_capability_gate: true });
		expect(open).toMatchObject({ ok: true, template_id: "w/lever/affordance", no_capability_gate: true, replaced_capability_id: "w/trigger/plate" });
		expect(rows("affordance_templates")).toMatchObject([{ template_id: "w/lever/affordance", capability_id: "", predicate_bool: true }]);
		const again = await call("spellkave_define_affordance", { ...lever, no_capability_gate: true });
		expect(again).not.toHaveProperty("replaced_capability_id");
	});
});

describe("spellkave_define_action_verb writes what its text states", () => {
	it("a re-run with another outcome_id_suffix leaves the earlier outcome in the scratch workspace", async () => {
		const { call, rows } = setup();
		expect(await call("spellkave_define_action_verb", { ...verb, id: "strike" })).toMatchObject({ ok: true });
		const second = await call("spellkave_define_action_verb", { ...verb, id: "strike", outcome_id_suffix: "hit" });
		expect(second).toMatchObject({ ok: true, outcome_template_id: "w/strike/hit" });
		expect(rows("outcome_templates").map((row) => row.outcome_template_id).sort()).toEqual(["w/strike/hit", "w/strike/outcome"]);
		expect(rows("action_definitions")).toHaveLength(1);
		expect(rows("affordance_templates")).toMatchObject([{ outcome_template_id: "w/strike/hit" }]);
	});

	it("affordance_capability_id replaces the affordance's capability and must exist", async () => {
		const { call, rows } = setup();
		await call("spellkave_define_capability", capability);
		await call("spellkave_define_capability", { ...capability, id: "bear" });
		await call("spellkave_define_action_verb", { ...verb, id: "maul", required_capability: "w/trigger/plate", affordance_capability_id: "w/bear" });
		expect(rows("action_definitions")[0]).toMatchObject({ required_capability: "w/trigger/plate" });
		expect(rows("affordance_templates")[0]).toMatchObject({ capability_id: "w/bear" });
		await call("spellkave_define_action_verb", { ...verb, id: "maul", required_capability: "w/trigger/plate", affordance_capability_id: "" });
		expect(rows("affordance_templates")[0]).toMatchObject({ capability_id: "" });
		await expect(call("spellkave_define_action_verb", { ...verb, id: "x", affordance_capability_id: "w/missing" })).rejects.toThrow(
			/`affordance_capability_id`/,
		);
	});

	it("a repeat call names each earlier gate it removed or changed", async () => {
		const { call } = setup();
		await call("spellkave_define_capability", capability);
		await call("spellkave_define_capability", { ...capability, id: "bear" });
		expect(
			await call("spellkave_define_action_verb", { ...verb, id: "maul", required_capability: "w/trigger/plate", affordance_capability_id: "w/bear" }),
		).not.toHaveProperty("replaced_required_capability");
		const cleared = await call("spellkave_define_action_verb", { ...verb, id: "maul" });
		expect(cleared).toMatchObject({ ok: true, replaced_required_capability: "w/trigger/plate", replaced_affordance_capability_id: "w/bear" });
		const affordanceOnly = await call("spellkave_define_action_verb", { ...verb, id: "maul", affordance_capability_id: "w/bear" });
		expect(affordanceOnly).toMatchObject({ replaced_affordance_capability_id: "" });
		expect(affordanceOnly).not.toHaveProperty("replaced_required_capability");
		const same = await call("spellkave_define_action_verb", { ...verb, id: "maul", affordance_capability_id: "w/bear" });
		expect(same).not.toHaveProperty("replaced_affordance_capability_id");
	});

	it("reads earlier gates from the target when the scratch has no rows for the action", async () => {
		const held: Record<string, Record<string, unknown>[]> = {
			action_definitions: [{ action_id: "w/maul", bundle_id: "w", required_capability: "w/trigger/plate" }],
			affordance_templates: [{ template_id: "w/maul/affordance", bundle_id: "w", capability_id: "w/bear" }],
		};
		const { call } = setup({
			kind: "local",
			lookup: (kind) => held[kind] ?? [],
			resolveRef: () => false,
			applyBatch: async () => ({ ok: true }),
		});
		const answer = await call("spellkave_define_action_verb", { ...verb, id: "maul" });
		expect(answer).toMatchObject({ replaced_required_capability: "w/trigger/plate", replaced_affordance_capability_id: "w/bear" });
	});

	it("reports only gates an apply would replace: not an include's or a dependency's row", async () => {
		const held: Record<string, Record<string, unknown>[]> = {
			action_definitions: [{ action_id: "w/maul", bundle_id: "w", required_capability: "w/trigger/plate" }],
			affordance_templates: [{ template_id: "w/maul/affordance", bundle_id: "w", capability_id: "w/bear" }],
		};
		const { call } = setup({
			kind: "local",
			lookup: (kind) => held[kind] ?? [],
			ownRows: () => [],
			resolveRef: () => false,
			applyBatch: async () => ({ ok: true }),
		});
		const answer = await call("spellkave_define_action_verb", { ...verb, id: "maul" });
		expect(answer).not.toHaveProperty("replaced_required_capability");
		expect(answer).not.toHaveProperty("replaced_affordance_capability_id");
	});

	it("answers ok false with a detail when the target reports it cannot be read", async () => {
		const unreadable = () => {
			throw new AuthorTargetUnreadableError("target offline");
		};
		const { call } = setup({ kind: "live", lookup: unreadable, resolveRef: unreadable, applyBatch: unreadable });
		const answer = (await call("spellkave_define_action_verb", { ...verb, id: "maul" })) as Details & { detail?: string };
		expect(answer.ok).toBe(false);
		expect(answer.detail).toContain("the target could not be read, so nothing was saved: target offline");
	});

	it("lets any other target error through unchanged, typed refusals included", async () => {
		const failing = (error: Error) => () => {
			throw error;
		};
		const projection = new TypeError("row.toManifestRow is not a function");
		const tools = setup({ kind: "live", lookup: failing(projection), resolveRef: failing(projection), applyBatch: failing(projection) });
		await expect(tools.call("spellkave_define_action_verb", { ...verb, id: "maul" })).rejects.toBe(projection);
		const baseline = Object.assign(new Error("baseline_unavailable: publisher baseline access required"), {
			code: "baseline_unavailable",
		});
		const refused = setup({ kind: "live", lookup: failing(baseline), resolveRef: failing(baseline), applyBatch: failing(baseline) });
		// The runtime projects this typed refusal into its own answer, as it does without a write tool.
		expect(await refused.call("spellkave_define_action_verb", { ...verb, id: "maul" })).toEqual({
			ok: false,
			code: "baseline_unavailable",
			message: "baseline_unavailable: publisher baseline access required",
		});
	});

	it("no_capability_gate writes the affordance without a gate while the action keeps its capability", async () => {
		const { call, rows } = setup();
		await call("spellkave_define_capability", capability);
		const answer = await call("spellkave_define_action_verb", { ...verb, id: "pull", required_capability: "w/trigger/plate", no_capability_gate: true });
		expect(answer).toMatchObject({ ok: true, no_capability_gate: true });
		expect(rows("action_definitions")[0]).toMatchObject({ required_capability: "w/trigger/plate" });
		expect(rows("affordance_templates")[0]).toMatchObject({ capability_id: "" });
		await expect(
			call("spellkave_define_action_verb", { ...verb, id: "pull", affordance_capability_id: "w/trigger/plate", no_capability_gate: true }),
		).rejects.toThrow(/`no_capability_gate`/);
		expect(await call("spellkave_define_action_verb", { ...verb, id: "gated", required_capability: "w/trigger/plate" })).not.toHaveProperty("no_capability_gate");
	});

	it("a world-wide predicate needs accepts_global_storm (MF-VAL-202)", async () => {
		const { call, codes } = setup();
		const refused = await call("spellkave_define_action_verb", { ...verb, id: "g", predicate_source: "world.tick > 1" });
		expect(codes(refused)).toContain("fatal:MF-VAL-202:accepts_global_storm");
		expect(await call("spellkave_define_action_verb", { ...verb, id: "g", predicate_source: "world.tick > 1", accepts_global_storm: true })).toMatchObject({ ok: true });
	});

	it("composition is single level (MF-VAL-237), and 'Stochastic' needs on_failure (MF-VAL-348)", async () => {
		const { call, codes } = setup();
		await call("spellkave_define_action_verb", { ...verb, id: "claw" });
		expect(await call("spellkave_define_action_verb", { ...verb, id: "pair", composes: ["w/claw/affordance"] })).toMatchObject({ ok: true });
		const nested = await call("spellkave_define_action_verb", { ...verb, id: "outer", composes: ["w/pair/affordance"] });
		expect(codes(nested)).toContain("fatal:MF-VAL-237:composes");
		const roll = await call("spellkave_define_action_verb", { ...verb, id: "roll", resolution_mode: "Stochastic", resolution_predicate_source: "d20 >= 13" });
		expect(codes(roll)).toContain("fatal:MF-VAL-348:on_failure");
	});

	it("shares the outcome and affordance ids of spellkave_define_affordance with the same bundle and id", async () => {
		const { call, rows } = setup();
		await call("spellkave_define_capability", capability);
		await call("spellkave_define_niche", { bundle: "w", id: "plate", description: "A plate." });
		await call("spellkave_define_action", { ...action, id: "trip" });
		await call("spellkave_define_affordance", { bundle: "w", id: "trap/plate", niche_id: "w/plate", capability_id: "w/trigger/plate", manipulation_action_id: "w/trip" });
		const verbCall = await call("spellkave_define_action_verb", { bundle: "w", id: "trap/plate", niche_id: "w/plate" });
		expect(verbCall).toMatchObject({ ok: true, rows_replaced: 2 });
		expect(rows("outcome_templates")).toMatchObject([{ outcome_template_id: "w/trap/plate/outcome", manipulation_action_id: "w/trap/plate" }]);
		expect(rows("affordance_templates")).toMatchObject([{ template_id: "w/trap/plate/affordance", capability_id: "" }]);
	});

	it("writes a 'capability:' niche with provider 'actor' only when the scratch workspace has none, keeping an existing provider", async () => {
		const { call, rows } = setup();
		await call("spellkave_define_capability", capability);
		await call("spellkave_write_rows", {
			bundle: "w", kind: "niche_definitions",
			rows: [{ niche_id: "capability:w/trigger/plate", display_name: "plate", description: "", predicate_source: "", provider: "place" }],
		});
		await call("spellkave_define_action_verb", { bundle: "w", id: "use", required_capability: "w/trigger/plate", niche_id: "capability:w/trigger/plate" });
		expect(rows("niche_definitions")).toMatchObject([{ niche_id: "capability:w/trigger/plate", provider: "place" }]);
		const fresh = setup();
		await fresh.call("spellkave_define_capability", capability);
		await fresh.call("spellkave_define_action_verb", { bundle: "w", id: "use", required_capability: "w/trigger/plate", niche_id: "capability:w/trigger/plate" });
		expect(fresh.rows("niche_definitions")).toMatchObject([{ niche_id: "capability:w/trigger/plate", provider: "actor" }]);
	});

	it("display_name defaults to the id in title case on the action, outcome and affordance", async () => {
		const { call, rows } = setup();
		await call("spellkave_define_action_verb", { ...verb, id: "trap/plate/inspect" });
		for (const kind of ["action_definitions", "outcome_templates", "affordance_templates"]) {
			expect(rows(kind)[0]).toMatchObject({ display_name: "Trap Plate Inspect" });
		}
	});
});
