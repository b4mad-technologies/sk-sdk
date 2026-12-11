// What the contract texts of the action-chain tools (spellkave_define_capability,
// _consequence, _action, _affordance, _action_verb) state about refusals, defaults and
// re-runs, checked on the rows the bound tools write. Offline: in-memory workspace.
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import { inspectManifest } from "@spellkave/world-manifest";
import { describe, expect, it } from "vitest";
import type { AuthorToolContext } from "../authoring";
import { createAuthorFacingBoundTools } from "./helpers/authoring";

const invocation = () => ({ host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal });

type Details = { ok?: boolean; rows_added?: number; rows_replaced?: number; diagnostics?: { code: string; severity: string; param?: string }[] };

function setup() {
	let toml: string | null = null;
	const workspace: AuthorToolContext["workspace"] = { readToml: () => toml, writeToml: (next) => { toml = next; return "<memory>"; } };
	const tools = createAuthorFacingBoundTools({ workspace }, invocation());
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
	});
});

describe("spellkave_define_affordance writes what its text states", () => {
	it("refuses a niche without a niche_definitions row, and a world-wide predicate (MF-VAL-202)", async () => {
		const { call, codes } = setup();
		await call("spellkave_define_capability", capability);
		await call("spellkave_define_niche", { bundle: "w", id: "plate", description: "A plate." });
		const args = { bundle: "w", id: "trap/plate", capability_id: "w/trigger/plate", manipulation_action_id: "w/trip" };
		await expect(call("spellkave_define_affordance", { ...args, niche_id: "creature" })).rejects.toThrow(/`niche_id`/);
		const global = await call("spellkave_define_affordance", { ...args, niche_id: "w/plate", predicate_source: "world.tick > 1" });
		expect(global.ok).toBe(false);
		expect(codes(global)).toContain("fatal:MF-VAL-202:accepts_global_storm");
		expect(await call("spellkave_define_affordance", { ...args, niche_id: "w/plate" })).toMatchObject({
			ok: true, outcome_template_id: "w/trap/plate/outcome", template_id: "w/trap/plate/affordance",
		});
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
		await expect(call("spellkave_define_action_verb", { ...verb, id: "x", affordance_capability_id: "w/missing" })).rejects.toThrow(
			/`affordance_capability_id`/,
		);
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

	it("display_name defaults to the id in title case on the action, outcome and affordance", async () => {
		const { call, rows } = setup();
		await call("spellkave_define_action_verb", { ...verb, id: "trap/plate/inspect" });
		for (const kind of ["action_definitions", "outcome_templates", "affordance_templates"]) {
			expect(rows(kind)[0]).toMatchObject({ display_name: "Trap Plate Inspect" });
		}
	});
});
