// What the contract texts of the rule-definition tools (spellkave_define_resource,
// _entity_type, _roll_table, _modifier_target, _condition, _niche, _session,
// _trace_kind) state about defaults, checks, refusals and re-runs, checked on the
// rows the bound tools write. Offline: in-memory workspace, optional stub target.
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import { inspectManifest } from "@spellkave/world-manifest";
import { describe, expect, it } from "vitest";
import type { AuthorTarget } from "../author-target";
import type { AuthorToolContext } from "../authoring";
import { createSpatialFixtureBoundTools } from "./helpers/authoring";

const invocation = () => ({ host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal });

type Details = {
	ok?: boolean;
	rows_added?: number;
	rows_replaced?: number;
	diagnostics?: { code: string; severity: string; param?: string; message: string }[];
	[key: string]: unknown;
};

/** A local target that holds nothing: enough to switch validation to its with-target rules. */
const emptyTarget = (): AuthorTarget => ({
	kind: "local",
	lookup: () => [],
	resolveRef: () => false,
	applyBatch: async () => {
		throw new Error("read only");
	},
});

function setup(target?: AuthorTarget) {
	let toml: string | null = null;
	const workspace: AuthorToolContext["workspace"] = {
		readToml: () => toml,
		writeToml: (next) => {
			toml = next;
			return "<memory>";
		},
	};
	const tools = createSpatialFixtureBoundTools({ workspace, target }, invocation());
	const call = async (name: string, args: object) =>
		(await tools.find((tool) => tool.name === name)!.execute(`call-${name}`, args as never)).details as Details;
	const rows = (kind: string) =>
		((toml === null ? {} : (inspectManifest(toml).manifest as Record<string, unknown>))[kind] ?? []) as Record<
			string,
			unknown
		>[];
	const codes = (details: Details) => (details.diagnostics ?? []).map((d) => `${d.severity}:${d.code}`);
	return { call, rows, codes };
}

describe("spellkave_define_resource writes what its text states", () => {
	it("writes the row with its defaults and names resource_definition_id", async () => {
		const { call, rows } = setup();
		expect(await call("spellkave_define_resource", { bundle: "w", id: "hit_points", min_value: 0, max_value: 30 })).toMatchObject({
			ok: true,
			rows_added: 2,
			resource_definition_id: "w/hit_points",
		});
		expect(rows("resource_definitions")[0]).toMatchObject({
			display_name: "Hit Points",
			value_kind: "int",
			recovery_rule: "none",
			initial_value: null,
		});
	});

	it("does not check the bounds against each other or value_kind", async () => {
		const { call } = setup();
		const odd = { bundle: "w", id: "odd", min_value: 10, max_value: 0, initial_value: 99, value_kind: "anything" };
		expect(await call("spellkave_define_resource", odd)).toMatchObject({ ok: true, diagnostics: [] });
	});

	it("without a target a tag outside the bundle namespace blocks the save; with one it does not", async () => {
		const offline = setup();
		const flat = await offline.call("spellkave_define_resource", { bundle: "w", id: "hp", min_value: 0, max_value: 1, tags: ["x"] });
		expect(flat.ok).toBe(false);
		expect(offline.codes(flat)).toEqual(["warning:MF-VAL-297", "warning:MF-VAL-298"]);
		const foreign = await offline.call("spellkave_define_resource", { bundle: "w", id: "hp", min_value: 0, max_value: 1, tags: ["zz.x"] });
		expect(offline.codes(foreign)).toEqual(["warning:MF-VAL-298"]);
		expect(foreign.ok).toBe(false);
		expect(offline.rows("resource_definitions")).toEqual([]);
		expect(await offline.call("spellkave_define_resource", { bundle: "w", id: "hp", min_value: 0, max_value: 1, tags: ["w.x"] })).toMatchObject({ ok: true });
		const targeted = setup(emptyTarget());
		expect(await targeted.call("spellkave_define_resource", { bundle: "w", id: "hp", min_value: 0, max_value: 1, tags: ["x"] })).toMatchObject({ ok: true });
	});

	it("a re-run replaces the row and all its tags", async () => {
		const { call, rows } = setup();
		await call("spellkave_define_resource", { bundle: "w", id: "hp", min_value: 0, max_value: 1, tags: ["w.a", "w.b"] });
		expect(await call("spellkave_define_resource", { bundle: "w", id: "hp", min_value: 0, max_value: 2 })).toMatchObject({ ok: true, rows_replaced: 3 });
		expect(rows("resource_definitions")).toMatchObject([{ max_value: 2 }]);
		expect(rows("resource_definition_tag")).toEqual([]);
	});
});

