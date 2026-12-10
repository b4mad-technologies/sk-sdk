import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import { snapshotDbFromRows, type RowFixtureTables, type FixtureRow } from "@spellkave/world-client/testing";
// #1921: integration-level proof that the observation register is wired
// through the live act-tool dispatch path (not just the pure `observation.ts`
// helpers, covered separately in observation.test.ts) — including the
// authorization boundary: a resource change on a CO-LOCATED but different
// entity must never leak into the acting actor's observation.

import { asEntityRef, type SnapshotDb } from "@spellkave/world-client";
import { describe, expect, it } from "vitest";
import { dispatchGate } from "./helpers/dispatch-gate";
import type { SpellkaveCompanionTool as AgentTool } from "../tools";

import { createSpellkaveTools, type SpellkaveToolContext } from "../tools";

const ACTOR_ID = asEntityRef("1");

function makeDb(parts: RowFixtureTables): SnapshotDb {
	return snapshotDbFromRows({
		entity_tag: [],
		entity_tag_coverage: [{ status: "complete", projectionVersion: 1 }],
		...parts,
	});
}

function toolByName(context: SpellkaveToolContext, name: string): AgentTool {
	const tool = createSpellkaveTools(sessionInvocation(context)).find((t) => t.name === name);
	if (!tool) throw new Error(`tool not found: ${name}`);
	return tool as AgentTool;
}

async function manipulate(
	context: SpellkaveToolContext,
	params: { target_ref?: string; action_id?: string } = {},
) {
	return toolByName(context, "spellkave_manipulate").execute("act", {
		target_ref: params.target_ref ?? "item:9",
		action_id: params.action_id ?? "core/inspect",
	});
}

async function nonManipulationHandle(context: SpellkaveToolContext): Promise<string> {
	const targets = await toolByName(context, "spellkave_affordance_targets").execute("a", {});
	const handle = (targets.details as { items: Array<{ handle: string }> }).items[0]?.handle;
	if (handle === undefined) throw new Error("expected a bounded non-manipulation handle");
	return handle;
}

const DIRECT_MANIPULATION_ROWS = {
	world_time: [{ tick: 1n }],
	manifest_authored_entity_coverage: [{ status: "complete", projectionVersion: 1 }],
	manifest_authored_entity: [],
	// readSelfStates (the before/after resource-delta source) gates on
	// directly_controlled_actor_spatial_location, distinct from the
	// perceiver-scoped visible_affordance rows below.
	directly_controlled_actor_spatial_location: [{ entityId: 1n }],
} satisfies RowFixtureTables;

