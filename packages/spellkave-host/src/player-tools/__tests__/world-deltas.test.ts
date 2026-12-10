import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import { snapshotDbFromRows, type RowFixtureTables, type FixtureRow } from "@spellkave/world-client/testing";
// ADR-0083 Stage 2 (piggyback delta channel) — proves the registry wrapper
// (`withWorldDeltas` in tools.ts, backed by `delta-tracker.ts`'s
// `createDeltaTracker`) against the actual wired tool surface, not the
// tracker in isolation: baseline priming stays quiet (D-5), a wholesale
// rematerialization with identical semantic content stays QUIET (the
// operator-review refinement's central "stay calm" guarantee — a semantic
// fingerprint, not row/handle identity, is what makes this possible), and a
// move receipt no longer resends `actor_snapshot` (D-3.2, W1's companion
// strip).
//
// ADR-0093 D-3 (2026-08-06, amends the shape above): the channel is now
// TRIMMED to changes attributable to the carrying call's OWN receipt — a
// successful own move or manipulate. `spellkave_self_states` (a pure read,
// no receipt) is this file's canonical NON-attributable fixture from here
// on: several tests below that used to prove a self_states call surfaces a
// real domain change now prove the OPPOSITE — the change is real, the
// tracker's cursor advances past it (never double-reported later), but
// `world_deltas` reports nothing, because nothing about a plain read's own
// result explains the change. The `spellkave_move` fixtures stay the file's
// attributable case; one test below extends that fixture to show `self`
// (not just `scene`) rides on an attributable call too — the trim is
// domain-wide, not scene-only.
//
// Calling `createSpellkaveTools`/`createSpellkaveTools(...).find(...)` fresh
// per assertion (the `toolByName` idiom other test files in this directory
// use) would prime a NEW tracker on every call — this file grabs the tool
// reference ONCE per test and calls `.execute` on that SAME reference across
// turns, matching how a real session reuses one bound tool.

import { asEntityRef, type SnapshotDb } from "@spellkave/world-client";
import { describe, expect, it } from "vitest";
import { createCompanionWorldDeltaSource, createDeltaTracker } from "@spellkave/play-tools";
import { dispatchGate } from "./helpers/dispatch-gate";
import type { SpellkaveCompanionTool as AgentTool } from "../tools";

import { createSpellkaveTools, type SpellkaveToolContext } from "../tools";

function makeDb(parts: RowFixtureTables): SnapshotDb {
	return snapshotDbFromRows({
		entity_tag: [],
		entity_tag_coverage: [{ status: "complete", projectionVersion: 1 }],
		...parts,
	});
}

// SDK inputs are caller-scoped epoch-3 projections; no fixture derives offers.
function actionRow(actionId: string): FixtureRow<"manipulation_available_action"> {
	return { perceiverEntityId: 11n, actionId, templateIds: [], nicheIds: [] };
}