describe("spellkave_define_entity_type writes what its text states", () => {
	it("writes the row with its defaults and names entity_def_id; unchecked columns pass", async () => {
		const { call, rows } = setup();
		expect(
			await call("spellkave_define_entity_type", {
				bundle: "w",
				id: "npc/goblin",
				lineage_id: "x",
				affordance_seed_id: "x",
				on_consume_consequence_id: "w/none",
				on_destroy_consequence_id: "w/none",
				grants_capability_while_equipped: "w/none",
				grants_capability_while_present_in_location: "w/none",
			}),
		).toMatchObject({ ok: true, diagnostics: [], entity_def_id: "w/npc/goblin" });
		expect(rows("entity_definitions")[0]).toMatchObject({ display_name: "Npc Goblin", stackable: false });
	});

	it("validation refuses starting rows naming ids it cannot find, and seed cycles", async () => {
		const { call, codes } = setup();
		const refused = async (args: object) => codes(await call("spellkave_define_entity_type", { bundle: "w", id: "e", ...args }));
		expect(await refused({ initial_states: [{ state: "w/none", value_int: 1 }] })).toContain("fatal:MF-VAL-253");
		expect(await refused({ initial_capabilities: [{ capability: "w/none" }] })).toContain("fatal:MF-VAL-254");
		expect(await refused({ initial_conditions: [{ condition: "w/none" }] })).toContain("fatal:MF-VAL-255");
		expect(await refused({ initial_containment: [{ contained_entity_def_id: "w/none" }] })).toContain("fatal:MF-VAL-358");
		expect(await refused({ initial_equipment: [{ equipped_entity_def_id: "w/none", slot_id: "w/none" }] })).toEqual(
			expect.arrayContaining(["fatal:MF-VAL-359", "fatal:MF-VAL-360"]),
		);
		expect(await refused({ initial_containment: [{ contained_entity_def_id: "w/e" }] })).toContain("fatal:MF-VAL-314");
		await call("spellkave_define_capability", { bundle: "w", id: "walk", actor_kind: "entity", description: "" });
		expect(await refused({ initial_capabilities: [{ capability: "w/walk", extent_kind_ref: "none", extent_ref: "x" }] })).toContain(
			"fatal:MF-VAL-101",
		);
	});

	it("with a target an unknown starting condition is not checked", async () => {
		const { call } = setup(emptyTarget());
		expect(await call("spellkave_define_entity_type", { bundle: "w", id: "e", initial_conditions: [{ condition: "w/none" }] })).toMatchObject({ ok: true });
	});

	it("stores the documented seed defaults", async () => {
		const { call, rows } = setup();
		await call("spellkave_define_resource", { bundle: "w", id: "hp", min_value: 0, max_value: 1 });
		await call("spellkave_define_condition", { stacking_rule: "w/stacking/single", remove_time_policy: "w/remove_policy/lifetime", bundle: "w", id: "prone" });
		await call("spellkave_define_entity_type", { bundle: "w", id: "coin" });
		expect(
			await call("spellkave_define_entity_type", {
				bundle: "w",
				id: "purse",
				initial_states: [{ state: "w/hp" }],
				initial_conditions: [{ condition: "w/prone" }],
				initial_containment: [{ contained_entity_def_id: "w/coin" }],
			}),
		).toMatchObject({ ok: true });
		expect(rows("entity_definition_initial_state")[0]).toMatchObject({ value_bool: true });
		expect(rows("entity_definition_initial_condition")[0]).toMatchObject({ duration_ticks: "0" });
		expect(rows("entity_definition_initial_containment")[0]).toMatchObject({ quantity: "1" });
	});

	it("slot_compatibility_predicate knows four forms, and a slot it does not admit is refused (MF-VAL-315)", async () => {
		// A fresh workspace per form: a refused knight would otherwise leave the earlier blade in place.
		const equip = async (predicate: string) => {
			const { call } = setup();
			await call("spellkave_write_rows", {
				bundle: "w",
				kind: "equipment_slot_definitions",
				rows: [{ slot_id: "w/hand", bundle_id: "w", label: "Hand", default_compatibility_predicate: "true" }],
			});
			await call("spellkave_define_entity_type", { bundle: "w", id: "blade", slot_compatibility_predicate: predicate });
			const details = await call("spellkave_define_entity_type", { bundle: "w", id: "knight", initial_equipment: [{ equipped_entity_def_id: "w/blade", slot_id: "w/hand" }] });
			return (details.diagnostics ?? []).filter((d) => d.code === "MF-VAL-315").map((d) => `${d.severity}:${d.message}`);
		};
		for (const fits of ["", "true", 'slot_id == "w/hand"']) expect(await equip(fits)).toEqual([]);
		expect(await equip("false")).toEqual([expect.stringMatching(/^fatal:.*slot_compatibility_predicate is 'false'/)]);
		expect(await equip('slot_id == "w/other"')).toEqual([expect.stringMatching(/^fatal:.*requires slot_id == "w\/other"/)]);
		for (const unknown of ["slot_id == 'w/hand'", 'slot_id=="w/hand"']) {
			expect(await equip(unknown)).toEqual([expect.stringContaining("unrecognized syntax")]);
		}
	});

	it("equipment that leads back to the type is refused like contents (MF-VAL-314)", async () => {
		const { call, codes } = setup();
		await call("spellkave_write_rows", {
			bundle: "w",
			kind: "equipment_slot_definitions",
			rows: [{ slot_id: "w/hand", bundle_id: "w", label: "Hand", default_compatibility_predicate: "true" }],
		});
		expect(codes(await call("spellkave_define_entity_type", { bundle: "w", id: "e", initial_equipment: [{ equipped_entity_def_id: "w/e", slot_id: "w/hand" }] }))).toContain(
			"fatal:MF-VAL-314",
		);
	});

	it("a quantity above 1 needs stackable (MF-VAL-339)", async () => {
		const { call, codes } = setup();
		await call("spellkave_author_place", { bundle: "w", nodes: [{ id: "w/a", name: "A" }], edges: [] });
		const place = { as: "entity", bundle: "w", kind: "item", entity_def: "w/coin", at: "w/a", entity_key: "w/c", quantity: 2 };
		await call("spellkave_define_entity_type", { bundle: "w", id: "coin" });
		expect(codes(await call("spellkave_place", place))).toContain("fatal:MF-VAL-339");
		await call("spellkave_define_entity_type", { bundle: "w", id: "coin", stackable: true });
		expect(await call("spellkave_place", place)).toMatchObject({ ok: true });
	});

	it("a re-run replaces the row, its tags and every starting row", async () => {
		const { call, rows } = setup();
		await call("spellkave_define_entity_type", { bundle: "w", id: "coin" });
		await call("spellkave_define_entity_type", { bundle: "w", id: "purse", tags: ["w.a"], initial_containment: [{ contained_entity_def_id: "w/coin" }] });
		expect(await call("spellkave_define_entity_type", { bundle: "w", id: "purse" })).toMatchObject({ ok: true, rows_replaced: 3 });
		expect(rows("entity_definition_tag")).toEqual([]);
		expect(rows("entity_definition_initial_containment")).toEqual([]);
	});
});

