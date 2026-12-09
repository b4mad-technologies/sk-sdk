import { DisconnectedError, UnknownCallResultError } from "spacetimedb";
import { describe, expect, it, vi } from "vitest";
import { rReleaseActorWrapper, type ControlReducerPort } from "../core/actor_control";
import { freezeDriverReducers, type DriverToken } from "../core/driver_control";
import { asActorId } from "../core/ids";
import { rReleaseActorWrapper as rootExport } from "../index";
import { refusalError } from "../testing";

describe("actor seat release", () => {
	it("exports the wrapper and sends a selected actor ID without losing precision", async () => {
		const release: ControlReducerPort["rReleaseActor"] = vi.fn(async () => {});
		const actorId = asActorId("9007199254740993");
		expect(rootExport).toBe(rReleaseActorWrapper);
		expect(await rReleaseActorWrapper(release, actorId)).toEqual({
			status: "submitted", actor_id: actorId,
		});
		expect(release).toHaveBeenCalledWith({ actorId: 9007199254740993n });
	});

	it("omits the actor selector to release all eligible seats, even without cached bindings", async () => {
		const release = vi.fn(async () => {});
		expect(await rReleaseActorWrapper(release)).toEqual({ status: "submitted" });
		expect(release).toHaveBeenCalledWith({ actorId: undefined });
	});

	it.each(["driver_release_while_held", "driver_summon_while_held", "SEAT-PIN-001", "SEAT-ERROR-001"])(
		"preserves the shared refusal envelope for %s", async (code) => {
			const release = vi.fn(async () => {
				throw refusalError(code, { message: "Release refused", retryable: false });
			});
			expect(await rReleaseActorWrapper(release, asActorId("7"))).toEqual({
				status: "rejected", actor_id: "7", refusal_code: code,
				retryable: false, reason: "Release refused",
			});
		},
	);

	it("keeps transport uncertainty separate from a known local rejection", async () => {
		expect(await rReleaseActorWrapper(async () => { throw new UnknownCallResultError(); }))
			.toMatchObject({ status: "unobservable" });
		expect(await rReleaseActorWrapper(async () => { throw new DisconnectedError(); }))
			.toMatchObject({ status: "rejected", host_code: "not_connected" });
	});

	it("does not inject a driver token into the identity-authorized release", async () => {
		const release = vi.fn(async () => {});
		const token: DriverToken = {
			worldInstanceId: "world", actorId: 7n, bodyEntityId: 9n, generation: 2n,
		};
		const port = freezeDriverReducers({ rReleaseActor: release }, token);
		await rReleaseActorWrapper(port.rReleaseActor);
		expect(release).toHaveBeenCalledWith({ actorId: undefined });
	});
});
