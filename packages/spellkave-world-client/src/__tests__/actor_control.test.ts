import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { Identity } from "spacetimedb";
// Unit tests for actor_control that require mocking (cannot be reproduced live).
//
// "unobserved_no_provenance" cases: reducer fires but subscription state does not change.
// "rejected" cases: reducer throws (simulating server-side structured rejection).
// "manipulate" cases: cover the new generic manipulation verb.
//
// Happy-path move() and live-rejection cases live in
// packages/spellkave-live-test-kit/src/__tests__/sdk/local_node.test.ts.
import { DisconnectedError, SenderError, UnknownCallResultError } from "spacetimedb";
import { describe, expect, it, vi } from "vitest";
import type { SnapshotDb } from "../connection";
import { snapshotDbFromRows, refusalError, type RowFixtureTables, type FixtureRow } from "../testing";
import {
	createActorClient,
	DEFAULT_OBSERVATION_TIMEOUT_MS,
	resolveObservationTimeoutMs,
} from "../core/actor_control";
import { TickIntervalEstimator } from "../core/tick_cadence";

// Catalogue membership pins the input contract without predicting admission.
const catalogue = JSON.parse(readFileSync(
	createRequire(import.meta.url).resolve("@spellkave/bindings/refusal-codes.json"), "utf8",
)) as { world: string[] };
const refusalCode = catalogue.world.find((code) => code === "MOVE-LANDING-001");
if (!refusalCode) throw new Error("missing MOVE-LANDING-001 catalogue entry");

/** Independent dispatch acknowledgement and subscription inputs, with no server policy. */
function dispatchGate() {
	let enter!: () => void;
	let finish!: () => void;
	const started = new Promise<void>((resolve) => { enter = resolve; });
	const settled = new Promise<void>((resolve) => { finish = resolve; });
	return {
		started,
		finish,
		async dispatch() {
			enter();
			await settled;
		},
	};
}

function makeDb(parts: RowFixtureTables): SnapshotDb {
	return snapshotDbFromRows({
		entity_tag: [],
		entity_tag_coverage: [{ status: "complete", projectionVersion: 1 }],
		...parts,
	});
}

