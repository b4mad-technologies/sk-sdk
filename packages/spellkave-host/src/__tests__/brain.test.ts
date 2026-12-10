import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import { snapshotDbFromRows, type FixtureRow, type RowFixtureTables } from "@spellkave/world-client/testing";
import { expect, it, vi } from "vitest";
import { followExit, passTurn } from "../brain/examples.ts";
import { createBrainSeat, BrainStateRangeError, BrainStepError, type Brain, type Decision } from "../brain/index.ts";
import { isDecision, isObservation } from "@spellkave/tool-contracts/brain";
import type { SpellkaveActorClient } from "@spellkave/play-tools";

const largeId = "9007199254740993";
const action = "example/greet";

function setup(decide: Brain, reaction = false, extra: RowFixtureTables = {}) {
	const db = snapshotDbFromRows({
		world_time: [{ tick: 2n }],
		actor: [{ actorId: 9n, currentBody: 1n }],
		entity: [{ entityId: 1n }, { entityId: 2n }],
		entity_tag: [],
		entity_tag_coverage: [{ status: "complete", projectionVersion: 1 }],
		manifest_authored_entity: [],
		manifest_authored_entity_coverage: [{ status: "complete", projectionVersion: 1 }],
		actor_spatial_location: [{ entityId: 1n, placeNodeId: "garden" }],
		place_node: [{ nodeId: "garden" }, { nodeId: "gate" }],
		place_edge: [{ edgeId: BigInt(largeId), fromNodeId: "garden", toNodeId: "gate" }],
		manipulation_context: [{ perceiverEntityId: 1n, schemaVersion: 1, revision: 1n, ready: true }],
		manipulation_available_action: [{ perceiverEntityId: 1n, actionId: action, nicheIds: [] }],
		outcome_template: [{ outcomeTemplateId: "example/greet/outcome", manipulationActionId: action }],
		action_definition: [{ actionId: action, displayName: "Greet", selfOnly: false, selfEligible: false }],
		manipulation_observed_target: [{
			perceiverEntityId: 1n, targetFactId: "neighbor", targetRef: { tag: "Entity", value: 2n }, nicheIds: [],
		}],
		pending_resolution: reaction ? [{
			pendingId: BigInt(largeId), originatingActionId: action, originatingActor: "2", targetActor: "1",
			sessionId: 4n, windowOpensAtMicros: 10n, windowClosesAtMicros: 50n, depth: 1n,
		}] : [],
		pending_resolution_reactor: reaction ? [{
			pendingId: BigInt(largeId), entityRef: "1", reacted: false,
		}] : [],
		...extra,
	});
	const accepted = { status: "success", actor_id: "1", observedAtTick: 2n, lagWarning: false } as const;
	const move = vi.fn(async (edge_id: string) => ({ ...accepted, edge_id, from_node_id: "garden", to_node_id: "gate" }));
	const manipulate = vi.fn(async () => ({ ...accepted, action_id: action, target_ref: "entity:2" }));
	const react = vi.fn(async (pending_id: bigint, response_intent: string) => ({ ...accepted, pending_id, response_intent }));
	const endTurn = vi.fn(async () => ({ ...accepted, session_id: "4" }));
	const actorClient = { move, manipulate, react, endTurn };
	const seat = createBrainSeat(sessionInvocation({ db, act: { actorId: "1", actorClient: actorClient as unknown as SpellkaveActorClient } }), decide);
	return { seat, db, ...actorClient };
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

const state = (stateId: string, value: NonNullable<FixtureRow<"owned_object_state">["value"]>) => ({
	targetKind: "entity", targetId: "1", stateId, value,
});

it("exposes exact typed states and survives a JSON round trip", async () => {
	const { seat } = setup(passTurn, false, { owned_object_state: [
		state("example/count", { tag: "Int", value: -9007199254740991n }),
		state("example/ready", { tag: "Bool", value: false }),
		state("example/name", { tag: "Text", value: "false" }),
	] });
	const { observation, decision } = await seat.step();
	expect(observation.self.states).toEqual({ "example/count": -9007199254740991, "example/ready": false, "example/name": "false" });
	expect(isObservation(JSON.parse(JSON.stringify(observation)))).toBe(true);
	expect(isDecision(decision)).toBe(true);
});

it.each([9007199254740992n, -9007199254740992n, 9007199254740993n])("refuses an unsafe integer state %s before deciding", async (value) => {
	const decide = vi.fn(passTurn);
	const { seat, move } = setup(decide, false, { owned_object_state: [state("example/count", { tag: "Int", value })] });
	await expect(seat.step()).rejects.toMatchObject({ name: "BrainStateRangeError", state_id: "example/count", value });
	await expect(seat.step()).rejects.toBeInstanceOf(BrainStateRangeError);
	expect(decide).not.toHaveBeenCalled();
	expect(move).not.toHaveBeenCalled();
});

it("provides entity references for trace inscribers", async () => {
	const { seat } = setup(passTurn, false, { trace: [
		{ traceId: 5n, kind: "example/mark", inscribedBy: "2", inscribedAt: 1n, payloadJson: "{}" },
		{ traceId: 6n, kind: "example/mark", inscribedBy: "system", inscribedAt: 2n, payloadJson: "{}" },
	] });
	expect((await seat.step()).observation.traces.map((trace) => trace.inscribed_by_ref)).toEqual([null, "entity:2"]);
});

it("keeps local rejection codes in last and validates the following observation", async () => {
	const { seat } = setup(() => ({ kind: "end_turn", rule: "yield" }));
	// A missing session is refused locally by the existing tool, before a reducer call.
	const first = await seat.step();
	// setup supplies an actor client, so use a separate seat without it for this refusal.
	const { db } = setup(passTurn);
	const local = createBrainSeat(sessionInvocation({ db, act: { actorId: "1" } }), () => ({ kind: "end_turn", rule: "yield" }));
	const rejected = await local.step();
	expect(rejected.last).toMatchObject({ outcome: "rejected", host_code: "no_active_session", failure_kind: null, refusal_code: null });
	const next = await local.step();
	expect(next.observation.last).toEqual(rejected.last);
	expect(isObservation(next.observation)).toBe(true);
	expect(first.last.outcome).toBe("accepted");
});

it("prevents overlapping steps and recovers after the pending decision resolves", async () => {
	let resolve!: (decision: Decision) => void;
	const decide = vi.fn(() => new Promise<Decision>((done) => { resolve = done; }));
	const { seat } = setup(decide);
	const first = seat.step();
	await expect(seat.step()).rejects.toMatchObject({ name: "BrainStepError", reason: "step_in_flight" });
	resolve({ kind: "idle", rule: "wait" });
	expect((await first).observation.step).toBe(0);
	const second = seat.step();
	resolve({ kind: "idle", rule: "wait" });
	expect((await second).observation.step).toBe(1);
});

it("checks prompt occurrence references before sending and lets tools build semantic context", async () => {
	const decision: Decision = { kind: "manipulate", rule: "answer", action_id: action, target_ref: "entity:2", occurrence_id: largeId, dispatch_text: "Yes" };
	const { seat, manipulate } = setup(() => decision, false, { manipulation_prompt: [{
		perceiverEntityId: 1n, occurrenceId: BigInt(largeId), promptDefId: "example/prompt", sourceRef: "entity:2", responseActionIds: [action], consumed: false,
	}] });
	expect((await seat.step()).last.outcome).toBe("accepted");
	expect(manipulate).toHaveBeenCalledWith("entity:2", action, JSON.stringify({ dispatch_text: "Yes", semantic_context: { source_ref: "entity:2", occurrence_id: largeId } }), expect.any(Function), expect.any(Function));
	const missing = setup(() => decision);
	await expect(missing.seat.step()).rejects.toThrow(/unoffered prompt/);
	expect(missing.manipulate).not.toHaveBeenCalled();
});

it("refuses oversized dispatch text before dispatch, including UTF-8 bytes", async () => {
	for (const dispatch_text of ["a".repeat(1025), "é".repeat(513)]) {
		const { seat, manipulate } = setup(() => ({ kind: "communicate", rule: "greet", action_id: action, target_ref: "entity:2", dispatch_text }));
		await expect(seat.step()).rejects.toThrow(/Invalid brain decision/);
		expect(manipulate).not.toHaveBeenCalled();
	}
});

it.each([
	["travelling", null, "accepted"],
	["unobserved_timeout", null, "unobserved"],
	["rejected", "predicate_rejected", "rejected"],
] as const)("classifies %s through the shared action vocabulary", async (status, failure_kind, outcome) => {
	const { seat, move } = setup(followExit);
	move.mockResolvedValueOnce({ status, actor_id: "1", edge_id: largeId,
		from_node_id: "garden", to_node_id: "gate", observedAtTick: 2n,
		lagWarning: false, ...(failure_kind === null ? {} : { failure_kind }),
	} as never);
	const { last } = await seat.step();
	expect(last).toMatchObject({ outcome, failure_kind, host_code: null });
});

it("does not trust changes a brain makes to its copy of the observation", async () => {
	const { seat, move } = setup((observation) => {
		(observation.scene.exits as unknown[]).push({ edge_id: "123" });
		return { kind: "move", rule: "invent", edge_id: "123" };
	});
	await expect(seat.step()).rejects.toThrow(/unoffered exit/);
	expect(move).not.toHaveBeenCalled();
});


it("records the failed dispatch as unobserved, advances once and rethrows the original error", async () => {
	const decide = vi.fn<Brain>(() => ({ kind: "idle", rule: "next" }));
	const { seat, move } = setup(decide);
	decide.mockReturnValueOnce({ kind: "end_turn", rule: "older" });
	const older = await seat.step();
	expect(older.last.outcome).toBe("accepted");
	const failure = new Error("example transport failure");
	decide.mockReturnValueOnce({ kind: "move", rule: "failed-walk", edge_id: largeId });
	move.mockRejectedValueOnce(failure);
	await expect(seat.step()).rejects.toBe(failure);
	const next = await seat.step();
	expect(next.observation.step).toBe(older.observation.step + 2);
	expect(next.observation.last).toEqual({ rule: "failed-walk", outcome: "unobserved", host_code: null, failure_kind: null, refusal_code: null });
	expect(move).toHaveBeenCalledOnce();
});

it.each(["throws", "invalid", "unoffered"] as const)("keeps step and last unchanged when the brain %s before dispatch", async (mode) => {
	const decide = vi.fn<Brain>(() => ({ kind: "idle", rule: "next" }));
	const { seat, move, manipulate, react, endTurn } = setup(decide);
	decide.mockReturnValueOnce({ kind: "end_turn", rule: "older" });
	const older = await seat.step();
	for (const send of [move, manipulate, react, endTurn]) send.mockClear();
	const failure = new Error("example brain failure");
	if (mode === "throws") decide.mockRejectedValueOnce(failure);
	else if (mode === "invalid") decide.mockReturnValueOnce({ kind: "idle" } as Decision);
	else decide.mockReturnValueOnce({ kind: "move", rule: "invented", edge_id: "123" });
	const rejected = seat.step();
	if (mode === "throws") await expect(rejected).rejects.toBe(failure);
	else await expect(rejected).rejects.toMatchObject({
		name: "BrainStepError", reason: mode === "invalid" ? "invalid_decision" : "unoffered_reference",
		...(mode === "unoffered" ? { reference_name: "exit" } : {}),
	});
	for (const send of [move, manipulate, react, endTurn]) expect(send).not.toHaveBeenCalled();
	const next = await seat.step();
	expect(next.observation.step).toBe(older.observation.step + 1);
	expect(next.observation.last).toEqual(older.last);
});

it("exposes typed seat and observation errors before calling the brain", async () => {
	expect(() => createBrainSeat(sessionInvocation({ db: snapshotDbFromRows({}) }), passTurn)).toThrow(BrainStepError);
	const unavailableBrain = vi.fn(passTurn);
	const unavailable = setup(unavailableBrain, false, { actor: [] });
	await expect(unavailable.seat.step()).rejects.toMatchObject({ name: "BrainStepError", reason: "seat_unavailable" });
	expect(unavailableBrain).not.toHaveBeenCalled();
	const invalidBrain = vi.fn(passTurn);
	const invalid = setup(invalidBrain, false, { trace: [{ traceId: 5n, kind: "example/mark", inscribedBy: "2", inscribedAt: -1n, payloadJson: "{}" }] });
	await expect(invalid.seat.step()).rejects.toMatchObject({ name: "BrainStepError", reason: "invalid_observation" });
	expect(invalidBrain).not.toHaveBeenCalled();
});

function sessionInvocation<Client>(client: Client) { return { host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal, world: { kind: "session" as const, connection: { url: "offline", db: "fixture", profile: undefined }, client } }; }