function baseFixture(): {
	db: SnapshotDb;
	actionRows: FixtureRow<"manipulation_available_action">[];
	hpRow: FixtureRow<"owned_object_state">;
} {
	const actionRows = [actionRow("core/attack")];
	const hpRow: FixtureRow<"owned_object_state"> = {
		key: "1",
		targetKind: "entity",
		targetId: "11",
		stateId: "srd/hp",
		value: { tag: "Int", value: 11n },
		setAtTick: 1n,
	};
	const db = makeDb({
		world_time: [{ tick: 1n }],
		directly_controlled_actor_spatial_location: [{ entityId: 11n, placeNodeId: "tavern" }],
		actor_spatial_location: [{ entityId: 11n, placeNodeId: "tavern" }],
		manifest_authored_entity_coverage: [{ status: "complete", projectionVersion: 1 }],
		manifest_authored_entity: [],
		manipulation_context: [{ perceiverEntityId: 11n, schemaVersion: 1, revision: 1n, ready: true }],
		manipulation_available_action: actionRows,
		manipulation_observed_target: [{
			perceiverEntityId: 11n, targetFactId: "target:11:entity:99",
			targetRef: { tag: "Entity", value: 99n }, nicheIds: [],
		}],
		outcome_template: [
			{ outcomeTemplateId: "attack", manipulationActionId: "core/attack" },
			{ outcomeTemplateId: "bandage", manipulationActionId: "core/bandage" },
		],
		action_definition: [
			{ actionId: "core/attack", displayName: "Melee Attack" },
			{ actionId: "core/bandage", displayName: "Bandage Wound" },
		],
		owned_object_state: [hpRow],
		resource_definition: [
			{ resourceDefinitionId: "srd/hp", displayName: "Hit Points", valueKind: "int" },
		],
		resource_definition_tag: [],
		entity: [
			{
				entityId: 99n,
				name: "Slime Scout",
				entityDefId: "test/slime",
				kind: "actor",
				quantity: 1n,
			},
		],
		entity_tag: [],
		affordance_template: [
			{ templateId: "test/attack", displayName: "Melee Attack", capabilityId: "" },
			{ templateId: "test/bandage", displayName: "Bandage Wound", capabilityId: "" },
			{ templateId: "test/walk/affordance", displayName: "Take road", capabilityId: "" },
		],
		entity_containment: [],
		trace: [],
	});
	return { db, actionRows, hpRow };
}

function boundSelfStatesTool(context: SpellkaveToolContext): AgentTool {
	const found = createSpellkaveTools(sessionInvocation(context)).find((t) => t.name === "spellkave_self_states");
	if (!found) throw new Error("tool not found: spellkave_self_states");
	return found as AgentTool;
}