describe("spellkave_define_roll_table writes what its text states", () => {
	it("numbers the entries in array order and names roll_table_id", async () => {
		const { call, rows } = setup();
		expect(
			await call("spellkave_define_roll_table", {
				bundle: "w",
				id: "loot/scout_drops",
				result_kind: "int",
				entries: [{ result_ref: "4", weight: 0 }, { result_ref: "1" }],
			}),
		).toMatchObject({ ok: true, roll_table_id: "w/loot/scout_drops" });
		expect(rows("roll_tables")[0]).toMatchObject({ display_name: "Loot Scout Drops" });
		expect(rows("roll_table_entries")).toMatchObject([
			{ roll_table_entry_id: "w/loot/scout_drops:1", authored_order: 1, weight: 0 },
			{ roll_table_entry_id: "w/loot/scout_drops:2", authored_order: 2, weight: 1 },
		]);
	});

	it("refuses empty entries before writing", async () => {
		const { call, rows } = setup();
		await expect(call("spellkave_define_roll_table", { bundle: "w", id: "t", result_kind: "int", entries: [] })).rejects.toThrow(/`entries`/);
		expect(rows("roll_tables")).toEqual([]);
	});

	it("checks result_ref against 'int' and 'outcome_graph' only (MF-VAL-210)", async () => {
		const { call, codes } = setup();
		const table = (result_kind: string, result_ref: string) =>
			call("spellkave_define_roll_table", { bundle: "w", id: "t", result_kind, entries: [{ result_ref }] });
		expect(codes(await table("int", "two"))).toContain("fatal:MF-VAL-210");
		expect(codes(await table("outcome_graph", "w/none"))).toContain("fatal:MF-VAL-210");
		expect(await table("text", "anything")).toMatchObject({ ok: true });
	});

	it("refuses an 'int' table of 1..n at weight 1 unless it is tagged 'die' (MF-VAL-317)", async () => {
		const { call, codes } = setup();
		const die = { bundle: "w", id: "d2", result_kind: "int", entries: [{ result_ref: "1" }, { result_ref: "2" }] };
		expect(codes(await call("spellkave_define_roll_table", die))).toContain("fatal:MF-VAL-317");
		expect(await call("spellkave_define_roll_table", { ...die, tags: ["die"] })).toMatchObject({ ok: true });
	});

	it("a re-run replaces the table, its entries and all tags", async () => {
		const { call, rows } = setup();
		await call("spellkave_define_roll_table", { bundle: "w", id: "t", result_kind: "int", tags: ["w.t"], entries: [{ result_ref: "4", tags: ["w.a"] }, { result_ref: "1" }] });
		expect(await call("spellkave_define_roll_table", { bundle: "w", id: "t", result_kind: "int", entries: [{ result_ref: "3" }] })).toMatchObject({ ok: true, rows_replaced: 5 });
		expect(rows("roll_table_entries")).toMatchObject([{ result_ref: "3" }]);
		expect([...rows("roll_table_tag"), ...rows("roll_table_entry_tag")]).toEqual([]);
	});
});

describe("spellkave_define_modifier_target writes what its text states", () => {
	it("names target_id, title-cases it for display_name, and its shape is not checked against modifiers", async () => {
		const { call, rows } = setup();
		expect(await call("spellkave_define_modifier_target", { bundle: "w", target_id: "w/attack_roll", shape: "Reference" })).toMatchObject({
			ok: true,
			target_id: "w/attack_roll",
		});
		expect(rows("modifier_target_definitions")[0]).toMatchObject({ display_name: "W Attack Roll" });
		const plus = { id: "m", applies_to: "w/attack_roll", modifier_expression_source: "let bonus = 1; bonus", delta_kind: "Plus" };
		expect(await call("spellkave_define_condition", { stacking_rule: "w/stacking/single", remove_time_policy: "w/remove_policy/lifetime", bundle: "w", id: "c", modifiers: [plus] })).toMatchObject({ ok: true, diagnostics: [] });
	});
});

