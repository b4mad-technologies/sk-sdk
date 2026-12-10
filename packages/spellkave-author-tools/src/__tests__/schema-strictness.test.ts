// AUTHOR parameter schemas state what the tools enforce: unknown fields, removed
// fields and values the manifest parser or validator would refuse are refused at
// the schema boundary, naming the field. Every call goes through the bound tools,
// so it meets the same argument check as every host. Offline: in-memory workspace.
import { ToolArgumentValidationError } from "@spellkave/tool-contracts/operation";
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import { describe, expect, it } from "vitest";
import type { AuthorToolContext } from "../authoring";
import { createAuthorFacingBoundTools } from "./helpers/authoring";

const invocation = () => ({ host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal });

function memoryWorkspace(): AuthorToolContext["workspace"] {
	let toml: string | null = null;
	return { readToml: () => toml, writeToml: (next) => { toml = next; return "<memory>"; } };
}

async function setup() {
	const workspace = memoryWorkspace();
	const tools = createAuthorFacingBoundTools({ workspace }, invocation());
	const call = (name: string, args: object) =>
		tools.find((tool) => tool.name === name)!.execute(`call-${name}`, args as never);
	await call("spellkave_author_place", {
		bundle: "w",
		nodes: [{ id: "w/yard/a", name: "A" }, { id: "w/yard/b", name: "B" }],
		edges: [],
	});
	await call("spellkave_define_resource", { bundle: "w", id: "hp", min_value: 0, max_value: 30 });
	return { call, toml: () => workspace.readToml() ?? "" };
}

/** The refused call's issues, as `path message` lines. */
async function refusal(promise: Promise<unknown>): Promise<string[]> {
	const error = await promise.then(() => undefined, (caught: unknown) => caught);
	expect(error).toBeInstanceOf(ToolArgumentValidationError);
	return (error as ToolArgumentValidationError).issues.map((issue) => `${issue.path} ${issue.message}`);
}

describe("unknown fields are refused, naming the field", () => {
	it("refuses a top-level stray field and still accepts the call without it", async () => {
		const { call } = await setup();
		const args = { as: "entity", bundle: "w", kind: "item", at: "w/yard/a", entity_key: "w/torch" };
		expect(await refusal(call("spellkave_place", { ...args, display_name: "Torch" })))
			.toEqual(["/display_name is not a parameter of this tool"]);
		const placed = await call("spellkave_place", args);
		expect(placed.details).toMatchObject({ ok: true, entity_keys: ["w/torch"] });
	});

	it("refuses a stray field inside an array item", async () => {
		const { call } = await setup();
		const issues = await refusal(call("spellkave_place", {
			as: "entity", bundle: "w", kind: "item", at: "w/yard/a", resources: [{ resource: "w/hp", value: 5, amount: 5 }],
		}));
		expect(issues).toEqual(["/resources/0/amount is not a parameter of this tool"]);
	});

	it("refuses a field that belongs to a neighbouring tool", async () => {
		const { call } = await setup();
		const issues = await refusal(call("spellkave_equip_item", {
			bundle: "w", actor_entity_key: "w/hero", item_entity_key: "w/sword", slot_id: "hand", entity_key: "w/sword",
		}));
		expect(issues).toEqual(["/entity_key is not a parameter of this tool"]);
	});

	it("keeps write_rows row objects open: their columns come from the manifest schema", async () => {
		const { call, toml } = await setup();
		const written = await call("spellkave_write_rows", {
			bundle: "w", kind: "roll_tables",
			rows: [{ roll_table_id: "w/loot", bundle_id: "w", display_name: "Loot", result_kind: "item" }],
		});
		expect(written.details, JSON.stringify(written.details)).toMatchObject({ ok: true });
		expect(toml()).toContain('roll_table_id = "w/loot"');
	});
});