describe("ADR-0083 Stage 2: world_deltas piggyback channel", () => {
	it("baseline priming: the first call after construction reports no world_deltas (D-5)", async () => {
		const { db } = baseFixture();
		const context: SpellkaveToolContext = { db, act: { actorId: "11" } };
		const selfStates = boundSelfStatesTool(context);

		const first = await selfStates.execute("c1", {});

		expect((first.details as { world_deltas?: unknown }).world_deltas).toBeUndefined();
		expect(first.content).toHaveLength(1);
	});

	it("reports a semantic action addition from epoch-3 rows on an attributable sample", () => {
		const { db, actionRows } = baseFixture();
		const tracker = createDeltaTracker(() => db, () => asEntityRef("11"));
		expect(tracker.diffAndAdvance({ receiptAttributable: true })).toBeNull();
		actionRows.push(actionRow("core/bandage"));
		expect(tracker.diffAndAdvance({ receiptAttributable: true })).toEqual({
			affordance: { added: ["Bandage Wound"], removed: [], more: 0 },
		});
		expect(tracker.diffAndAdvance({ receiptAttributable: true })).toBeNull();
	});

	it("advances past an unattributable palette change without leaking it to a later receipt", () => {
		const { db, actionRows } = baseFixture();
		const tracker = createDeltaTracker(() => db, () => asEntityRef("11"));
		tracker.diffAndAdvance();
		actionRows.push(actionRow("core/bandage"));
		expect(tracker.diffAndAdvance({ receiptAttributable: false })).toBeNull();
		expect(tracker.diffAndAdvance({ receiptAttributable: true })).toBeNull();
	});

	it("ignores rematerialized row identities and context revisions with the same palette", () => {
		const { db, actionRows } = baseFixture();
		const source = createCompanionWorldDeltaSource(() => db, () => asEntityRef("11"));
		const tracker = createDeltaTracker(() => db, () => asEntityRef("11"));
		tracker.diffAndAdvance();
		expect(source.sample().affordance).toEqual([
			{ fingerprint: "action:core/attack", name: "Melee Attack" },
			{ fingerprint: "target:target:11:entity:99", name: "entity:99" },
		]);
		actionRows.splice(0, actionRows.length, actionRow("core/attack"));
		Object.assign(db, snapshotDbFromRows({
			manipulation_context: [{ perceiverEntityId: 11n, schemaVersion: 1, revision: 42n, ready: true }],
			manipulation_observed_target: [{
				perceiverEntityId: 11n, targetFactId: "target:11:entity:99",
				targetRef: { tag: "Entity", value: 99n }, nicheIds: [],
			}],
		}));
		expect(tracker.diffAndAdvance({ receiptAttributable: true })).toBeNull();
		// Positive control: this same reader/tracker must observe a semantic removal.
		actionRows.length = 0;
		expect(tracker.diffAndAdvance({ receiptAttributable: true })).toEqual({
			affordance: { added: [], removed: ["Melee Attack"], more: 0 },
		});
	});

	it("ADR-0093 D-3: a self-state change (HP 11 -> 9) is real but reports NOTHING on a non-attributable call (was: surfaced via `self`, #1936/G-2 — now trimmed to push, the exact mechanism finding #98's regression probe migrates to)", async () => {
		const { db, hpRow } = baseFixture();
		const context: SpellkaveToolContext = { db, act: { actorId: "11" } };
		const selfStates = boundSelfStatesTool(context);

		await selfStates.execute("c1", {});

		hpRow.value = { tag: "Int", value: 9n };
		const second = await selfStates.execute("c2", {});

		expect((second.details as { world_deltas?: unknown }).world_deltas).toBeUndefined();
	});

	it("ADR-0093 D-3: a self-state change DOES ride world_deltas.self on a receipt-attributable successful own move (the trim is domain-wide, not scene-only)", async () => {
		const { db, heroLocationRow, hpRow } = moveFixtureWithHp();
		const gate = dispatchGate();
		const context: SpellkaveToolContext = {
			db,
			act: {
				actorId: "1",
				actorClient: {
					// biome-ignore lint/suspicious/noExplicitAny: minimal success-shaped verdict.
					move: async (edgeId: string): Promise<any> => {
						await gate.dispatch();
						return {
							status: "success",
							actor_id: "1",
							edge_id: edgeId,
							from_node_id: "tavern",
							to_node_id: "square",
							lagWarning: false,
							observedAtTick: 1n,
						};
					},
				},
			},
		};
		const tools = createSpellkaveTools(sessionInvocation(context));
		const scene = tools.find((t) => t.name === "spellkave_scene");
		const moveTool = tools.find((t) => t.name === "spellkave_move");
		if (!scene || !moveTool) throw new Error("expected spellkave_scene/spellkave_move");

		const sceneResult = await scene.execute("s", { kind: "exit" });
		const { items } = sceneResult.details as { items: { rev: string; handle: string }[] };
		const pending = moveTool.execute("a", {
			rev: items[0]?.rev ?? "",
			handle: items[0]?.handle ?? "",
		});

		await gate.started;
		heroLocationRow.placeNodeId = "square";
		hpRow.value = { tag: "Int", value: 9n };
		gate.finish();
		const result = await pending;

		const deltas = (
			result.details as {
				world_deltas?: { self?: Array<{ state_id: string; prev: string | null; value: string }> };
			}
		).world_deltas;
		expect(deltas?.self).toEqual([{ state_id: "srd/hp", prev: "11", value: "9" }]);
	});

	it("spellkave_move (rev+handle mode) receipt no longer resends actor_snapshot (D-3.2)", async () => {
		// Same working exit fixture shape as
		// act-observation.test.ts's "spellkave_move (rev+handle mode) reports the
		// destination's authored node_description on a successful move".
		const db = snapshotDbFromRows({
			entity_tag: [],
			entity_tag_coverage: [{ status: "complete", projectionVersion: 1 }],
			world_time: [{ tick: 1n }],
			actor_spatial_location: [{ entityId: 1n, placeNodeId: "tavern" }],
			manifest_authored_entity_coverage: [{ status: "complete", projectionVersion: 1 }],
			manifest_authored_entity: [],
			place_node: [
				{ nodeId: "tavern", placeGraphId: "town", description: "", posPresent: false },
				{
					nodeId: "square",
					placeGraphId: "town",
					description: "A bustling market square.",
					posPresent: false,
				},
			],
			place_graph_definition: [{ placeGraphId: "town", description: "A small town." }],
			place_edge: [{ edgeId: 7n, fromNodeId: "tavern", toNodeId: "square" }],
			affordance_template: [
				{ templateId: "test/walk/affordance", displayName: "Take road", capabilityId: "" },
			],
		});
		const context: SpellkaveToolContext = {
			db,
			act: {
				actorId: "1",
				actorClient: {
					// biome-ignore lint/suspicious/noExplicitAny: stub client returning the full ActorMoveSuccess shape, including the actor_snapshot the tool must strip (W1) — this test exercises the tool surface, not the receipt shape.
					move: async (edgeId: string): Promise<any> => ({
						status: "success",
						actor_id: "1",
						edge_id: edgeId,
						from_node_id: "tavern",
						to_node_id: "square",
						actor_snapshot: {
							place_node_id: "square",
							states: [{ state_id: "srd/hp", display_name: "Hit Points", value: "11" }],
							conditions: [],
						},
						lagWarning: false,
						observedAtTick: 1n,
					}),
				},
			},
		};
		const tools = createSpellkaveTools(sessionInvocation(context));
		const scene = tools.find((t) => t.name === "spellkave_scene");
		const moveTool = tools.find((t) => t.name === "spellkave_move");
		if (!scene || !moveTool) throw new Error("expected spellkave_scene/spellkave_move");

		const sceneResult = await scene.execute("s", { kind: "exit" });
		const { items } = sceneResult.details as { items: { rev: string; handle: string }[] };
		const result = await moveTool.execute("a", {
			rev: items[0]?.rev ?? "",
			handle: items[0]?.handle ?? "",
		});

		const receipt = (result.details as { receipt: { move: Record<string, unknown> } }).receipt;
		expect(receipt.move).not.toHaveProperty("actor_snapshot");
		expect(receipt.move).toMatchObject({
			status: "success",
			to_node_id: "square",
			from_node_id: "tavern",
		});
	});

	// Filter 2 (operator review, 2026-08-04): a two-node world where "tavern"
	// carries a co-located actor (removed after the move away) and "square"
	// carries a different actor (added after arrival) — the shape that would
	// otherwise report a full "old room's stuff gone, new room's stuff here"
	// swap on every single move.
	function moveFixture(): {
		db: SnapshotDb;
		heroLocationRow: FixtureRow<"actor_spatial_location">;
		companionLocationRow: FixtureRow<"actor_spatial_location">;
	} {
		const heroLocationRow: FixtureRow<"actor_spatial_location"> = { entityId: 1n, placeNodeId: "tavern" };
		const companionLocationRow: FixtureRow<"actor_spatial_location"> = { entityId: 22n, placeNodeId: "tavern" };
		const db = snapshotDbFromRows({
			entity_tag_coverage: [{ status: "complete", projectionVersion: 1 }],
			world_time: [{ tick: 1n }],
			actor_spatial_location: [
				heroLocationRow,
				companionLocationRow,
				{ entityId: 99n, placeNodeId: "square" },
			],
			manifest_authored_entity_coverage: [{ status: "complete", projectionVersion: 1 }],
			manifest_authored_entity: [],
			entity: [
				{ entityId: 22n, name: "Old Companion", kind: "actor", quantity: 1n },
				{ entityId: 99n, name: "Slime Scout", kind: "actor", quantity: 1n },
			],
			entity_tag: [],
			place_node: [
				{ nodeId: "tavern", placeGraphId: "town", description: "", posPresent: false },
				{
					nodeId: "square",
					placeGraphId: "town",
					description: "A bustling market square.",
					posPresent: false,
				},
			],
			place_graph_definition: [{ placeGraphId: "town", description: "A small town." }],
			place_edge: [{ edgeId: 7n, fromNodeId: "tavern", toNodeId: "square" }],
			affordance_template: [
				{ templateId: "test/walk/affordance", displayName: "Take road", capabilityId: "" },
			],
			entity_containment: [],
			trace: [],
		});
		return { db, heroLocationRow, companionLocationRow };
	}

	/** ADR-0093 D-3: `moveFixture()` plus an `srd/hp` self-state row for the
	 * connected actor — proves the trim's `self` domain generalization rides
	 * on the SAME receipt-attributable move a scene delta already does,
	 * without a bespoke manipulate-receipt fixture. `SnapshotDb` is a plain
	 * index type (`snapshot.ts`), so layering extra table accessors onto an
	 * already-built `snapshotDbFromRows` result needs no cast. */
	function moveFixtureWithHp(): ReturnType<typeof moveFixture> & {
		hpRow: FixtureRow<"owned_object_state">;
	} {
		const base = moveFixture();
		const hpRow: FixtureRow<"owned_object_state"> = {
			key: "1",
			targetKind: "entity",
			targetId: "1",
			stateId: "srd/hp",
			value: { tag: "Int", value: 11n },
			setAtTick: 1n,
		};
		Object.assign(base.db, snapshotDbFromRows({
			owned_object_state: [hpRow],
			resource_definition: [
				{ resourceDefinitionId: "srd/hp", displayName: "Hit Points", valueKind: "int" },
			],
			resource_definition_tag: [],
			// Self-state reads additionally require this directly controlled body projection.
			directly_controlled_actor_spatial_location: [{ entityId: 1n, placeNodeId: "tavern" }],
		}));
		return { ...base, hpRow };
	}

	it("Filter 2: a successful own move suppresses scene 'removed', keeps 'added'", async () => {
		const { db, heroLocationRow } = moveFixture();
		const gate = dispatchGate();
		const context: SpellkaveToolContext = {
			db,
			act: {
				actorId: "1",
				actorClient: {
					// biome-ignore lint/suspicious/noExplicitAny: minimal success-shaped verdict.
					move: async (edgeId: string): Promise<any> => {
						await gate.dispatch();
						return {
							status: "success",
							actor_id: "1",
							edge_id: edgeId,
							from_node_id: "tavern",
							to_node_id: "square",
							lagWarning: false,
							observedAtTick: 1n,
						};
					},
				},
			},
		};
		const tools = createSpellkaveTools(sessionInvocation(context));
		const scene = tools.find((t) => t.name === "spellkave_scene");
		const moveTool = tools.find((t) => t.name === "spellkave_move");
		if (!scene || !moveTool) throw new Error("expected spellkave_scene/spellkave_move");

		const sceneResult = await scene.execute("s", { kind: "exit" });
		const { items } = sceneResult.details as { items: { rev: string; handle: string }[] };
		const pending = moveTool.execute("a", {
			rev: items[0]?.rev ?? "",
			handle: items[0]?.handle ?? "",
		});

		await gate.started;
		heroLocationRow.placeNodeId = "square";
		gate.finish();
		const result = await pending;

		const deltas = (
			result.details as {
				world_deltas?: { scene?: { added: string[]; removed: string[]; more: number } };
			}
		).world_deltas;
		expect(deltas?.scene).toEqual({ added: ['actor "Slime Scout"'], removed: [], more: 0 });
	});

	it("ADR-0093 D-3: a foreign scene change with no own move now reports NOTHING (was: still reported 'removed' under the pre-D-3 Filter 2 shape)", async () => {
		const { db, companionLocationRow } = moveFixture();
		const context: SpellkaveToolContext = { db, act: { actorId: "1" } };
		const tools = createSpellkaveTools(sessionInvocation(context));
		const scene = tools.find((t) => t.name === "spellkave_scene");
		if (!scene) throw new Error("expected spellkave_scene");

		await scene.execute("s1", {});

		// The OTHER actor leaves — not the connected actor's own move, and
		// `spellkave_scene` is a pure read with no receipt of its own. D-3:
		// this change is real, but no longer attributable to any call's own
		// receipt, so it travels push (P2) instead of this piggyback note.
		companionLocationRow.placeNodeId = "elsewhere";
		const second = await scene.execute("s2", {});

		expect((second.details as { world_deltas?: unknown }).world_deltas).toBeUndefined();
	});
});

function sessionInvocation<Client>(client: Client) { return { host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal, world: { kind: "session" as const, connection: { url: "offline", db: "fixture", profile: undefined }, client } }; }
