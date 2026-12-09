import type { ActorClient } from "@spellkave/world-client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { attachLocalSessionDaemon } from "../../node/local-client";
import { SessionDaemonClient, type EnsureDaemon } from "../../node/client";
import { createConnectionController, type ConnectionControllerDeps } from "../../node/connection-controller";
import { LOCAL_CREDENTIAL_LEASE_MS, localCredentialLeaseDeadline } from "../../node/local-credential";

const binding = { url: "http://localhost:3000", db: "world", identity: "alice", actorId: "hero" };
afterEach(() => vi.restoreAllMocks());

describe("local credential deadlines", () => {
	it("leaves an exp-bearing credential at its actual deadline", () => {
		const token = `e30.${Buffer.from(JSON.stringify({ exp: 999999 })).toString("base64url")}.sig`;
		expect(localCredentialLeaseDeadline(token, 1000)).toBeUndefined();
		expect(localCredentialLeaseDeadline("opaque", 1000)).toBe(1000 + LOCAL_CREDENTIAL_LEASE_MS);
	});

	it("renews the stdio client's credential before the next dispatch, without replay after a send", async () => {
		let now = 1000;
		const resolve = vi.fn(() => ({ binding, token: `credential-${now}` }));
		const ensureDaemonFn = vi.fn<EnsureDaemon>(async () => ({ socketPath: "unused", spawned: true }));
		const sent = vi.spyOn(SessionDaemonClient.prototype, "request").mockResolvedValue({ id: 1, ok: true, result: {} });
		const client = await attachLocalSessionDaemon(resolve, { now: () => now, ensureDaemonFn });
		await client.status();
		now += LOCAL_CREDENTIAL_LEASE_MS;
		await Promise.all([client.invoke("scene", {}), client.status()]);
		expect(resolve).toHaveBeenCalledTimes(3);
		expect(ensureDaemonFn.mock.calls[2]).toEqual([
			binding, { token: `credential-${now}`, leaseExpiresAt: now + LOCAL_CREDENTIAL_LEASE_MS },
		]);
		expect(sent).toHaveBeenCalledTimes(3);
		sent.mockRejectedValueOnce(new Error("lost after send"));
		await expect(client.invoke("move", {})).rejects.toThrow("lost after send");
		expect(sent).toHaveBeenCalledTimes(4);
		expect(resolve).toHaveBeenCalledTimes(4);
	});

	it("makes controller expiry explicit and re-resolves only through awaited ensureActive", async () => {
		let now = 1000;
		const resolveHostLogin = vi.fn(() => `credential-${now}`);
		const openConnection = vi.fn<ConnectionControllerDeps["openConnection"]>(async (_input, callbacks) => ({
			expiresAt: now + LOCAL_CREDENTIAL_LEASE_MS,
			session: { conn: {}, ready: Promise.resolve(), disconnect: vi.fn(() => callbacks.onDisconnect()) },
			actorId: "hero",
			actorClient: {} as ActorClient,
		}));
		const controller = createConnectionController({
			now: () => now, resolveHostLogin, openConnection,
			resolveSharedConnection: () => { throw new Error("direct input only"); },
			loadProfile: () => { throw new Error("direct input only"); },
			resolveCredential: () => { throw new Error("login only"); },
			rememberProfile: () => {},
		});
		await controller.connect({ url: binding.url, db: binding.db, actor: binding.actorId });
		const before = controller.active();
		now += LOCAL_CREDENTIAL_LEASE_MS;
		expect(() => controller.active()).toThrow("reconnect required");
		expect(openConnection).toHaveBeenCalledOnce();
		const [first, second] = await Promise.all([controller.ensureActive(), controller.ensureActive()]);
		expect(first).toBe(second);
		expect(first).not.toBe(before);
		expect(resolveHostLogin).toHaveBeenCalledTimes(2);
		expect(openConnection.mock.calls[1]?.[0]).toMatchObject({ token: `credential-${now}` });
		now += LOCAL_CREDENTIAL_LEASE_MS;
		await controller.disconnect();
		expect(controller.active()).toBeUndefined();
		expect(await controller.ensureActive()).toBeUndefined();
	});
});