describe("spellkave_define_condition writes what its text states", () => {
	it.each([
		{},
		{ stacking_rule: "w/stacking/single" },
		{ remove_time_policy: "w/remove_policy/lifetime" },
	])("refuses an omitted reference pair on bound tools: %j", async (references) => {
		const { call, rows } = setup();
		await expect(call("spellkave_define_condition", { bundle: "w", id: "missing", ...references })).rejects.toThrow(/own bundle.*inline/);
		expect(rows("condition_definitions")).toEqual([]);
	});

	const modifier = { id: "m", applies_to: "", modifier_expression_source: "let bonus = 2; bonus" };

	it("writes explicit references with the remaining defaults and names condition_definition_id", async () => {
		const { call, rows } = setup();
		expect(await call("spellkave_define_condition", { stacking_rule: "w/stacking/single", remove_time_policy: "w/remove_policy/lifetime", bundle: "w", id: "on_fire" })).toMatchObject({ ok: true, condition_definition_id: "w/on_fire" });
		expect(rows("condition_definitions")[0]).toMatchObject({
			display_name: "On Fire",
			stacking_rule: "w/stacking/single",
			remove_time_policy: "w/remove_policy/lifetime",
			gate_predicate_source: "",
			modifier_template_id: "",
			observable: true,
		});
	});

	it("parses gates and modifier expressions: Bool gates, let-bound values (MF-VAL-201, MF-VAL-204)", async () => {
		const { call, codes } = setup();
		const condition = (args: object) => call("spellkave_define_condition", { stacking_rule: "w/stacking/single", remove_time_policy: "w/remove_policy/lifetime", bundle: "w", id: "c", ...args });
		expect(codes(await condition({ gate_predicate_source: "1" }))).toContain("fatal:MF-VAL-201");
		expect(await condition({ gate_predicate_source: "actor.has_capability('w/sight') == false" })).toMatchObject({ ok: true });
		expect(codes(await condition({ modifiers: [{ ...modifier, modifier_expression_source: "2" }] }))).toContain("fatal:MF-VAL-204");
		expect(codes(await condition({ modifiers: [{ ...modifier, predicate_source: "1" }] }))).toContain("fatal:MF-VAL-201");
		expect(await condition({ modifiers: [{ ...modifier, predicate_source: "1 == 1", delta_kind: "Replace", replace_template_id: "w/none" }] })).toMatchObject({ ok: true, diagnostics: [] });
	});

	it("checks capability, implied-condition and modifier references, not policy or stacking ids", async () => {
		const { call, codes } = setup();
		const condition = (args: object) => call("spellkave_define_condition", { stacking_rule: "w/stacking/single", remove_time_policy: "w/remove_policy/lifetime", bundle: "w", id: "c", ...args });
		expect(codes(await condition({ grants_capability_while_active: ["w/none"] }))).toContain("fatal:MF-VAL-316");
		expect(codes(await condition({ suppresses_capability_while_active: ["w/none"] }))).toContain("fatal:MF-VAL-316");
		expect(codes(await condition({ implies: ["w/none"] }))).toContain("fatal:MF-VAL-226");
		expect(codes(await condition({ modifier_template_id: "w/none" }))).toContain("fatal:MF-VAL-101");
		expect(await condition({ remove_time_policy: "w/none", stacking_rule: "w/none" })).toMatchObject({ ok: true, diagnostics: [] });
		const targeted = setup(emptyTarget());
		expect(await targeted.call("spellkave_define_condition", { stacking_rule: "w/stacking/single", remove_time_policy: "w/remove_policy/lifetime", bundle: "w", id: "c", implies: ["w/none"] })).toMatchObject({ ok: true });
	});

	it("hooks need a known event_kind and an expression_source, which is stored unparsed (MF-VAL-206, MF-VAL-209)", async () => {
		const { call, codes } = setup();
		const hook = (h: object) => call("spellkave_define_condition", { stacking_rule: "w/stacking/single", remove_time_policy: "w/remove_policy/lifetime", bundle: "w", id: "c", hooks: [h] });
		expect(codes(await hook({ event_kind: "none", expression_source: "1" }))).toContain("fatal:MF-VAL-206");
		expect(codes(await hook({ event_kind: "Layer2.ResourceDelta" }))).toContain("fatal:MF-VAL-209");
		expect(await hook({ event_kind: "Layer2.ResourceDelta", expression_source: "((", detail_filter_source: "((" })).toMatchObject({ ok: true });
	});

	it("remove_policy and stacking write their rows under the given ids and set the condition's columns", async () => {
		const { call, rows, codes } = setup();
		const written = await call("spellkave_define_condition", {
			bundle: "w",
			id: "c",
			remove_policy: { id: "w/remove_policy/on_save", remove_predicate_source: "((" },
			stacking: { id: "core/stacking/refresh", stack_count_outcome_source: "((", expires_at_tick_outcome_source: "((" },
		});
		expect(written.ok).toBe(true);
		expect(codes(written)).toEqual(["warning:MF-VAL-291"]);
		expect(rows("condition_definitions")[0]).toMatchObject({
			remove_time_policy: "w/remove_policy/on_save",
			stacking_rule: "core/stacking/refresh",
		});
		expect(rows("condition_remove_policy_definitions")[0]).toMatchObject({ bundle_id: "w", display_name: "W Remove Policy On Save" });
		expect(rows("stacking_discipline_definitions")[0]).toMatchObject({ bundle_id: "w" });
		await expect(
			call("spellkave_define_condition", { stacking_rule: "w/stacking/single", bundle: "w", id: "d", remove_time_policy: "a", remove_policy: { id: "b", remove_predicate_source: "1 == 1" } }),
		).rejects.toThrow(/`remove_time_policy`/);
		await expect(
			call("spellkave_define_condition", {
				remove_time_policy: "w/remove_policy/lifetime",
				bundle: "w",
				id: "d",
				stacking_rule: "a",
				stacking: { id: "b", stack_count_outcome_source: "1", expires_at_tick_outcome_source: "1" },
			}),
		).rejects.toThrow(/`stacking_rule`/);
	});

	it("names its single modifier, needs modifier_template_id for several, and keeps omitted rows on a re-run", async () => {
		const { call, rows } = setup();
		expect(await call("spellkave_define_condition", { stacking_rule: "w/stacking/single", remove_time_policy: "w/remove_policy/lifetime", bundle: "w", id: "one", modifiers: [modifier] })).toMatchObject({ ok: true });
		expect(rows("condition_definitions")[0]).toMatchObject({ modifier_template_id: "w/m" });
		const two = [{ ...modifier, id: "x" }, { ...modifier, id: "y" }];
		await expect(call("spellkave_define_condition", { stacking_rule: "w/stacking/single", remove_time_policy: "w/remove_policy/lifetime", bundle: "w", id: "two", modifiers: two })).rejects.toThrow(/`modifier_template_id`/);
		expect(
			await call("spellkave_define_condition", {
				stacking_rule: "w/stacking/single",
				bundle: "w",
				id: "two",
				tags: ["w.a"],
				modifier_template_id: "w/x",
				modifiers: two,
				remove_policy: { id: "w/rp", remove_predicate_source: "1 == 1" },
			}),
		).toMatchObject({ ok: true });
		expect(await call("spellkave_define_condition", { stacking_rule: "w/stacking/single", remove_time_policy: "w/remove_policy/lifetime", bundle: "w", id: "two", modifiers: [two[0]] })).toMatchObject({ ok: true });
		expect(rows("condition_definition_tag")).toEqual([]);
		expect(rows("modifier_templates").map((row) => row.modifier_template_id).sort()).toEqual(["w/m", "w/x", "w/y"]);
		expect(rows("condition_remove_policy_definitions")).toHaveLength(1);
		expect(rows("condition_definitions").find((row) => row.condition_definition_id === "w/two")).toMatchObject({
			remove_time_policy: "w/remove_policy/lifetime",
			modifier_template_id: "w/x",
		});
	});
});

