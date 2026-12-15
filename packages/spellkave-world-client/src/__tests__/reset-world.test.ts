import { expect, it, vi } from "vitest";
import { InternalError, SenderError, DisconnectedError } from "spacetimedb";
import type { SpellkaveSession } from "../connection";
import { resetWorld, WorldResetTransactionError } from "../core/reducers/reset.ts";

const session = (call: () => Promise<void>) => ({ conn: { reducers: { rResetWorld: call } } }) as unknown as SpellkaveSession;
it("calls the reset reducer with no arguments exactly once", async () => {
	const call = vi.fn(async () => {}); await resetWorld(session(call)); expect(call).toHaveBeenCalledExactlyOnceWith({});
});
it("maps typed host aborts, never matches host text", async () => {
	const cause = new InternalError("host text can vary");
	await expect(resetWorld(session(async () => { throw cause; }))).rejects.toBeInstanceOf(WorldResetTransactionError);
	await expect(resetWorld(session(async () => { throw cause; }))).rejects.toMatchObject({ message: "the reset did not fit in one transaction; nothing was changed", cause });
});
it("retains structured server refusals", async () => {
	const refusal = { code: "AUTH-DIRECT-001", message: "admin only", retryable: false, details: null };
	await expect(resetWorld(session(async () => { throw new SenderError(JSON.stringify(refusal)); }))).rejects.toMatchObject({ name: "ReducerRefusalError", ...refusal });
});
it("does not claim rollback on a disconnect or an untyped error containing abort-like text", async () => {
	for (const error of [new DisconnectedError(), new Error("InternalError transaction budget exceeded")]) {
		await expect(resetWorld(session(async () => { throw error; }))).rejects.toBe(error);
	}
});
