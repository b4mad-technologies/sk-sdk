// Injected SDK handshake/lifecycle and contract-derived rows, never a world recording.
import type { connect, SpellkaveSession } from "@spellkave/world-client";
import { snapshotDbFromRows } from "@spellkave/world-client/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import { credentialDeadline, openWorldBinding, SessionAuthenticationError } from "../world-binding";
import { SessionClosedError } from "../session-errors";
import { LOCAL_CREDENTIAL_LEASE_MS, validateLocalCredential } from "../node/local-credential";

const target = { url: "http://localhost:3000/", db: "world" };
const alice = "a".repeat(64), bob = "b".repeat(64);
function token(exp: unknown) {
	return `e30.${Buffer.from(JSON.stringify(exp === undefined ? {} : { exp })).toString("base64url")}.signature`;
}
function deferred<T>() {
	let resolve!: (value: T) => void;
	const promise = new Promise<T>((done) => { resolve = done; });
	return { promise, resolve };
}
function transport(identities: (string | undefined)[] = [alice], ready?: Promise<void>) {
	const callbacks: Parameters<typeof connect>[1][] = [];
	const opened: { disconnect: ReturnType<typeof vi.fn> }[] = [];
	const rows = snapshotDbFromRows({ world_time: [{ tick: 7n }], actor: [], actor_identity: [] });
	const connectFn = vi.fn<typeof connect>(async (_args, events) => {
		callbacks.push(events);
		const identity = identities.shift();
		const port = {
			ready: ready ?? Promise.resolve(),
			authenticatedIdentity: identity === undefined ? undefined : { toHexString: () => identity },
			conn: { db: rows },
			disconnect: vi.fn(), replaceReaderManifests: vi.fn(async () => {}),
		};
		opened.push(port);
		// SDK transport port only; every row above is typed against the public contract.
		return port as unknown as SpellkaveSession;
	});
	return { connectFn, callbacks, opened };
}
afterEach(() => { vi.unstubAllEnvs(); vi.useRealTimers(); });