describe("#1921 observation register — live act-tool dispatch", () => {
	it("spellkave_manipulate reports the acting actor's own resource delta", async () => {
		// Supply before/after reader inputs independently of the fixed dispatch result.
		const heroHp: FixtureRow<"owned_object_state"> = {
			targetKind: "entity",
			targetId: "1",
			stateId: "srd/hp",
			value: { tag: "Int", value: 7n },
			sourceTemplateId: "",
			setAtTick: 0n,
			expiresAtTick: 0n,
			bundleId: "core",
			key: "1",
		};
		const db = makeDb({
			...DIRECT_MANIPULATION_ROWS,
			owned_object_state: [heroHp],
			resource_definition: [
				{ resourceDefinitionId: "srd/hp", displayName: "Hit Points", valueKind: "int" },
			],
		});
		const gate = dispatchGate();
		const context: SpellkaveToolContext = {
			db,
			act: {
				actorId: "1",
				actorClient: {
					manipulate: async <T>(target: string, action: string, _args: string) => {
						await gate.dispatch();
						return {
							status: "success" as const,
							actor_id: ACTOR_ID,
							target_id: target,
							action_id: action,
							snapshot: null as T,
							lagWarning: false,
							observedAtTick: 1n,
						};
					},
				},
			},
		};
		const pending = manipulate(context);
		await gate.started;
		heroHp.value = { tag: "Int", value: 3n };
		gate.finish();
		const result = await pending;
		expect(result.details).toMatchObject({
			receipt: { status: "dispatched", outcome: "accepted" },
			observation: "Hit Points: 7 → 3.",
		});
		expect((result.details as { observation_gap?: string }).observation_gap).toBeUndefined();
	});

	// U1 minimal fix (operator quick-fix 2026-08-04): the manipulate branch's
	// receipt carries a readable `resolution` summary parsed from the SAME
	// provenance.selected_template_ids the receipt already returns, instead of
	// hit/miss being legible only by parsing raw DSL text.
	it("carries a readable resolution summary parsed from provenance.selected_template_ids", async () => {
		const db = makeDb(DIRECT_MANIPULATION_ROWS);
		const context: SpellkaveToolContext = {
			db,
			act: {
				actorId: "1",
				actorClient: {
					manipulate: async <T>(target: string, action: string, _args: string) => ({
						status: "success" as const,
						actor_id: ACTOR_ID,
						target_id: target,
						action_id: action,
						snapshot: null as T,
						provenance: {
							id: "r_manipulate:1:1",
							kind: "Affordance",
							status: "Succeeded",
							subject_id: "1",
							failure_kind: "",
							failure_detail: "",
							selected_template_ids: [
								"srd/attack/melee/affordance",
								"resolution_mode:stochastic:predicate=x",
								"resolution_result:true",
								"resolution_branch:on_success",
								"resolution_consequence:srd/attack/melee/success",
							],
							created_at_tick: 1n,
							bundle_id: "srd",
						},
						lagWarning: false,
						observedAtTick: 1n,
					}),
				},
			},
		};
		const result = await manipulate(context);
		expect(result.details).toMatchObject({
			receipt: {
				status: "dispatched",
				resolution: {
					mode: "stochastic",
					result: "success",
					consequence: "srd/attack/melee/success",
				},
			},
		});
	});

	it("omits `resolution` for a non-stochastic manipulate outcome (no resolution_* lines)", async () => {
		const db = makeDb(DIRECT_MANIPULATION_ROWS);
		const context: SpellkaveToolContext = {
			db,
			act: {
				actorId: "1",
				actorClient: {
					manipulate: async <T>(target: string, action: string, _args: string) => ({
						status: "success" as const,
						actor_id: ACTOR_ID,
						target_id: target,
						action_id: action,
						snapshot: null as T,
						provenance: {
							id: "r_manipulate:1:1",
							kind: "Affordance",
							status: "Succeeded",
							subject_id: "1",
							failure_kind: "",
							failure_detail: "",
							selected_template_ids: ["core/inspect/affordance", "precondition:visibility"],
							created_at_tick: 1n,
							bundle_id: "core",
						},
						lagWarning: false,
						observedAtTick: 1n,
					}),
				},
			},
		};
		const result = await manipulate(context);
		expect(result.details).toMatchObject({ receipt: { status: "dispatched" } });
		expect((result.details as { receipt: Record<string, unknown> }).receipt).not.toHaveProperty(
			"resolution",
		);
		expect(
			(result.details as { receipt: { manipulate?: { player_message?: string } } }).receipt
				.manipulate?.player_message,
		).toBeUndefined();
	});

	it("sk-dms.38: a hit receipt carries player_message 'lands' without printing a template id", async () => {
		const db = makeDb({
			...DIRECT_MANIPULATION_ROWS,
			entity: [{ entityId: 10n, name: "Crypt Warden" }],
			manipulation_context: [
				{ perceiverEntityId: 1n, schemaVersion: 1, revision: 1n, ready: true },
			],
			action_definition: [
				{
					actionId: "srd/attack/melee",
					displayName: "Melee Attack",
					selfOnly: false,
					selfEligible: false,
				},
			],
			outcome_template: [
				{ outcomeTemplateId: "srd/attack/melee/outcome", manipulationActionId: "srd/attack/melee" },
			],
			// The action label comes from the actor-scoped factored context,
			// rather than the retired eager affordance cache.
			manipulation_available_action: [
				{
					actionFactId: "action:1:srd/attack/melee",
					perceiverEntityId: 1n,
					actionId: "srd/attack/melee",
					nicheIds: [],
					templateIds: ["srd/attack/melee/affordance"],
				},
			],
			manipulation_observed_target: [
				{
					targetFactId: "target:1:entity:10",
					nicheIds: [],
					perceiverEntityId: 1n,
					targetRef: { tag: "Entity", value: 10n },
				},
			],
			affordance_template: [
				{
					templateId: "srd/attack/melee/affordance",
					displayName: "Melee Attack",
					capabilityId: "srd/attack",
				},
			],
		});
		const context: SpellkaveToolContext = {
			db,
			act: {
				actorId: "1",
				actorClient: {
					manipulate: async <T>(target: string, action: string, _args: string) => ({
						status: "success" as const,
						actor_id: ACTOR_ID,
						target_id: target,
						action_id: action,
						snapshot: null as T,
						provenance: {
							id: "r_manipulate:1:1",
							kind: "Affordance",
							status: "Succeeded",
							subject_id: "1",
							failure_kind: "",
							failure_detail: "",
							selected_template_ids: [
								"srd/attack/melee/affordance",
								"resolution_mode:stochastic:predicate=x",
								"resolution_result:true",
								"resolution_branch:on_success",
								"resolution_consequence:srd/attack/melee/success",
							],
							created_at_tick: 1n,
							bundle_id: "srd",
						},
						lagWarning: false,
						observedAtTick: 1n,
					}),
				},
			},
		};
		const result = await manipulate(context, {
			target_ref: "entity:10",
			action_id: "srd/attack/melee",
		});
		const message = (result.details as { receipt: { manipulate: { player_message?: string } } })
			.receipt.manipulate.player_message;
		expect(message).toBe("Your Melee Attack lands on Crypt Warden.");
		expect(message).toContain("lands");
		expect(message).not.toContain("srd/attack");
	});

	it("sk-dms.38: a miss receipt carries player_message 'misses'", async () => {
		const db = makeDb({
			...DIRECT_MANIPULATION_ROWS,
			entity: [{ entityId: 10n, name: "Crypt Warden" }],
			manipulation_context: [
				{ perceiverEntityId: 1n, schemaVersion: 1, revision: 1n, ready: true },
			],
			action_definition: [
				{
					actionId: "srd/attack/melee",
					displayName: "Melee Attack",
					selfOnly: false,
					selfEligible: false,
				},
			],
			outcome_template: [
				{ outcomeTemplateId: "srd/attack/melee/outcome", manipulationActionId: "srd/attack/melee" },
			],
			// The action label comes from the actor-scoped factored context,
			// rather than the retired eager affordance cache.
			manipulation_available_action: [
				{
					actionFactId: "action:1:srd/attack/melee",
					perceiverEntityId: 1n,
					actionId: "srd/attack/melee",
					nicheIds: [],
					templateIds: ["srd/attack/melee/affordance"],
				},
			],
			manipulation_observed_target: [
				{
					targetFactId: "target:1:entity:10",
					nicheIds: [],
					perceiverEntityId: 1n,
					targetRef: { tag: "Entity", value: 10n },
				},
			],
			affordance_template: [
				{
					templateId: "srd/attack/melee/affordance",
					displayName: "Melee Attack",
					capabilityId: "srd/attack",
				},
			],
		});
		const context: SpellkaveToolContext = {
			db,
			act: {
				actorId: "1",
				actorClient: {
					manipulate: async <T>(target: string, action: string, _args: string) => ({
						status: "success" as const,
						actor_id: ACTOR_ID,
						target_id: target,
						action_id: action,
						snapshot: null as T,
						provenance: {
							id: "r_manipulate:1:1",
							kind: "Affordance",
							status: "Succeeded",
							subject_id: "1",
							failure_kind: "",
							failure_detail: "",
							selected_template_ids: [
								"srd/attack/melee/affordance",
								"resolution_mode:stochastic:predicate=x",
								"resolution_result:false",
								"resolution_branch:on_failure",
								"resolution_consequence:srd/attack/melee/miss",
							],
							created_at_tick: 1n,
							bundle_id: "srd",
						},
						lagWarning: false,
						observedAtTick: 1n,
					}),
				},
			},
		};
		const result = await manipulate(context, {
			target_ref: "entity:10",
			action_id: "srd/attack/melee",
		});
		expect(
			(result.details as { receipt: { manipulate: { player_message?: string } } }).receipt
				.manipulate.player_message,
		).toBe("Your Melee Attack misses Crypt Warden.");
	});

	it("does NOT leak a co-located but different entity's resource change into the actor's observation (authorization boundary)", async () => {
		// Entity 99 is co-located and its own resource pool changes during the
		// same call, but the acting actor is entity 1 — only entity 1's owned
		// state may back an observation (ADR-0040 perception/range for a third
		// party's state is explicitly out of scope for #1921).
		const heroHp: FixtureRow<"owned_object_state"> = {
			targetKind: "entity",
			targetId: "1",
			stateId: "srd/hp",
			value: { tag: "Int", value: 7n },
			sourceTemplateId: "",
			setAtTick: 0n,
			expiresAtTick: 0n,
			bundleId: "core",
			key: "1",
		};
		const otherEntityCounter: FixtureRow<"owned_object_state"> = {
			targetKind: "entity",
			targetId: "99",
			stateId: "phandelver/escort_stage",
			value: { tag: "Int", value: 1n },
			sourceTemplateId: "",
			setAtTick: 0n,
			expiresAtTick: 0n,
			bundleId: "phandelver",
			key: "2",
		};
		const db = makeDb({
			...DIRECT_MANIPULATION_ROWS,
			owned_object_state: [heroHp, otherEntityCounter],
			resource_definition: [
				{ resourceDefinitionId: "srd/hp", displayName: "Hit Points", valueKind: "int" },
				{
					resourceDefinitionId: "phandelver/escort_stage",
					displayName: "Escort Stage",
					valueKind: "int",
				},
			],
		});
		const gate = dispatchGate();
		const context: SpellkaveToolContext = {
			db,
			act: {
				actorId: "1",
				actorClient: {
					manipulate: async <T>(target: string, action: string, _args: string) => {
						// Only the CO-LOCATED OTHER entity's state changes; the acting
						// actor's own hero HP is untouched.
						await gate.dispatch();
						return {
							status: "success" as const,
							actor_id: ACTOR_ID,
							target_id: target,
							action_id: action,
							snapshot: null as T,
							lagWarning: false,
							observedAtTick: 1n,
						};
					},
				},
			},
		};
		const pending = manipulate(context);
		await gate.started;
		otherEntityCounter.value = { tag: "Int", value: 2n };
		gate.finish();
		const result = await pending;
		expect(result.details).toMatchObject({
			receipt: { status: "dispatched", outcome: "accepted" },
			observation: null,
		});
		const details = result.details as { observation_gap?: string };
		expect(details.observation_gap).toBeDefined();
		expect(JSON.stringify(result.details)).not.toContain("Escort Stage");
		expect(JSON.stringify(result.details)).not.toContain("phandelver/escort_stage");
	});

	it("spellkave_manipulate prefers the authored outcome_template narrative (#1968 B-9) over the resource-delta fallback", async () => {
		const heroHp: FixtureRow<"owned_object_state"> = {
			targetKind: "entity",
			targetId: "1",
			stateId: "srd/hp",
			value: { tag: "Int", value: 7n },
			sourceTemplateId: "",
			setAtTick: 0n,
			expiresAtTick: 0n,
			bundleId: "core",
			key: "1",
		};
		const db = makeDb({
			...DIRECT_MANIPULATION_ROWS,
			owned_object_state: [heroHp],
			resource_definition: [
				{ resourceDefinitionId: "srd/hp", displayName: "Hit Points", valueKind: "int" },
			],
			outcome_template: [
				{
					outcomeTemplateId: "core/inspect/outcome",
					description: "You find nothing of note.",
				},
			],
			entity: [{ entityId: 1n, name: "Lyra" }],
			entity_tag: [],
			target_condition: [],
			manifest_authored_entity_coverage: [{ status: "complete", projectionVersion: 1 }],
			manifest_authored_entity: [],
		});
		const gate = dispatchGate();
		const context: SpellkaveToolContext = {
			db,
			act: {
				actorId: "1",
				actorClient: {
					manipulate: async <T>(target: string, action: string, _args: string) => {
						await gate.dispatch();
						return {
							status: "success" as const,
							actor_id: ACTOR_ID,
							target_id: target,
							action_id: action,
							snapshot: null as T,
							lagWarning: false,
							observedAtTick: 1n,
							provenance: {
								id: "eval:1",
								kind: "Affordance",
								status: "Succeeded",
								subject_id: "1",
								failure_kind: "",
								failure_detail: "",
								selected_template_ids: [
									"core/inspect/affordance",
									"core/inspect/outcome",
									"core/inspect",
								],
								created_at_tick: 1n,
								bundle_id: "core",
							},
						};
					},
				},
			},
		};
		const pending = manipulate(context);
		await gate.started;
		heroHp.value = { tag: "Int", value: 3n };
		gate.finish();
		const result = await pending;
		// The authored narrative wins even though a resource ALSO changed this
		// dispatch — see the tools.ts call-site comment: an authored description
		// that intentionally omits mechanical detail is not second-guessed by a
		// mechanical diff.
		expect(result.details).toMatchObject({
			receipt: { status: "dispatched", outcome: "accepted" },
			observation: "You find nothing of note.",
		});
		expect((result.details as { observation_gap?: string }).observation_gap).toBeUndefined();
	});

	/* retired affordance-handle sensing coverage removed; direct typed sensing is
	 * covered by the sense-context tests. */
	/*
		const db = makeDb({
			world_time: [{ tick: 1n }],
			manifest_authored_entity_coverage: [{ status: "complete", projectionVersion: 1 }],
			manifest_authored_entity: [],
			actor_spatial_location: [{ entityId: 1n, placeNodeId: "graph/a" }],
			target_condition: [],
			entity: [],
			entity_tag: [],
			owned_object_state: [],
			resource_definition: [],
			resource_definition_tag: [],
			place_node: [],
			place_graph_definition: [],
			place_edge: [],
			outcome_template: [
				{ outcomeTemplateId: "core/look/outcome", description: "Dust motes drift in the light." },
			],
			affordance_template: [
				{ templateId: "core/look/affordance", displayName: "Look", capabilityId: "core/sense" },
			],
		});
		const context: SpellkaveToolContext = {
			db,
			act: {
				actorId: "1",
				actorClient: {
					// biome-ignore lint/suspicious/noExplicitAny: minimal success-shaped verdict; the tool only forwards the fields it reads.
					sense: async (queryKind: string, visibilityClass: string): Promise<any> => ({
						status: "success",
						actor_id: ACTOR_ID,
						query_kind: queryKind,
						visibility_class: visibilityClass,
						lagWarning: false,
						observedAtTick: 1n,
						provenance: {
							id: "eval:2",
							kind: "Affordance",
							status: "Succeeded",
							subject_id: "1",
							failure_kind: "",
							failure_detail: "",
							selected_template_ids: ["core/look/affordance", "core/look/outcome"],
							created_at_tick: 1n,
							bundle_id: "core",
						},
					}),
				},
			},
		};
		const handle = await nonManipulationHandle(context);
		const result = await toolByName(context, "spellkave_act_affordance").execute("act", {
			handle,
		});
		expect(result.details).toMatchObject({
			receipt: { status: "dispatched", verb_class: "sensing", outcome: "accepted" },
			observation: "Dust motes drift in the light.",
		});
		expect((result.details as { observation_gap?: string }).observation_gap).toBeUndefined();
	});
	*/

	it("spellkave_move (rev+handle mode) reports the destination's authored node_description on a successful move", async () => {
		// Mirrors scene-tools.test.ts's working "executes exits through the
		// shared canonical affordance dispatcher" fixture shape: a scene exit
		// only survives spellkave_scene's filter once it has a backing
		// materialised movement affordance, not just raw place_edge geometry.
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
					// biome-ignore lint/suspicious/noExplicitAny: minimal success-shaped verdict; the tool only forwards the fields it reads.
					move: async (edgeId: string): Promise<any> => ({
						status: "success",
						actor_id: ACTOR_ID,
						edge_id: edgeId,
						from_node_id: "tavern",
						to_node_id: "square",
						observedAtTick: 1n,
					}),
				},
			},
		};
		const scene = await toolByName(context, "spellkave_scene").execute("scene", { kind: "exit" });
		const { items } = scene.details as { items: { rev: string; handle: string }[] };
		const result = await toolByName(context, "spellkave_move").execute("act", {
			rev: items[0]?.rev ?? "",
			handle: items[0]?.handle ?? "",
		});
		expect(result.details).toMatchObject({
			receipt: { status: "dispatched", verb_class: "movement", outcome: "accepted" },
			observation: "A bustling market square.",
		});
	});
});

function sessionInvocation<Client>(client: Client) { return { host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal, world: { kind: "session" as const, connection: { url: "offline", db: "fixture", profile: undefined }, client } }; }