describe("removed fields are refused", () => {
	it("refuses describe kind; describe reads entities without it", async () => {
		const tools = createAuthorFacingBoundTools({ workspace: memoryWorkspace() }, invocation());
		const describeTool = tools.find((tool) => tool.name === "spellkave_describe")!;
		expect(await refusal(describeTool.execute("d", { kind: "entities", key: "w/x" } as never)))
			.toEqual(["/kind is not a parameter of this tool"]);
		const answer = await describeTool.execute("d", { key: "w/x" } as never);
		expect(answer.details).toMatchObject({ ok: false, code: "not_publisher" });
	});

	it("refuses the retired define_session grid edge fields, even when empty", async () => {
		const { call } = await setup();
		for (const field of ["grid_edge_affordance_template_id", "grid_edge_affordance_bindings_json"]) {
			expect(await refusal(call("spellkave_define_session", { bundle: "w", id: "duel", [field]: "" })))
				.toEqual([`/${field} is not a parameter of this tool`]);
		}
		const defined = await call("spellkave_define_session", { bundle: "w", id: "duel" });
		expect(defined.details, JSON.stringify(defined.details)).toMatchObject({ ok: true });
	});

	it("refuses link_places portal, affordance_template_id, bindings_json and door", async () => {
		const { call } = await setup();
		const link = { bundle: "w", from: "w/yard/a", to: "w/yard/b" };
		for (const [field, value] of [["portal", true], ["affordance_template_id", "w/step"], ["bindings_json", ""], ["door", true]] as const) {
			expect(await refusal(call("spellkave_link_places", { ...link, [field]: value })))
				.toEqual([`/${field} is not a parameter of this tool`]);
		}
		const linked = await call("spellkave_link_places", link);
		expect(linked.details).toMatchObject({ ok: true, edge_keys: ["w/yard/a->w/yard/b", "w/yard/b->w/yard/a"] });
	});

	it("refuses author_place nodes[].cell_res10", async () => {
		const { call } = await setup();
		expect(await refusal(call("spellkave_author_place", {
			bundle: "w", nodes: [{ id: "w/field/a", cell_res10: "622051492129996799" }], edges: [],
		}))).toEqual(["/nodes/0/cell_res10 is not a parameter of this tool"]);
	});
});

