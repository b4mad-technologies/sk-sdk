import { snapshotDbFromFixture } from "@spellkave/sdk";
import { expect, it, vi } from "vitest";
import { followExit, passTurn } from "./examples.ts";
import { createBrainSeat, type Brain, type Decision } from "./index.ts";
import type { SpellkaveActorClient } from "../player/tools.ts";

const largeId = "9007199254740993";
const action = "example/greet";

function setup(decide: Brain, reaction = false) {
	const db = snapshotDbFromFixture({
		world_time: [{ tick: 2n }],
		actor: [{ actorId: 9n, currentBody: 1n }],
		entity: [{ entityId: 1n }, { entityId: 2n }],
		visible_entity_tag: [],
		visible_entity_tag_coverage: [{ status: "complete", projectionVersion: 1 }],
		visible_manifest_authored_entity: [],
		visible_manifest_authored_entity_coverage: [{ status: "complete", projectionVersion: 1 }],
		visible_actor_spatial_location: [{ entityId: 1n, placeNodeId: "garden" }],
		visible_place_node: [{ nodeId: "garden" }, { nodeId: "gate" }],
		visible_place_edge: [{ edgeId: BigInt(largeId), fromNodeId: "garden", toNodeId: "gate" }],
		visible_manipulation_context: [{ perceiverEntityId: 1n, schemaVersion: 1, revision: 1n, ready: true }],
		visible_manipulation_available_action: [{ perceiverEntityId: 1n, actionId: action, nicheIds: [] }],
		outcome_template: [{ outcomeTemplateId: "example/greet/outcome", manipulationActionId: action }],
		action_definition: [{ actionId: action, displayName: "Greet", selfOnly: false, selfEligible: false }],
		visible_manipulation_observed_target: [{
			perceiverEntityId: 1n, targetFactId: "neighbor", targetRef: { tag: "Entity", value: 2n }, nicheIds: [],
		}],
		visible_pending_resolution: reaction ? [{
			pendingId: BigInt(largeId), originatingActionId: action, originatingActor: "2", targetActor: "1",
			sessionId: 4n, windowOpensAtMicros: 10n, windowClosesAtMicros: 50n, depth: 1n,
		}] : [],
		visible_pending_resolution_reactor: reaction ? [{
			pendingId: BigInt(largeId), entityRef: "1", reacted: false,
		}] : [],
	});
	const accepted = { status: "success", actor_id: "1", observedAtTick: 2n, lagWarning: false } as const;
	const move = vi.fn(async (edge_id: string) => ({ ...accepted, edge_id, from_node: "garden", to_node: "gate" }));
	const manipulate = vi.fn(async () => ({ ...accepted, action_id: action, target_ref: "entity:2" }));
	const react = vi.fn(async (pending_id: bigint, response_intent: string) => ({ ...accepted, pending_id, response_intent }));
	const endTurn = vi.fn(async () => ({ ...accepted, session_id: "4" }));
	const actorClient = { move, manipulate, react, endTurn };
	const seat = createBrainSeat({ db, act: { actorId: "1", actorClient: actorClient as unknown as SpellkaveActorClient } }, decide);
	return { seat, ...actorClient };
}

it("idles without sending, then echoes the result in the next snapshot", async () => {
	const { seat, move, manipulate, react, endTurn } = setup(passTurn);
	const first = await seat.step();
	expect(first.decision.kind).toBe("idle");
	expect(first.observation.self).toMatchObject({ actor_id: "9", entity_id: "1" });
	expect((await seat.step()).observation.last).toEqual(first.last);
	for (const send of [move, manipulate, react, endTurn]) expect(send).not.toHaveBeenCalled();
});

it("follows an offered exit without losing precision", async () => {
	const { seat, move } = setup(followExit);
	expect((await seat.step()).last.outcome).toBe("accepted");
	expect(move).toHaveBeenCalledWith(largeId);
});

it("declines the offered reaction", async () => {
	const { seat, react } = setup(passTurn, true);
	expect((await seat.step()).last.outcome).toBe("accepted");
	expect(react).toHaveBeenCalledWith(BigInt(largeId), "decline", undefined);
});

it("dispatches end_turn", async () => {
	const { seat, endTurn } = setup(() => ({ kind: "end_turn", rule: "pass" }));
	expect((await seat.step()).last.outcome).toBe("accepted");
	expect(endTurn).toHaveBeenCalledOnce();
});

it.each([
	{ kind: "manipulate", rule: "gesture", action_id: action, target_ref: "entity:2" },
	{ kind: "communicate", rule: "greet", action_id: action, target_ref: "entity:2", dispatch_text: "Good day" },
] satisfies Decision[])("dispatches $kind", async (decision) => {
	const { seat, manipulate } = setup(() => decision);
	expect((await seat.step()).last.outcome).toBe("accepted");
	expect(manipulate).toHaveBeenCalledOnce();
});

it.each([
	[{ kind: "move", rule: "wrong-exit", edge_id: "1" }, /unoffered exit/],
	[{ kind: "react", rule: "wrong-window", pending_id: "1", response_intent: "accept" }, /unoffered reaction/],
	[{ kind: "manipulate", rule: "wrong-action", action_id: "missing", target_ref: "entity:2" }, /unoffered palette action/],
	[{ kind: "communicate", rule: "wrong-target", action_id: action, target_ref: "entity:3", dispatch_text: "Hello" }, /unoffered palette target/],
	[{ kind: "move", rule: "bad-id", edge_id: "not-an-id" }, /Invalid brain decision/],
	[{ kind: "idle" }, /Invalid brain decision/],
] as const)("rejects an invalid or unoffered decision %#", async (decision, error) => {
	const { seat, move, manipulate, react, endTurn } = setup(() => decision as Decision, true);
	await expect(seat.step()).rejects.toThrow(error);
	for (const send of [move, manipulate, react, endTurn]) expect(send).not.toHaveBeenCalled();
});