describe("authenticated world lifecycle without an actor", () => {
	it("requires a caller credential and never falls through to the environment", async () => {
		vi.stubEnv("SPELLKAVE_CONNECT_TOKEN", "gateway-credential");
		const h = transport();
		for (const missing of [undefined, "", "  "]) {
			await expect(openWorldBinding(target, { token: missing, connectFn: h.connectFn })).rejects.toBeInstanceOf(SessionAuthenticationError);
		}
		expect(h.connectFn).not.toHaveBeenCalled();
	});

	it("supplies host-owned shape telemetry to SDK connections", async () => {
		vi.stubEnv("SPELLKAVE_AGENT_OBS_OTLP_ENDPOINT", "https://telemetry.example/v1/logs");
		const fetchFn = vi.fn().mockResolvedValue({ ok: true, status: 200 });
		vi.stubGlobal("fetch", fetchFn);
		const h = transport();
		const world = await openWorldBinding(target, {
			token: "test", leaseExpiresAt: Date.now() + 1000, connectFn: h.connectFn,
		});
		try {
			await h.connectFn.mock.calls[0]![0].onShapeMismatch!([{
				shape_mode: "warn", shape_database: "world", shape_item: "table actor",
				shape_detail: "column changed", client_epoch: 1,
			}], "42");
			expect(fetchFn).toHaveBeenCalledOnce();
			expect(String(fetchFn.mock.calls[0]![1].body)).toContain("contract_shape_mismatch");
		} finally { world.close(); vi.unstubAllGlobals(); }
	});

	it("keys worlds from the handshake identity and exposes an actorless snapshot/revision", async () => {
		const h = transport([alice, bob]);
		const first = await openWorldBinding(target, { token: token(Date.now()/1000 + 300), connectFn: h.connectFn });
		const second = await openWorldBinding(target, { token: token(Date.now()/1000 + 300), connectFn: h.connectFn });
		try {
			expect(first.binding).toEqual({ url: "http://127.0.0.1:3000", db: "world", identity: alice });
			expect(first.key).not.toBe(second.key);
			expect(h.connectFn.mock.calls[0]![0].connectedActorId).toBe("");
			expect(h.connectFn.mock.calls[0]![0].url).toBe(target.url);
			expect([...first.snapshot().world_time!.iter()]).toEqual([{ tick: 7n }]);
			const listener = vi.fn();
			first.onUpdate(listener);
			h.callbacks[0]!.onUpdate("world_time");
			expect(listener).toHaveBeenCalledWith("world_time");
			expect(first.revision()).toBe(1);
			expect(second.revision()).toBe(0);
		} finally { first.close(); second.close(); }
	});

	it("refuses missing or mismatched authenticated identities and disconnects", async () => {
		for (const identity of [undefined, bob]) {
			const h = transport([identity]);
			await expect(openWorldBinding(target, { token: "test-credential", leaseExpiresAt: Date.now()+1000, expectedIdentity: alice, connectFn: h.connectFn })).rejects.toBeInstanceOf(SessionAuthenticationError);
			expect(h.opened[0]!.disconnect).toHaveBeenCalledOnce();
		}
	});

	it("aborts pending work, invalidates reads and notifies the host when the credential expires", async () => {
		vi.useFakeTimers();
		const h = transport();
		const lost = vi.fn();
		const world = await openWorldBinding(target, { token: token(Date.now()/1000 + 2), connectFn: h.connectFn, onDisconnect: lost });
		const pending = world.run(() => new Promise<never>(() => {}));
		const refused = expect(pending).rejects.toBeInstanceOf(SessionClosedError);
		await vi.advanceTimersByTimeAsync(2001);
		await refused;
		expect(h.opened[0]!.disconnect).toHaveBeenCalledOnce();
		expect(lost).toHaveBeenCalledOnce();
		expect(() => world.snapshot()).toThrow(SessionClosedError);
		const after = vi.fn(async () => 1);
		await expect(world.run(after)).rejects.toThrow(SessionClosedError);
		expect(after).not.toHaveBeenCalled();
		world.close();
		expect(h.opened[0]!.disconnect).toHaveBeenCalledOnce();
	});

	it("keeps owner close distinct from transport loss and expiry", async () => {
		const h = transport();
		const lost = vi.fn();
		const world = await openWorldBinding(target, {
			token: "test", leaseExpiresAt: Date.now() + 1000,
			connectFn: h.connectFn, onDisconnect: lost,
		});
		world.close();
		h.callbacks[0]!.onDisconnect(undefined);
		expect(lost).not.toHaveBeenCalled();
		expect(world.signal.aborted).toBe(true);
	});

	it("disconnects on ready rejection or world loss and refuses reads of the old cache", async () => {
		const failed = transport([alice], Promise.reject(new Error("subscription refused")));
		await expect(openWorldBinding(target, { token: "test", leaseExpiresAt: Date.now()+1000, connectFn: failed.connectFn })).rejects.toThrow("subscription refused");
		expect(failed.opened[0]!.disconnect).toHaveBeenCalledOnce();
		const h = transport();
		const world = await openWorldBinding(target, { token: "test", leaseExpiresAt: Date.now()+1000, connectFn: h.connectFn });
		h.callbacks[0]!.onDisconnect(undefined);
		expect(world.signal.aborted).toBe(true);
		expect(() => world.session).toThrow(SessionClosedError);
	});

	it("bounds a hanging initial connect by expiry and closes a late connection", async () => {
		vi.useFakeTimers();
		const late = deferred<SpellkaveSession>();
		const connecting = openWorldBinding(target, { token: "test", leaseExpiresAt: Date.now()+1000, connectFn: () => late.promise });
		const refused = expect(connecting).rejects.toThrow(SessionClosedError);
		await vi.advanceTimersByTimeAsync(1001);
		await refused;
		const h = transport();
		const session = await h.connectFn({ url: target.url, db: target.db, token: "test", connectedActorId: "" }, { onError() {}, onDisconnect() {}, onUpdate() {} });
		late.resolve(session);
		await Promise.resolve();
		expect(h.opened[0]!.disconnect).toHaveBeenCalledOnce();
	});

	it("rejects pending results from a former connection generation", async () => {
		const h = transport([alice, alice]);
		const world = await openWorldBinding(target, { token: "test", leaseExpiresAt: Date.now()+1000, connectFn: h.connectFn });
		const data = deferred<string>();
		const reading = world.run(() => data.promise);
		await world.prepareActor("hero", []);
		data.resolve("previous generation");
		await expect(reading).rejects.toThrow("World generation changed");
		world.close();
	});

	it("refuses identity drift when rebuilding an actorless binding, without accepting another actor", async () => {
		const h = transport([alice, bob]);
		const world = await openWorldBinding(target, { token: "test", leaseExpiresAt: Date.now()+1000, connectFn: h.connectFn });
		await expect(world.prepareActor("hero", [])).rejects.toBeInstanceOf(SessionAuthenticationError);
		expect(world.signal.aborted).toBe(true);
		expect(h.opened.every((port) => port.disconnect.mock.calls.length === 1)).toBe(true);
	});
});

describe("explicit credential lifetime", () => {
	it("uses the earlier deadline and refuses missing, invalid, expired or unknown lifetimes", () => {
		const now = 100_000;
		expect(credentialDeadline(token(300), 200_000, now)).toBe(200_000);
		expect(credentialDeadline(token(200), 300_000, now)).toBe(200_000);
		expect(credentialDeadline(token(undefined), 200_000, now)).toBe(200_000);
		for (const args of [[token(undefined)], [token("soon"), 200_000], [token(50), 200_000], [token(300), Infinity], [token(300), 50_000]] as const) {
			expect(() => credentialDeadline(args[0], args[1], now)).toThrow(SessionAuthenticationError);
		}
		expect(validateLocalCredential("local-credential", now)).toBe("local-credential");
		expect(LOCAL_CREDENTIAL_LEASE_MS).toBe(3_600_000);
	});
});