describe("spellkave_define_niche writes what its text states", () => {
	it("writes a place niche and names niche_id; '' passes as description", async () => {
		const { call, rows } = setup();
		expect(await call("spellkave_define_niche", { bundle: "w", id: "trap/plate", description: "" })).toMatchObject({ ok: true, niche_id: "w/trap/plate" });
		expect(rows("niche_definitions")[0]).toMatchObject({ provider: "place", display_name: "Trap Plate", predicate_source: "" });
	});

	it("needs exactly one of node and edge, checks visibility, not the node (MF-VAL-337)", async () => {
		const { call, rows, codes } = setup();
		const niche = (attachments: object[]) => call("spellkave_define_niche", { bundle: "w", id: "n", description: "d", attachments });
		await expect(niche([{ node: "w/a", edge: 1 }])).rejects.toThrow(/`attachments`/);
		await expect(niche([{}])).rejects.toThrow(/`attachments`/);
		expect(codes(await niche([{ node: "w/a", visibility: "Secret" }]))).toContain("fatal:MF-VAL-337");
		expect(await niche([{ node: "w/none" }, { edge: 7, visibility: "Hidden" }])).toMatchObject({ ok: true, diagnostics: [] });
		expect(rows("spatial_niche_attachments")[0]).toMatchObject({ visibility: "Public", condition_bool: true, ecological_invariant: false });
	});

	it("predicate_source is a Bool DSL condition (MF-VAL-201)", async () => {
		const { call, codes } = setup();
		expect(codes(await call("spellkave_define_niche", { bundle: "w", id: "n", description: "d", predicate_source: "1" }))).toContain("fatal:MF-VAL-201");
	});

	it("a re-run replaces the row, its tags and all its attachments", async () => {
		const { call, rows } = setup();
		await call("spellkave_define_niche", { bundle: "w", id: "n", description: "d", tags: ["w.a"], attachments: [{ node: "w/a" }, { node: "w/b" }] });
		expect(await call("spellkave_define_niche", { bundle: "w", id: "n", description: "d" })).toMatchObject({ ok: true, rows_replaced: 4 });
		expect([...rows("niche_definition_tag"), ...rows("spatial_niche_attachments")]).toEqual([]);
	});
});