describe("numbers and closed sets the tools enforce", () => {
	it("refuses a fractional, zero or negative placement count instead of normalising it", async () => {
		const { call } = await setup();
		const base = { as: "entity", bundle: "w", kind: "item", at: "w/yard/a", key_prefix: "stone" };
		expect(await refusal(call("spellkave_place", { ...base, count: 2.5 })))
			.toEqual(["/count must be integer"]);
		expect(await refusal(call("spellkave_place", { ...base, count: 0 })))
			.toEqual(["/count must be >= 1"]);
		expect(await refusal(call("spellkave_place", { ...base, as: "actor", count: -1 })))
			.toEqual(["/count must be >= 1"]);
		const placed = await call("spellkave_place", { ...base, count: 2 });
		expect(placed.details).toMatchObject({ ok: true, entity_keys: ["w/stone_1", "w/stone_2"] });
	});

	it("requires the place `as` switch, writes actor rows only for actors and refuses `quantity` on actors", async () => {
		const { call, toml } = await setup();
		const base = { bundle: "w", kind: "npc", at: "w/yard/a" };
		expect(await refusal(call("spellkave_place", { ...base, entity_key: "w/x" }))).toEqual([" must have required properties as"]);
		expect(await refusal(call("spellkave_place", { ...base, as: "npc", entity_key: "w/x" }))).not.toEqual([]);
		await expect(call("spellkave_place", { ...base, as: "actor", entity_key: "w/x", quantity: 3 }))
			.rejects.toThrow(/The offending param is `quantity`/);
		expect(toml()).not.toContain("w/x");
		const actor = await call("spellkave_place", { ...base, as: "actor", entity_key: "w/guard" });
		expect(actor.details, JSON.stringify(actor.details)).toMatchObject({ ok: true, entity_keys: ["w/guard"] });
		expect(toml()).toMatch(/\[\[actors\]\]\n[^[]*entity_key = "w\/guard"/);
		const coins = await call("spellkave_place", { ...base, as: "entity", kind: "item", entity_key: "w/coins", quantity: 1 });
		expect(coins.details, JSON.stringify(coins.details)).toMatchObject({ ok: true, entity_keys: ["w/coins"] });
		// Re-placing the actor's key as an entity removes its actor rows from the scratch workspace.
		await call("spellkave_place", { ...base, as: "entity", entity_key: "w/guard" });
		expect(toml()).not.toContain("[[actors]]");
	});

	it("refuses fractional integer-column values that the manifest parser would refuse later", async () => {
		const { call } = await setup();
		expect(await refusal(call("spellkave_define_resource", { bundle: "w", id: "mana", min_value: 0.5, max_value: 10 })))
			.toEqual(["/min_value must be integer"]);
		expect(await refusal(call("spellkave_place", {
			as: "entity", bundle: "w", kind: "item", at: "w/yard/a", resources: [{ resource: "w/hp", value: 1.5 }],
		}))).toEqual(["/resources/0/value must be integer"]);
		expect(await refusal(call("spellkave_define_trace_kind", { bundle: "w", id: "scuff", perceptible_for_ticks: -3 })))
			.toEqual(["/perceptible_for_ticks must be >= 0"]);
		expect(await refusal(call("spellkave_define_roll_table", {
			bundle: "w", id: "loot", result_kind: "item", entries: [{ result_ref: "w/coin", weight: 1.5 }],
		}))).toEqual(["/entries/0/weight must be integer"]);
	});

	it("refuses fractional author_place coordinates instead of rounding them, and keeps whole ones", async () => {
		const { call, toml } = await setup();
		expect(await refusal(call("spellkave_author_place", {
			bundle: "w", nodes: [{ id: "w/hill/a", x: 1.5, y: 2 }], edges: [],
		}))).toEqual(["/nodes/0/x must be integer"]);
		expect(await refusal(call("spellkave_author_place", {
			bundle: "w", nodes: [{ id: "w/hill/a" }], edges: [], metres_per_unit: 0,
		}))).toEqual(["/metres_per_unit must be > 0"]);
		const placed = await call("spellkave_author_place", {
			bundle: "w", nodes: [{ id: "w/hill/a", x: 3, y: -4 }], edges: [], metres_per_unit: 2.5,
		});
		expect(placed.details, JSON.stringify(placed.details)).toMatchObject({ ok: true });
		expect(toml()).toMatch(/pos_x = 3\npos_y = -4/);
		expect(toml()).toContain("metres_per_unit = 2.5");
	});

	it("accepts only the seat kinds the validator accepts for bind_actor role", async () => {
		const { call } = await setup();
		expect(await refusal(call("spellkave_bind_actor", { bundle: "w", entity_key: "w/hero", role: "dm" })))
			.toEqual(["/role must be equal to constant", "/role must be equal to constant", "/role must match a schema in anyOf"]);
		await call("spellkave_place", { as: "actor", bundle: "w", kind: "npc", at: "w/yard/a", entity_key: "w/hero" });
		const bound = await call("spellkave_bind_actor", { bundle: "w", entity_key: "w/hero", role: "co-pilot" });
		expect(bound.details, JSON.stringify(bound.details)).toMatchObject({ ok: true });
	});
});

describe("define_behavior takes one shape per effect primitive", () => {
	const call = { bundle: "w", id: "bolt", grant_to: ["w/hero"], action_class: "spell" };
	const hit = { primitive: "ModifyResource", resource: "w/hp", delta: "0 - 1d6" };

	async function withCaster() {
		const context = await setup();
		await context.call("spellkave_place", { as: "actor", bundle: "w", kind: "npc", at: "w/yard/a", entity_key: "w/hero" });
		return context;
	}

	it("refuses a field of another primitive, naming only the chosen primitive's issues", async () => {
		const { call: run } = await withCaster();
		expect(await refusal(run("spellkave_define_behavior", { ...call, effect: { ...hit, condition: "w/held" } })))
			.toEqual(["/effect/condition is not a parameter of this tool"]);
		expect(await refusal(run("spellkave_define_behavior", {
			...call, effect: { primitive: "EnvState", env_state_id: "w/fog", per_target_gate: "1 == 1" },
		}))).toEqual(["/effect/per_target_gate is not a parameter of this tool"]);
		expect(await refusal(run("spellkave_define_behavior", {
			...call, effect: { primitive: "ScheduledZone", zone_state_id: "w/zone", pulse: { primitive: "ApplyStatus", delta: "1" } },
		}))).toEqual(["/effect/pulse must have required properties condition", "/effect/pulse/delta is not a parameter of this tool"]);
		const accepted = await run("spellkave_define_behavior", { ...call, effect: hit });
		expect(accepted.details, JSON.stringify(accepted.details)).toMatchObject({ ok: true });
	});

	it("refuses an unknown primitive with one issue listing the primitives", async () => {
		const { call: run } = await withCaster();
		const [issue, ...rest] = await refusal(run("spellkave_define_behavior", { ...call, effect: { primitive: "ForEachActorInRadius" } }));
		expect(rest).toEqual([]);
		expect(issue).toMatch(/^\/effect\/primitive must be one of "ModifyResource", "Spawn", .*"Clock"$/);
	});

	it("refuses the removed shapes: a string grant_to, offered_when.reach and a nested effect.write", async () => {
		const { call: run } = await withCaster();
		expect(await refusal(run("spellkave_define_behavior", { ...call, grant_to: "w/hero", effect: hit })))
			.toEqual(["/grant_to must be array"]);
		expect(await refusal(run("spellkave_define_behavior", { ...call, offered_when: { reach: "same_node" }, effect: hit })))
			.toEqual(["/offered_when/reach is not a parameter of this tool"]);
		expect(await refusal(run("spellkave_define_behavior", { ...call, effect: { primitive: "ModifyResource", write: hit } })))
			.toEqual(["/effect/write is not a parameter of this tool"]);
		expect(await refusal(run("spellkave_define_behavior", { ...call, grant_to: [], effect: hit })))
			.toEqual(["/grant_to must not have fewer than 1 items"]);
		expect(await refusal(run("spellkave_define_behavior", { ...call, action_class: "", effect: hit })))
			.toEqual(['/action_class must match pattern "\\S"']);
	});

	it("refuses fractional or out-of-range numbers the generated rows cannot hold", async () => {
		const { call: run } = await withCaster();
		const zone = { primitive: "ScheduledZone", zone_state_id: "w/zone", pulse: { primitive: "ModifyResource", delta: "0 - 1" } };
		const cases: [object, string][] = [
			[{ ...hit, shape: { id: "core/area/node_ball", radius: 1.5 } }, "/effect/shape/radius must be integer"],
			[{ ...hit, shape: { id: "core/area/sphere", radius: -1 } }, "/effect/shape/radius must be >= 0"],
			[{ ...zone, zone_intensity: 2.5 }, "/effect/zone_intensity must be integer"],
			[{ ...zone, schedule: { repeats: 0 } }, "/effect/schedule/repeats must be >= 1"],
			[{ ...zone, schedule: { frequency_ms: 2.5 } }, "/effect/schedule/frequency_ms must be integer"],
			[{ primitive: "OutcomeGraph", branches: [{ node: "hit", guard: "1 == 1", delta: "0", subject: "Caster" }] },
				"/effect/branches/0/subject must be equal to constant"],
		];
		for (const [effect, first] of cases) {
			expect((await refusal(run("spellkave_define_behavior", { ...call, effect })))[0]).toBe(first);
		}
		expect(await refusal(run("spellkave_define_behavior", { ...call, cost: { pool: "w/slot", amount: 0 }, effect: hit })))
			.toEqual(["/cost/amount must be >= 1"]);
	});

	it("refuses a whitespace-only action_class instead of writing a blank tag", async () => {
		const { call: run } = await withCaster();
		expect(await refusal(run("spellkave_define_behavior", { ...call, action_class: "  ", effect: hit })))
			.toEqual(['/action_class must match pattern "\\S"']);
	});

	it("enforces the ModifyResource and Clock field rules the schema cannot state", async () => {
		const { call: run, toml } = await withCaster();
		await run("spellkave_define_condition", { bundle: "w", id: "down" });
		const before = toml();
		await expect(run("spellkave_define_behavior", { ...call, effect: { primitive: "ModifyResource", delta: "0 - 1" } }))
			.rejects.toThrow(/the offending param is `effect\.resource`/);
		await expect(run("spellkave_define_behavior", { ...call, effect: { primitive: "ModifyResource", resource: "w/hp" } }))
			.rejects.toThrow(/the offending param is `effect\.delta`/);
		await expect(run("spellkave_define_behavior", {
			...call, effect: { primitive: "ModifyResource", attacks: [{ delta: "0 - 1d6" }], delta: "0 - 1" },
		})).rejects.toThrow(/effect\.delta does not combine with effect\.attacks — the offending param is `effect\.delta`/);
		await expect(run("spellkave_define_behavior", {
			...call, offered_when: { target: "self" },
			effect: { primitive: "Clock", tallies: [{ resource: "w/hp" }], thresholds: [{ when: "1 == 1", apply_status: "w/down" }] },
		})).rejects.toThrow(/needs `predicate` or `delta` — the offending param is `effect\.tallies`/);
		expect(toml()).toBe(before);
	});

	it("refuses attacks together with resource or delta instead of ignoring them", async () => {
		const { call: run, toml } = await withCaster();
		const before = toml();
		await expect(run("spellkave_define_behavior", {
			...call, effect: { primitive: "ModifyResource", attacks: [{ delta: "0 - 1d6" }], resource: "w/hp" },
		})).rejects.toThrow(/effect\.resource does not combine with effect\.attacks — the offending param is `effect\.resource`/);
		expect(toml()).toBe(before);
	});
});