function wait(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

// ── move() unobserved ────────────────────────────────────────────────────────

describe("createActorClient — move() unobserved (mocked, cannot be reproduced live)", () => {
	it("returns unobserved when reducer returns without observed movement", async () => {
		const actorRow = {
			entityId: 1n,
			placeNodeId: "tavern",
		};
		const db = makeDb({
			actor_spatial_location: [actorRow],
			place_node: [{ nodeId: "tavern" }, { nodeId: "hall" }],
			place_edge: [
				{
					edgeId: 1n,
					fromNodeId: "tavern",
					toNodeId: "hall",
				},
			],
		});

		const actor = createActorClient(db, "1", {
			observationTimeoutMs: 120,
			observationPollMs: 20,
			rMove: async () => {
				// No-op intentionally: simulates reducer that fires but does not move actor.
				await wait(10);
			},
		});

		const out = await actor.move("1");
		expect(out.status).toBe("unobservable");
		expect(out.actor_snapshot?.current_node_id).toBe("tavern");
		if (out.status === "unobservable") {
			expect(out.reason).toContain("did not reach 'hall'");
		}
	});
});

// ── move() strict actor model ─────────────────────────────────────────────────

describe("createActorClient — move() strict actor model (mocked)", () => {
	it("fails closed before reducer for an unresolved actor", async () => {
		const db = makeDb({
			actor_spatial_location: [],
			place_node: [],
			place_edge: [],
		});

		let reducerCalled = false;
		const actor = createActorClient(db, "ghost-actor", {
			observationTimeoutMs: 80,
			observationPollMs: 20,
			rMove: async () => {
				reducerCalled = true;
				await wait(10);
			},
		});

		expect(() => actor.move("any-edge")).toThrow("not found in live actor_spatial_location");
		expect(reducerCalled).toBe(false);
	});

	it("passes through to reducer even for non-adjacent edge (server-authoritative)", async () => {
		const actorRow = { entityId: 1n, placeNodeId: "tavern" };
		const db = makeDb({
			actor_spatial_location: [actorRow],
			place_node: [{ nodeId: "tavern" }, { nodeId: "hall" }, { nodeId: "vault" }],
			place_edge: [
				{ edgeId: 1n, fromNodeId: "tavern", toNodeId: "hall" },
				{ edgeId: 2n, fromNodeId: "hall", toNodeId: "vault" },
			],
		});

		let reducerCalled = false;
		const actor = createActorClient(db, "1", {
			observationTimeoutMs: 80,
			observationPollMs: 20,
			rMove: async () => {
				reducerCalled = true;
				await wait(10);
			},
		});

		// edge "2" is not adjacent to tavern — under strict model, still calls reducer
		const out = await actor.move("2");
		expect(reducerCalled).toBe(true);
		expect(out.status).toBe("unobservable");
	});

	it.each([
		{ message: `${refusalCode}: local diagnostic`, code: undefined },
		{
			message: JSON.stringify({
				code: refusalCode,
				message: "Could not land.",
				retryable: false,
				details: null,
			}),
			code: refusalCode,
		},
	])("keeps only a structured reducer refusal code", async ({ message, code }) => {
		const actorRow = { entityId: 1n, placeNodeId: "tavern" };
		const db = makeDb({
			actor_spatial_location: [actorRow],
			place_node: [{ nodeId: "tavern" }, { nodeId: "hall" }],
			place_edge: [{ edgeId: 1n, fromNodeId: "tavern", toNodeId: "hall" }],
		});

		const actor = createActorClient(db, "1", {
			observationTimeoutMs: 80,
			observationPollMs: 20,
			rMove: async () => {
				throw new Error(message);
			},
		});

		const out = await actor.move("1");
		expect(out.status).toBe(code === undefined ? "unobservable" : "rejected");
		if (code === undefined) expect(out).not.toHaveProperty("refusal_code");
		else expect(out).toHaveProperty("refusal_code", code);
	});
});

// ── manipulate() ──────────────────────────────────────────────────────────────

describe("createActorClient — manipulate() (mocked)", () => {
	it("refuses enrollment against an older contract before any RPC", async () => {
		let called = false;
		const actor = createActorClient(
			makeDb({ actor_spatial_location: [{ entityId: 1n }] }),
			"1",
			{
				rManipulate: async () => {
					called = true;
				},
			},
		);
		await expect(
			actor.manipulate(
				"place_node:lab/room",
				"lab/open",
				'{"participant_entity_ids":["2"]}',
				() => true,
				() => null,
			),
		).resolves.toMatchObject({
			status: "rejected",
			host_code: "unsupported_manipulation_contract",
			reason: expect.stringContaining("module does not support participant_entity_ids"),
		});
		expect(called).toBe(false);
	});
	it("returns uncertainty when snapshot-only host cannot attribute the changed state", async () => {
		const db = makeDb({ actor_spatial_location: [{ entityId: 1n }] });

		const actor = createActorClient(db, "1", {
			observationTimeoutMs: 500,
			observationPollMs: 20,
			rManipulate: async () => {
				await wait(10);
			},
		});

		const out = await actor.manipulate(
			"entity:2",
			"core/pickup",
			"{}",
			() => true,
			() => ({ pickedUp: true }),
		);

		expect(out).toMatchObject({
			status: "unobservable",
			snapshot: { pickedUp: true },
			actor_id: "1",
			target_id: "entity:2",
			action_id: "core/pickup",
		});
	});

	it("preserves a supplied structured manipulation refusal", async () => {
		const db = makeDb({ actor_spatial_location: [{ entityId: 1n }] });

		const actor = createActorClient(db, "1", {
			observationTimeoutMs: 200,
			observationPollMs: 20,
			rManipulate: async () => {
				throw refusalError(refusalCode);
			},
		});

		const out = await actor.manipulate(
			"entity:404",
			"core/pickup",
			"{}",
			() => false,
			() => null,
		);

		expect(out.status).toBe("rejected");
		if (out.status === "rejected") {
			expect(out.refusal_code).toBe(refusalCode);
		}
	});

	it("reports malformed args before dispatch", async () => {
		const db = makeDb({ actor_spatial_location: [{ entityId: 1n }] });
		const dispatch = vi.fn(async () => {});
		const actor = createActorClient(db, "1", { rManipulate: dispatch });

		await expect(actor.manipulate("entity:2", "core/pickup", "not-valid-json",
			() => false, () => null,
		)).resolves.toMatchObject({ status: "rejected", host_code: "malformed_args" });
		expect(dispatch).not.toHaveBeenCalled();
	});

	it("returns unobserved when reducer fires but successPredicate never satisfies", async () => {
		const db = makeDb({ actor_spatial_location: [{ entityId: 1n }] });

		const actor = createActorClient(db, "1", {
			observationTimeoutMs: 100,
			observationPollMs: 20,
			rManipulate: async () => {
				await wait(10);
				// Reducer fires but world state never updates in subscription.
			},
		});

		const out = await actor.manipulate(
			"entity:2",
			"core/pickup",
			"{}",
			() => false,
			() => null,
		);

		expect(out.status).toBe("unobservable");
		if (out.status === "unobservable") {
			expect(out.reason).toContain("core/pickup");
		}
	});
});

// ── session close / move ─────────────────────────────────────────────────────

describe("createActorClient — sessionClose() (mocked)", () => {
	it("returns success when the session lifecycle reaches the requested outcome", async () => {
		const sessionRow = { sessionId: 7n, lifecycle: "active", lastAdvancedAt: 10n };
		const db = makeDb({
			world_time: [{ tick: 11n }],
			actor_spatial_location: [{ entityId: 1n }],
			session: [sessionRow],
		});

		const gate = dispatchGate();
		const actor = createActorClient(db, "1", {
			observationTimeoutMs: 500,
			observationPollMs: 20,
			rSessionClose: async (args) => {
				expect(args).toEqual({ sessionId: 7n, outcome: "completed" });
				await wait(10);
				await gate.dispatch();
			},
		});

		const pending = actor.sessionClose(7n, "completed");
		await gate.started;
		sessionRow.lifecycle = "completed";
		sessionRow.lastAdvancedAt = 11n;
		gate.finish();
		const out = await pending;
		expect(out.status).toBe("success");
		expect(out.session?.lifecycle).toBe("completed");
	});
});

describe("createActorClient — immutable multi-Service close observations", () => {
	it("carries the original deciding-body and participant observations without refreshing them", async () => {
		const sessionRow = { sessionId: 7n, lifecycle: "active", lastAdvancedAt: 10n };
		const db = makeDb({
			world_time: [{ tick: 11n }],
			actor_spatial_location: [{ entityId: 1n }],
			session: [sessionRow],
		});
		const original = { worldInstanceId: "world", actorId: 1n, bodyEntityId: 1n, generation: 2n };
		const other = { ...original, actorId: 2n, bodyEntityId: 2n, generation: 4n };
		let dispatched:
			| { driverToken?: typeof original; driverTokens?: (typeof original)[] }
			| undefined;
		const gate = dispatchGate();
		const actor = createActorClient(db, "1", {
			observationTimeoutMs: 500,
			observationPollMs: 20,
			driverToken: original,
			rSessionClose: async (args) => {
				dispatched = args;
				await wait(10);
				await gate.dispatch();
			},
		});
		const pending = actor.sessionClose(7n, "completed", [original, other]);
		await gate.started;
		sessionRow.lifecycle = "completed";
		gate.finish();
		original.generation = 3n;
		other.generation = 5n;
		expect((await pending).status).toBe("success");
		expect(dispatched?.driverToken?.generation).toBe(2n);
		expect(dispatched?.driverTokens?.map((token) => token.generation)).toEqual([2n, 4n]);
	});
});

describe("createActorClient — endTurn() (mocked)", () => {
	function activeSession(currentActor: string) {
		return {
			sessionId: 7n,
			sessionDefId: "core/combat",
			lifecycle: "active",
			currentActor,
			lastAdvancedAt: 10n,
		};
	}

	it("resolves its participant session and advances only on its turn", async () => {
		const session = activeSession("1");
		let calls = 0;
		const db = makeDb({
			actor_spatial_location: [{ entityId: 1n }],
			session: [session],
			session_participant: [{ sessionId: 7n, actorId: "1", ordinal: 0, joinedAt: 1n }],
		});
		const gate = dispatchGate();
		const actor = createActorClient(db, "1", {
			observationTimeoutMs: 100,
			observationPollMs: 5,
			rAdvanceTurn: async ({ sessionId }) => {
				expect(sessionId).toBe(7n);
				calls += 1;
				await gate.dispatch();
			},
		});

		const pending = actor.endTurn();
		await gate.started;
		session.currentActor = "2";
		session.lastAdvancedAt = 11n;
		gate.finish();
		expect(await pending).toEqual({ status: "success", sessionId: 7n });
		expect(calls).toBe(1);
	});

	it("observes an advance that terminates the session on a hand-back (ADR-0143)", async () => {
		// Only the supplied lifecycle changes; currentActor and lastAdvancedAt stay the same.
		const session = activeSession("1");
		const db = makeDb({
			actor_spatial_location: [{ entityId: 1n }],
			session: [session],
			session_participant: [{ sessionId: 7n, actorId: "1", ordinal: 0, joinedAt: 1n }],
		});
		const gate = dispatchGate();
		const actor = createActorClient(db, "1", {
			observationTimeoutMs: 100,
			observationPollMs: 5,
			rAdvanceTurn: async () => {
				await gate.dispatch();
			},
		});

		const pending = actor.endTurn();
		await gate.started;
		session.lifecycle = "completed";
		gate.finish();
		expect(await pending).toEqual({ status: "success", sessionId: 7n });
	});

	it("observes a same-tick hand-back through the session-scoped turn counter (ADR-0143)", async () => {
		const session = activeSession("1");
		const turnState = { id: 0, turn: 5n, currentActor: 1n, scopeSessionId: 7n };
		const db = makeDb({
			actor_spatial_location: [{ entityId: 1n }],
			session: [session],
			session_participant: [{ sessionId: 7n, actorId: "1", ordinal: 0, joinedAt: 1n }],
			turn_state: [turnState],
		});
		const gate = dispatchGate();
		const actor = createActorClient(db, "1", {
			observationTimeoutMs: 100,
			observationPollMs: 5,
			rAdvanceTurn: async () => {
				await gate.dispatch();
			},
		});

		const pending = actor.endTurn();
		await gate.started;
		turnState.turn = 6n;
		gate.finish();
		expect(await pending).toEqual({ status: "success", sessionId: 7n });
	});

	it("emits reducer-attempt telemetry for end-turn", async () => {
		const session = activeSession("1");
		const db = makeDb({
			actor_spatial_location: [{ entityId: 1n }],
			session: [session],
			session_participant: [{ sessionId: 7n, actorId: "1", ordinal: 0, joinedAt: 1n }],
		});
		const starts: Array<{ name: string; attributes?: Record<string, unknown> }> = [];
		const events: Array<{ name: string; attributes?: Record<string, unknown> }> = [];
		const gate = dispatchGate();
		const actor = createActorClient(db, "1", {
			observationTimeoutMs: 100,
			observationPollMs: 5,
			reducerAttemptTelemetry: {
				startSpan: (name, attributes) => {
					starts.push({ name, attributes });
					return {
						addEvent: (eventName, eventAttributes) =>
							events.push({ name: eventName, attributes: eventAttributes }),
						end: () => {},
					};
				},
			},
			rAdvanceTurn: async () => {
				await gate.dispatch();
			},
		});

		const pending = actor.endTurn();
		await gate.started;
		session.lastAdvancedAt = 11n;
		gate.finish();
		expect(await pending).toEqual({ status: "success", sessionId: 7n });
		expect(starts).toEqual([
			{
				name: "spellkave.reducer_attempt",
				attributes: expect.objectContaining({
					"spellkave.reducer": "r_advance_turn",
					"spellkave.actor_id": "1",
				}),
			},
		]);
		expect(events).toContainEqual({
			name: "classified",
			attributes: expect.objectContaining({ "spellkave.result_status": "success" }),
		});
	});

	it("rejects off-turn and no-session calls before the reducer", async () => {
		let calls = 0;
		const offTurn = createActorClient(
			makeDb({
				actor_spatial_location: [{ entityId: 1n }],
				session: [activeSession("2")],
				session_participant: [{ sessionId: 7n, actorId: "1", ordinal: 0, joinedAt: 1n }],
			}),
			"1",
			{
				rAdvanceTurn: async () => {
					calls += 1;
				},
			},
		);
		expect(await offTurn.endTurn()).toMatchObject({ status: "rejected", reason: "not your turn" });

		const noSession = createActorClient(
			makeDb({
				actor_spatial_location: [{ entityId: 1n }],
				session: [],
				session_participant: [],
			}),
			"1",
			{
				rAdvanceTurn: async () => {
					calls += 1;
				},
			},
		);
		expect(await noSession.endTurn()).toMatchObject({
			status: "rejected",
			reason: "no active participant session",
		});
		expect(calls).toBe(0);
	});

	it("does not treat DM see-as visibility as participation or control", async () => {
		let called = false;
		const dm = createActorClient(
			makeDb({
				actor_spatial_location: [{ entityId: 99n }, { entityId: 1n }],
				session: [activeSession("1")],
				session_participant: [{ sessionId: 7n, actorId: "1", ordinal: 0, joinedAt: 1n }],
			}),
			"99",
			{
				rAdvanceTurn: async () => {
					called = true;
				},
			},
		);
		expect(await dm.endTurn()).toMatchObject({
			status: "rejected",
			reason: "no active participant session",
		});
		expect(called).toBe(false);
	});
});

describe("createActorClient — sessionMove() (mocked)", () => {
	it("returns success when the session advancement is observed", async () => {
		const sessionRow = { sessionId: 9n, lifecycle: "active", lastAdvancedAt: 20n };
		const db = makeDb({
			world_time: [{ tick: 21n }],
			actor_spatial_location: [{ entityId: 1n }],
			session: [sessionRow],
		});

		const gate = dispatchGate();
		const actor = createActorClient(db, "1", {
			observationTimeoutMs: 500,
			observationPollMs: 20,
			rSessionMove: async (args) => {
				expect(args).toEqual({ sessionId: 9n, moveTemplateId: "core/session/advance" });
				await wait(10);
				await gate.dispatch();
			},
		});

		const pending = actor.sessionMove(9n, "core/session/advance");
		await gate.started;
		sessionRow.lastAdvancedAt = 21n;
		gate.finish();
		const out = await pending;
		expect(out.status).toBe("success");
		expect(out.session?.lastAdvancedAt).toBe(21n);
	});
});

// sk-0m4.73: `resolveObservationTimeoutMs` was factored out of
// `createActorClient`'s inline timeout computation so an external caller
// (the companion-agent `communicate` reply window default, via the session
// daemon) can reuse the EXACT SAME default a fresh `ActorClient` would
// compute, instead of re-deriving or hard-coding it. A cold estimator is
// unknown (not a 200ms world); an authored tick interval from config
// scales the same 2x formula as a measured cadence.
describe("resolveObservationTimeoutMs", () => {
	it("falls back to DEFAULT_OBSERVATION_TIMEOUT_MS with no estimator and no override", () => {
		expect(resolveObservationTimeoutMs()).toBe(DEFAULT_OBSERVATION_TIMEOUT_MS);
	});

	it("an explicit override always wins, clamped to a minimum of 1ms", () => {
		expect(resolveObservationTimeoutMs(undefined, 750)).toBe(750);
		expect(resolveObservationTimeoutMs(undefined, -5)).toBe(1);
	});

	it("a cold estimator is treated as unknown (its 200ms floor is worse than no estimator)", () => {
		const estimator = new TickIntervalEstimator();
		estimator.record(1n, 0);
		expect(estimator.hasMeasuredCadence()).toBe(false);
		expect(resolveObservationTimeoutMs(estimator)).toBe(DEFAULT_OBSERVATION_TIMEOUT_MS);
	});

	it("a measured estimator tick-scales (2x estimateMs, floored at 200ms)", () => {
		const estimator = new TickIntervalEstimator();
		for (let i = 0; i <= 5; i++) estimator.record(BigInt(i), i * 80);
		expect(estimator.hasMeasuredCadence()).toBe(true);
		expect(resolveObservationTimeoutMs(estimator)).toBe(200);
	});

	it("an authored tick interval beats a cold estimator (2x the published cadence)", () => {
		const estimator = new TickIntervalEstimator();
		estimator.record(1n, 0);
		expect(resolveObservationTimeoutMs(estimator, undefined, 2_000)).toBe(4_000);
	});

	it("an override still wins over a supplied estimator", () => {
		const estimator = new TickIntervalEstimator();
		expect(resolveObservationTimeoutMs(estimator, 900)).toBe(900);
	});
});

describe("exact owned placeless body resolution", () => {
	it("dispatches for the owned body but cannot attribute a snapshot-only receipt", async () => {
		let acted = false;
		const db = makeDb({
			actor: [{ actorId: 5n, currentBody: 9n }],
			actor_identity: [{ actorId: 5n, identity: new Identity(1n), role: "presence" }],
		});
		const client = createActorClient(db, "entity:9", {
			rManipulate: async (args) => {
				expect(args.actorId).toBe(9n);
				acted = true;
			},
		});
		expect(
			(
				await client.manipulate(
					"place_node:forest",
					"core/act/plant",
					"{}",
					() => acted,
					() => null,
				)
			).status,
		).toBe("unobservable");
		expect(acted).toBe(true);
		expect(() => client.move("edge")).toThrow(/not found/);
	});
	it("releases a claim from the owned placeless body using observed provenance", async () => {
		const rows: FixtureRow<"evaluation_provenance">[] = [];
		const db = makeDb({
			actor: [{ actorId: 5n, currentBody: 9n }],
			actor_identity: [{ actorId: 5n, identity: new Identity(1n), role: "presence" }],
			evaluation_provenance: rows,
			world_time: [{ tick: 66n }],
		});
		let calls = 0;
		const gate = dispatchGate();
		const client = createActorClient(db, "entity:9", {
			observationTimeoutMs: 100,
			observationPollMs: 1,
			rReleaseClaim: async (args) => {
				expect(args).toEqual({ actorId: "9", targetId: "entity:12" });
				calls++;
				await gate.dispatch();
			},
		});
		const pending = client.releaseClaim("entity:12");
		await gate.started;
		rows.push({
			provenanceId: "claim_released:66:1",
			kind: { tag: "Arbitration" },
			status: { tag: "Succeeded" },
			subjectId: "9",
			createdAtTick: 66n,
			failureKind: "",
			failureDetail: "",
			selectedTemplateIds: ["claim_released:target:12", "release_reason:explicit"],
			bundleId: "runtime",
		});
		gate.finish();
		expect((await pending).status).toBe("success");
		expect(calls).toBe(1);
	});

	it("does not dispatch claim release for a placeless foreign body", () => {
		let calls = 0;
		const db = makeDb({ actor: [{ actorId: 5n, currentBody: 9n }], actor_identity: [] });
		const client = createActorClient(db, "entity:9", {
			rReleaseClaim: async () => {
				calls++;
			},
		});
		expect(() => client.releaseClaim("entity:12")).toThrow(/not found/);
		expect(calls).toBe(0);
	});
	it("does not infer control of a placeless foreign body", () => {
		const db = makeDb({ actor: [{ actorId: 5n, currentBody: 9n }], actor_identity: [] });
		const client = createActorClient(db, "entity:9");
		expect(() =>
			client.manipulate(
				"place_node:forest",
				"core/act/plant",
				"{}",
				() => true,
				() => null,
			),
		).toThrow(/not found/);
	});
});


it.each([
	[new SenderError("turn refused"), { status: "rejected" }],
	[new UnknownCallResultError(), { status: "unobservable" }],
	[new DisconnectedError(), { status: "rejected", host_code: "not_connected" }],
])("returns advanceTurn binding verdict %s for the implicit session", async (error, expected) => {
	const actor = createActorClient(makeDb({}), "1", {
		rAdvanceTurn: async () => { throw error; },
	});
	const result = await actor.advanceTurn(0n);
	expect(result).toMatchObject(expected);
	expect(result).not.toHaveProperty("refusal_code");
	expect(result).not.toHaveProperty("unobserved");
});


it.each([
	[undefined, "not_configured"],
	[async () => { throw new DisconnectedError(); }, "not_connected"],
] as const)("returns local manipulation refusal %s", async (rManipulate, host_code) => {
	const actor = createActorClient(
		makeDb({ actor_spatial_location: [{ entityId: 1n }] }),
		"1",
		{ rManipulate },
	);
	const result = await actor.manipulate("entity:2", "core/pickup", "{}", () => false, () => null);
	expect(result).toMatchObject({ status: "rejected", host_code });
	expect(result.provenance).toBeUndefined();
	expect(result).not.toHaveProperty("refusal_code");
});