describe("spellkave_define_session writes what its text states", () => {
	it("writes the row with its defaults and names session_def_id", async () => {
		const { call, rows } = setup();
		expect(await call("spellkave_define_session", { bundle: "w", id: "ritual" })).toMatchObject({ ok: true, session_def_id: "w/ritual" });
		expect(rows("session_definitions")[0]).toMatchObject({
			turn_rule: "Sequential",
			visibility_policy: "Public",
			round_duration_ms: "0",
			auto_join_on_targeting: false,
			termination_pred: "",
			busy_allow_pred: null,
			busy_break_pred: null,
		});
	});

	it("checks turn_scheduler_id, participants_pred and turn_eligibility_pred only", async () => {
		const { call, codes } = setup();
		const session = (args: object) => call("spellkave_define_session", { bundle: "w", id: "s", ...args });
		expect(codes(await session({ turn_scheduler_id: "w/none" }))).toContain("fatal:MF-VAL-241");
		expect(codes(await session({ participants_pred: "((" }))).toContain("fatal:MF-VAL-398");
		expect(codes(await session({ turn_eligibility_pred: "((" }))).toContain("fatal:MF-VAL-334");
		expect(codes(await session({ turn_eligibility_pred: "world.tick > 1" }))).toContain("fatal:MF-VAL-334");
		expect(await session({ turn_eligibility_pred: "actor.status('w/prone') == false" })).toMatchObject({ ok: true });
		expect(
			await session({
				turn_rule: "Other",
				visibility_policy: "Other",
				termination_pred: "((",
				winner_predicate: "((",
				busy_allow_pred: "((",
				busy_break_pred: "((",
				on_terminate: "w/none",
				legal_moves_csv: "w/none",
				initial_state: "{",
				stakes_required: "x",

			}),
		).toMatchObject({ ok: true, diagnostics: [] });
	});

	it("a turn_scheduler row written with spellkave_write_rows satisfies turn_scheduler_id", async () => {
		const { call } = setup();
		await call("spellkave_write_rows", {
			bundle: "w",
			kind: "turn_scheduler",
			rows: [{ id: "w/initiative", bundle_id: "w", active: true, scheduler_kind: "round_robin" }],
		});
		expect(await call("spellkave_define_session", { bundle: "w", id: "s", turn_scheduler_id: "w/initiative" })).toMatchObject({ ok: true });
	});

	it("a re-run replaces the row, resetting omitted fields", async () => {
		const { call, rows } = setup();
		await call("spellkave_define_session", { bundle: "w", id: "s", round_duration_ms: 6000 });
		expect(await call("spellkave_define_session", { bundle: "w", id: "s" })).toMatchObject({ ok: true, rows_replaced: 1 });
		expect(rows("session_definitions")).toMatchObject([{ round_duration_ms: "0" }]);
	});
});

describe("spellkave_define_trace_kind writes what its text states", () => {
	it("writes the row with its defaults and names kind_id; schema_json is not checked", async () => {
		const { call, rows } = setup();
		expect(await call("spellkave_define_trace_kind", { bundle: "w", id: "trace/slime_trail", schema_json: "{" })).toMatchObject({
			ok: true,
			kind_id: "w/trace/slime_trail",
		});
		expect(rows("trace_kind_definitions")[0]).toMatchObject({ location_kinds: "place_node", description: "", perceptible_for_ticks: null });
	});

	it("checks location_kinds and the place nodes (MF-VAL-251, MF-VAL-101)", async () => {
		const { call, codes } = setup();
		const bad = await call("spellkave_define_trace_kind", { bundle: "w", id: "t", location_kinds: "room" });
		expect(codes(bad)).toContain("fatal:MF-VAL-251");
		expect(bad.diagnostics?.[0]?.message).toContain("place_node, place_edge, place_graph, trace, entity, any");
		expect(codes(await call("spellkave_define_trace_kind", { bundle: "w", id: "t", places: [{ node: "w/none" }] }))).toContain("fatal:MF-VAL-101");
	});

	it("a re-run replaces the row and all its places", async () => {
		const { call, rows } = setup();
		await call("spellkave_author_place", { bundle: "w", nodes: [{ id: "w/a", name: "A" }, { id: "w/b", name: "B" }], edges: [] });
		await call("spellkave_define_trace_kind", { bundle: "w", id: "t", places: [{ node: "w/a" }, { node: "w/b" }] });
		expect(await call("spellkave_define_trace_kind", { bundle: "w", id: "t", places: [{ node: "w/a" }] })).toMatchObject({ ok: true, rows_replaced: 3 });
		expect(rows("place_node_traces")).toEqual([{ node_id: "w/a", trace_kind_id: "w/t" }]);
	});
});

/** A target serving the rows another workspace holds, so a reference can exist only in the target. */
const targetHolding = (source: ReturnType<typeof setup>, kind: AuthorTarget["kind"]): AuthorTarget => ({
	kind,
	lookup: (rowKind) => source.rows(rowKind) as never,
	resolveRef: (rowKind, id) => source.rows(rowKind).some((row) => Object.values(row).includes(id)),
	applyBatch: async () => {
		throw new Error("read only");
	},
});

