// The defaults and row effects spellkave_define_behavior's contract text states,
// checked on the rows the bound tool writes. Offline: in-memory workspace.
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import { inspectManifest } from "@spellkave/world-manifest";
import { describe, expect, it } from "vitest";
import type { AuthorToolContext } from "../authoring";
import { createSpatialFixtureBoundTools } from "./helpers/authoring";

const invocation = () => ({ host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal });

async function setup(bundle = "w") {
	let toml: string | null = null;
	const workspace: AuthorToolContext["workspace"] = { readToml: () => toml, writeToml: (next) => { toml = next; return "<memory>"; } };
	const tools = createSpatialFixtureBoundTools({ workspace }, invocation());
	const call = async (name: string, args: object) =>
		(await tools.find((tool) => tool.name === name)!.execute(`call-${name}`, args as never)).details as { ok?: boolean; diagnostics?: { code: string }[] };
	await call("spellkave_author_place", { bundle, nodes: [{ id: `${bundle}/yard/a` }], edges: [] });
	await call("spellkave_define_resource", { bundle, id: "hp", min_value: 0, max_value: 30 });
	await call("spellkave_define_condition", { stacking_rule: "w/stacking/single", remove_time_policy: "w/remove_policy/lifetime",  bundle, id: "held" });
	await call("spellkave_place", { as: "actor", bundle, kind: "npc", at: `${bundle}/yard/a`, entity_key: `${bundle}/hero` });
	const rows = (kind: string) => ((inspectManifest(toml ?? "").manifest as Record<string, unknown>)[kind] ?? []) as Record<string, unknown>[];
	return { call, rows, toml: () => toml ?? "" };
}

const base = { bundle: "w", grant_to: ["w/hero"], action_class: "spell" };

describe("spellkave_define_behavior writes what its text states", () => {
	it("display_name names the capability, action and affordance; observation over 500 characters is refused", async () => {
		const { call, rows } = await setup();
		const effect = { primitive: "ModifyResource", resource: "w/hp", delta: "0 - 1" };
		expect(await call("spellkave_define_behavior", { ...base, id: "bolt", display_name: "Bright Bolt", effect })).toMatchObject({ ok: true });
		for (const kind of ["capability_definitions", "action_definitions", "affordance_templates"]) {
			expect(rows(kind).map((row) => row.display_name)).toContain("Bright Bolt");
		}
		const refused = await call("spellkave_define_behavior", { ...base, id: "long", observation: "x".repeat(501), effect });
		expect(refused.ok).toBe(false);
		expect(refused.diagnostics?.map((d) => d.code)).toContain("MF-VAL-295");
	});

	it("cost adds a pool check to the affordance and a debit to the success consequence", async () => {
		const { call, rows } = await setup();
		await call("spellkave_define_behavior", {
			...base, id: "bolt", cost: { pool: "w/slot", amount: 2 }, effect: { primitive: "ModifyResource", resource: "w/hp", delta: "0 - 1" },
		});
		expect(rows("affordance_templates")[0]?.predicate_source).toBe("actor.stat('w/slot') >= 2");
		expect(JSON.stringify(rows("consequence_frame_writes"))).toContain('"resource":"w/slot"');
	});

	it("an OutcomeGraph branch label, or its node, names the branch outcome", async () => {
		const { call, rows } = await setup();
		await call("spellkave_define_behavior", {
			...base, id: "acid_arrow", effect: { primitive: "OutcomeGraph", branches: [
				{ node: "hit", guard: "d20 >= 13", resource: "w/hp", delta: "0 - 4d4", label: "Hit" },
				{ node: "miss", guard: "1 == 1", resource: "w/hp", delta: "0" },
			] },
		});
		const names = rows("outcome_templates").map((row) => row.display_name);
		expect(names).toContain("Cast Acid Arrow (Hit)");
		expect(names).toContain("Cast Acid Arrow (miss)");
	});

	it("a ScheduledZone without schedule or intensity uses 10 pulses every 6000 ms, source 'srd/<id>' and value 0", async () => {
		const { call, rows } = await setup();
		await call("spellkave_define_behavior", {
			...base, id: "fog", effect: { primitive: "ScheduledZone", zone_state_id: "w/fog", pulse: { primitive: "ApplyStatus", condition: "w/held" } },
		});
		const job = JSON.parse(String(rows("effect_definitions")[0]?.parameters_schema_json));
		expect(job).toMatchObject({ source: "srd/fog", repeats_remaining: 10, frequency_ms: 6000, requires_subject_alive: false });
		expect(JSON.stringify(rows("consequence_frame_writes"))).toContain('\\"state_id\\":\\"w/fog\\",\\"value\\":0');
	});

	it("attacks write srd/hp and no row carries an attack label", async () => {
		const { call, rows, toml } = await setup("srd");
		const result = await call("spellkave_define_behavior", {
			bundle: "srd", id: "maul", capability_id: "srd/cap/maul", grant_to: ["srd/hero"], action_class: "spell",
			effect: { primitive: "ModifyResource", attacks: [{ delta: "0 - 1", label: "Zorblax" }] },
		});
		expect(result, JSON.stringify(result)).toMatchObject({ ok: true });
		expect(JSON.stringify(rows("consequence_frame_writes"))).toContain('"resource":"srd/hp"');
		expect(toml()).not.toContain("Zorblax");
	});
});
