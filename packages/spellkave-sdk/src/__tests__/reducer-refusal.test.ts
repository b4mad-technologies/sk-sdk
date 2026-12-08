import { describe, expect, it, vi } from "vitest";
import { SenderError, UnknownCallResultError } from "spacetimedb";
import type { SpellkaveSession, SnapshotDb } from "../connection";
import { parseReducerRefusal, reducerRejection, ReducerRefusalError, rethrowReducerRefusal } from "../provenance";
import { asEntityRef } from "../core/ids";
import { refusalError } from "../testing";
import { rSessionOpenWrapper } from "../core/reducers/r_session_open";
import { rSessionCloseWrapper } from "../core/reducers/r_session_close";
import { rSessionMoveWrapper } from "../core/reducers/r_session_move";
import { rInscribeTraceWrapper } from "../core/reducers/r_inscribe_trace";
import { rReleaseClaimWrapper } from "../core/reducers/r_release_claim";
import { rActorWakeUpWrapper } from "../core/reducers/r_actor_wake_up";
import { createActorSessionMethods } from "../core/actor_session_methods";
import { pauseWorldTicks, advanceScene, advanceScenes, advanceTurns, setDebugRngSeed } from "../core/reducers/tick";

const envelope = { code: "AUTH-CONTROL-001", message: "Control required", retryable: true, details: { actor: "1" } };
const refusal = () => refusalError(envelope.code, envelope);
const db = (): SnapshotDb => ({});
const reject = async () => { throw refusal(); };

describe("shared reducer refusal decoder", () => {
	it("preserves every envelope field through wrappers and typed errors", () => {
		const original = refusal();
		const wrapped = new Error("apply failed", { cause: original });
		expect(parseReducerRefusal(wrapped)).toEqual(envelope);
		expect(reducerRejection(wrapped)).toEqual({ refusal_code: envelope.code, reason: envelope.message, retryable: true });
		try {
			rethrowReducerRefusal(wrapped);
		} catch (error) {
			expect(error).toBeInstanceOf(ReducerRefusalError);
			expect(error).toMatchObject({ ...envelope, cause: wrapped });
			expect(parseReducerRefusal(error)).toEqual(envelope);
		}
	});

	it.each(["oops", "null", "[]", '{"code":"X"}', '{"code":"","message":"no","retryable":false,"details":null}', '{"code":"X","message":"no","retryable":"false","details":null}'])("ignores non-envelopes: %s", (message) => {
		expect(parseReducerRefusal(new Error(message))).toBeUndefined();
	});

	it("handles cycles and preserves transport and legacy binding errors", () => {
		const error = new Error("socket closed");
		error.cause = error;
		expect(parseReducerRefusal(error)).toBeUndefined();
		expect(() => rethrowReducerRefusal(error)).toThrow(error);
		expect(reducerRejection(new UnknownCallResultError())).toBeUndefined();
		expect(reducerRejection(new SenderError("legacy refusal"))).toEqual({ reason: "legacy refusal" });
	});

	it("does not depend on key order or codes mentioned in prose", () => {
		expect(parseReducerRefusal(new Error(JSON.stringify({ details: null, retryable: false, message: "mentions MF-APPLY-012", code: "MF-APPLY-015" })))?.code).toBe("MF-APPLY-015");
	});
});

const wrappers = [
	["session open", () => rSessionOpenWrapper("1", "bundle/session", "", db, reject, 1, 1)],
	["session close", () => rSessionCloseWrapper("1", 1n, "done", db, reject, 1, 1)],
	["session move", () => rSessionMoveWrapper("1", 1n, "bundle/move", db, reject, 1, 1)],
	["inscribe trace", () => rInscribeTraceWrapper("1", "mark", "node", "bundle/node", "{}", undefined, { tag: "Public" }, "bundle", db, reject, 1, 1)],
	["release claim", () => rReleaseClaimWrapper(asEntityRef("1"), "target", db, reject, 1, 1)],
	["wake up", () => rActorWakeUpWrapper(asEntityRef("1"), reject)],
	["advance turn without observation", () => createActorSessionMethods({ options: { rAdvanceTurn: reject }, resolvedActorId: () => "1", snapshotDb: db, timeoutMs: 1, pollMs: 1 }).advanceTurn(0n)],
] as const;

it.each(wrappers)("%s preserves the refusal code and readable reason", async (_name, run) => {
	// Keep the observation deadline fixed while the immediate rejection settles.
	vi.useFakeTimers();
	try {
		expect(await run()).toMatchObject({ status: "rejected", refusal_code: envelope.code, reason: envelope.message, retryable: true });
	} finally {
		vi.useRealTimers();
	}
});

const tickCalls = [
	["pauseTick", pauseWorldTicks],
	["manualTick", advanceScene],
	["manualTicks", (s: SpellkaveSession) => advanceScenes(s, 1)],
	["rAdvanceTurns", (s: SpellkaveSession) => advanceTurns(s, 1n, 1)],
	["debugSetRngSeed", (s: SpellkaveSession) => setDebugRngSeed(s, 1n)],
] as const;

it.each(tickCalls)("%s throws a decoded refusal and preserves its cause", async (name, run) => {
	const cause = refusal();
	const session = { conn: { reducers: { [name]: async () => { throw cause; } } } } as unknown as SpellkaveSession;
	await expect(run(session)).rejects.toMatchObject({ name: "ReducerRefusalError", ...envelope, cause });
});