describe("shared texts of the rule-definition tools", () => {
	it("a first write to a new bundle adds its header with depends_on [] and counts it in rows_added", async () => {
		const { call, rows } = setup();
		expect(await call("spellkave_define_session", { bundle: "w", id: "s" })).toMatchObject({ ok: true, rows_added: 2 });
		expect(rows("bundles")).toMatchObject([{ bundle_id: "w", depends_on: [], tag_prefixes: [{ prefix: "w" }] }]);
		expect(await call("spellkave_define_session", { bundle: "w", id: "t" })).toMatchObject({ ok: true, rows_added: 1 });
	});

	it("a tag whose namespace the header does not declare gets MF-VAL-298, without a '.' also MF-VAL-297", async () => {
		const { call, codes } = setup();
		const tagged = (tags: string[]) => call("spellkave_define_condition", { stacking_rule: "w/stacking/single", remove_time_policy: "w/remove_policy/lifetime", bundle: "w", id: "c", tags });
		expect(await tagged(["w.x"])).toMatchObject({ ok: true, diagnostics: [] });
		const foreign = await tagged(["zz.x"]);
		expect(foreign.ok).toBe(true);
		expect(codes(foreign)).toEqual(["warning:MF-VAL-298"]);
		expect(codes(await tagged(["x"]))).toEqual(["warning:MF-VAL-297", "warning:MF-VAL-298"]);
	});

	it("a header from spellkave_define_bundle declares no tag namespace", async () => {
		const { call, codes } = setup();
		await call("spellkave_define_bundle", { bundle_id: "w", depends_on: [] });
		const own = await call("spellkave_define_condition", { stacking_rule: "w/stacking/single", remove_time_policy: "w/remove_policy/lifetime", bundle: "w", id: "c", tags: ["w.x"] });
		expect(own.ok).toBe(true);
		expect(codes(own)).toEqual(["warning:MF-VAL-298"]);
		expect(await call("spellkave_define_resource", { bundle: "w", id: "hp", min_value: 0, max_value: 1, tags: ["w.x"] })).toMatchObject({ ok: false });
	});
});

describe("what the rule-definition texts state about re-runs and ids", () => {
	const modifier = { id: "pen", applies_to: "", modifier_expression_source: "let bonus = 2; bonus" };

	it("initial_value seeds no instance; spellkave_place resources does", async () => {
		const { call, rows } = setup();
		await call("spellkave_author_place", { bundle: "w", nodes: [{ id: "w/a", name: "A" }], edges: [] });
		await call("spellkave_define_resource", { bundle: "w", id: "hp", min_value: 0, max_value: 30, initial_value: 30 });
		await call("spellkave_define_entity_type", { bundle: "w", id: "goblin" });
		const place = { as: "entity", bundle: "w", kind: "item", entity_def: "w/goblin", at: "w/a", entity_key: "w/g" };
		expect(await call("spellkave_place", place)).toMatchObject({ ok: true });
		expect(rows("object_state")).toEqual([]);
		expect(await call("spellkave_place", { ...place, resources: [{ resource: "w/hp", value: 30 }] })).toMatchObject({ ok: true });
		expect(rows("object_state")).toMatchObject([{ entity_key: "w/g", state_id: "w/hp", value_int: 30 }]);
	});

	it("a remove policy id outside the bundle's namespace gets the warning MF-VAL-291", async () => {
		const { call, codes } = setup();
		const written = await call("spellkave_define_condition", { stacking_rule: "w/stacking/single", bundle: "w", id: "c", remove_policy: { id: "zz/rp", remove_predicate_source: "1 == 1" } });
		expect(written.ok).toBe(true);
		expect(codes(written)).toEqual(["warning:MF-VAL-291"]);
	});

	it("a condition re-run with explicit references keeps the inline vocabulary rows", async () => {
		const { call, rows } = setup();
		await call("spellkave_define_condition", {
			bundle: "w",
			id: "c",
			remove_policy: { id: "w/rp", remove_predicate_source: "1 == 1" },
			stacking: { id: "w/st", stack_count_outcome_source: "1", expires_at_tick_outcome_source: "1" },
		});
		const before = rows("condition_definitions");
		await expect(call("spellkave_define_condition", { bundle: "w", id: "c" })).rejects.toThrow(/stacking_rule.*inline.*stacking/);
		expect(rows("condition_definitions")).toEqual(before);
		expect(await call("spellkave_define_condition", { stacking_rule: "w/stacking/single", remove_time_policy: "w/remove_policy/lifetime", bundle: "w", id: "c", tags: ["w.x"] })).toMatchObject({ ok: true });
		expect(rows("condition_definitions")[0]).toMatchObject({
			remove_time_policy: "w/remove_policy/lifetime",
			stacking_rule: "w/stacking/single",
		});
		expect(rows("condition_remove_policy_definitions")).toHaveLength(1);
		expect(rows("stacking_discipline_definitions")).toHaveLength(1);
	});

	it("modifier ids are per bundle: a second condition's modifier with the same id replaces the first", async () => {
		const { call, rows } = setup();
		await call("spellkave_define_condition", { stacking_rule: "w/stacking/single", remove_time_policy: "w/remove_policy/lifetime", bundle: "w", id: "a", modifiers: [modifier] });
		const second = await call("spellkave_define_condition", {
			stacking_rule: "w/stacking/single", remove_time_policy: "w/remove_policy/lifetime",
			bundle: "w",
			id: "b",
			modifiers: [{ ...modifier, modifier_expression_source: "let bonus = 5; bonus" }],
		});
		expect(second).toMatchObject({ ok: true, rows_replaced: 1 });
		expect(rows("modifier_templates")).toMatchObject([{ modifier_template_id: "w/pen", modifier_expression_source: "let bonus = 5; bonus" }]);
		expect(rows("condition_definitions").map((row) => row.modifier_template_id)).toEqual(["w/pen", "w/pen"]);
	});

	it("a niche re-run deletes every attachment with its niche id, spellkave_write_rows rows included", async () => {
		const { call, rows } = setup();
		await call("spellkave_define_niche", { bundle: "w", id: "n", description: "d", attachments: [{ node: "w/a" }] });
		await call("spellkave_write_rows", {
			bundle: "x",
			kind: "spatial_niche_attachments",
			rows: [{ ...rows("spatial_niche_attachments")[0], bundle_id: "x", place_node_id: "w/b" }],
		});
		expect(rows("spatial_niche_attachments")).toHaveLength(2);
		expect(await call("spellkave_define_niche", { bundle: "w", id: "n", description: "d" })).toMatchObject({ ok: true, rows_replaced: 3 });
		expect(rows("spatial_niche_attachments")).toEqual([]);
	});

	it("an action over 5000 ms that names its session gets the warning MF-VAL-302", async () => {
		const { call, codes } = setup();
		await call("spellkave_define_capability", { bundle: "w", id: "c", actor_kind: "entity", description: "" });
		await call("spellkave_define_session", { bundle: "w", id: "s" });
		const long = await call("spellkave_define_action", {
			bundle: "w",
			id: "long",
			required_capability: "w/c",
			on_success: "w/none",
			cost_time_ms: 6000,
			session_def_id: "w/s",
		});
		expect(long.ok).toBe(true);
		expect(codes(long)).toContain("warning:MF-VAL-302");
	});
});

describe("roll tables and the DSL draw", () => {
	it("an outcome template in the scratch workspace satisfies an 'outcome_graph' entry", async () => {
		const { call } = setup();
		await call("spellkave_write_rows", {
			bundle: "w",
			kind: "outcome_templates",
			rows: [{ outcome_template_id: "w/o", bundle_id: "w", display_name: "O", outcome_bool: true, manipulation_action_id: "" }],
		});
		expect(await call("spellkave_define_roll_table", { bundle: "w", id: "g", result_kind: "outcome_graph", entries: [{ result_ref: "w/o" }] })).toMatchObject({ ok: true });
	});

	it("roll_table('<id>') draws from an 'int' table and refuses a 'text' one", async () => {
		const { call } = setup();
		await call("spellkave_define_roll_table", { bundle: "w", id: "i", result_kind: "int", entries: [{ result_ref: "10", weight: 2 }, { result_ref: "20" }] });
		await call("spellkave_define_roll_table", { bundle: "w", id: "t", result_kind: "text", entries: [{ result_ref: "sword" }] });
		const draw = (id: string, kind: string) => call("spellkave_eval", { expression: `roll_table('${id}')`, kind, dice: [7] });
		expect((await draw("w/i", "int")).value).toEqual({ type: "Int", value: 10 });
		expect((await draw("w/t", "int")).rejection).toMatchObject({ kind: "non_uniform_roll_table_entry" });
		expect((await draw("w/t", "text")).rejection).toMatchObject({ kind: "parse_error" });
	});
});

describe("references that exist only in the active target", () => {
	for (const kind of ["local", "live"] as const) {
		it(`a ${kind} target's turn scheduler, modifier template and outcome template resolve without copying them`, async () => {
			const source = setup();
			await source.call("spellkave_write_rows", {
				bundle: "w",
				kind: "turn_scheduler",
				rows: [{ id: "w/initiative", bundle_id: "w", active: true, scheduler_kind: "round_robin" }],
			});
			await source.call("spellkave_define_condition", { stacking_rule: "w/stacking/single", remove_time_policy: "w/remove_policy/lifetime", bundle: "w", id: "src", modifiers: [{ id: "m", applies_to: "", modifier_expression_source: "let bonus = 2; bonus" }] });
			await source.call("spellkave_write_rows", {
				bundle: "w",
				kind: "outcome_templates",
				rows: [{ outcome_template_id: "w/o", bundle_id: "w", display_name: "O", outcome_bool: true, manipulation_action_id: "" }],
			});
			const session = setup(targetHolding(source, kind));
			expect(await session.call("spellkave_define_session", { bundle: "w", id: "s", turn_scheduler_id: "w/initiative" })).toMatchObject({ ok: true });
			expect(session.rows("turn_scheduler")).toEqual([]);
			const condition = setup(targetHolding(source, kind));
			expect(await condition.call("spellkave_define_condition", { stacking_rule: "w/stacking/single", remove_time_policy: "w/remove_policy/lifetime", bundle: "w", id: "c", modifier_template_id: "w/m" })).toMatchObject({ ok: true });
			expect(condition.rows("modifier_templates")).toEqual([]);
			const table = setup(targetHolding(source, kind));
			expect(
				await table.call("spellkave_define_roll_table", { bundle: "w", id: "g", result_kind: "outcome_graph", entries: [{ result_ref: "w/o" }] }),
			).toMatchObject({ ok: true });
			expect(table.rows("outcome_templates")).toEqual([]);
		});
	}

	it("a trace place resolves to a local target's node of a bundle the scratch workspace holds, never to a live target's", async () => {
		const source = setup();
		await source.call("spellkave_author_place", { bundle: "w", nodes: [{ id: "w/a", name: "A" }], edges: [] });
		const trace = async (target: AuthorTarget, bundle: string) => {
			const { call, codes } = setup(target);
			return codes(await call("spellkave_define_trace_kind", { bundle, id: "t", places: [{ node: "w/a" }] }));
		};
		expect(await trace(targetHolding(source, "local"), "w")).toEqual([]);
		expect(await trace(targetHolding(source, "local"), "x")).toContain("fatal:MF-VAL-101");
		expect(await trace(targetHolding(source, "live"), "w")).toContain("fatal:MF-VAL-101");
	});
});
