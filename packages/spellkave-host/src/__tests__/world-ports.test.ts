// Contract-derived rows and injected transport; no server or recordings.
import type { connect, SpellkaveSession } from "@spellkave/world-client";
import { snapshotDbFromRows } from "@spellkave/world-client/testing";
import { afterEach, expect, it, vi } from "vitest";
import { openWorldBinding, WORLD_CREDENTIAL_EXPIRED_MESSAGE } from "../world-binding";
import { guardWorldPort } from "../world-ports";
import { createWorldManifestApplyPort } from "../world-manifest";
import { createWorldPublisherSqlReader } from "../world-publisher";

async function owner(lifetime = 1000, publisher = false) {
	const digests: { manifestDigest: string }[] = [];
	const db = snapshotDbFromRows({ manifest_apply_digest: digests, manifest_apply_outcome: [], world_time: [{ tick: 7n }] });
	let events!: Parameters<typeof connect>[1];
	const disconnect = vi.fn();
	const session = { ready: Promise.resolve(), authenticatedIdentity: { toHexString: () => "a".repeat(64) },
		authenticatedToken: "exchanged", readsAsPublisher: publisher, conn: { db }, disconnect,
		replaceReaderManifests: async () => {} } as unknown as SpellkaveSession;
	const world = await openWorldBinding({ url: "http://fixture.invalid", db: "world" }, {
		token: "explicit", leaseExpiresAt: Date.now() + lifetime,
		connectFn: async (_args, callbacks) => { events = callbacks; return session; },
	});
	return { world, session, get events() { return events; }, disconnect, digests };
}
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it("keeps synchronous port results synchronous and rejects cached/pending work at expiry while close remains usable", async () => {
	vi.useFakeTimers();
	const h = await owner();
	let finish!: (value: string) => void;
	const close = vi.fn(() => h.world.close());
	const port = guardWorldPort(h.world, Object.freeze({ nested: Object.freeze({ read: () => 7, pending: () => new Promise<string>((done) => { finish = done; }) }), close }));
	expect(port.nested.read()).toBe(7);
	const cachedRead = port.nested.read;
	const pending = port.nested.pending();
	const rejected = expect(pending).rejects.toThrow(WORLD_CREDENTIAL_EXPIRED_MESSAGE);
	await vi.advanceTimersByTimeAsync(1000);
	await rejected;
	expect(cachedRead).toThrow(WORLD_CREDENTIAL_EXPIRED_MESSAGE);
	expect(() => port.nested.read()).toThrow(WORLD_CREDENTIAL_EXPIRED_MESSAGE);
	finish("late"); await vi.advanceTimersByTimeAsync(0);
	port.close(); port.close();
	expect(h.disconnect).toHaveBeenCalledOnce();
});

it("rejects old port generations and closes on transport/subscription errors", async () => {
	const h = await owner();
	const port = guardWorldPort(h.world, { read: () => "old", close: () => h.world.close() });
	const previous = h.events;
	await h.world.prepareActor("actor", []);
	previous.onError(new Error("old transport"));
	expect(h.world.signal.aborted).toBe(false);
	expect(() => port.read()).toThrow("World generation changed");
	h.events.onError(new Error("subscription failed"));
	expect(h.world.signal.aborted).toBe(true);
	port.close();
});

it("cancels the actual manifest observer watchdog when its owner expires", async () => {
	vi.useFakeTimers();
	const h = await owner();
	const apply = createWorldManifestApplyPort(h.world);
	const pending = apply({ digestHandle: h.world.snapshot().manifest_apply_digest, outcomeHandle: h.world.snapshot().manifest_apply_outcome,
		enqueue: async () => {}, label: "fixture apply" });
	const rejected = expect(pending).rejects.toThrow(WORLD_CREDENTIAL_EXPIRED_MESSAGE);
	await vi.advanceTimersByTimeAsync(0);
	expect(vi.getTimerCount()).toBe(2); // owner expiry + observed-apply watchdog; no polling.
	await vi.advanceTimersByTimeAsync(1000);
	await rejected;
	expect(vi.getTimerCount()).toBe(0);
});

it("observes a seal, removes its watchdog and does not enqueue through a closed owner", async () => {
	vi.useFakeTimers();
	const h = await owner();
	const enqueue = vi.fn(async () => {});
	const apply = createWorldManifestApplyPort(h.world);
	const pending = apply({ digestHandle: h.world.snapshot().manifest_apply_digest, outcomeHandle: undefined, enqueue });
	await vi.advanceTimersByTimeAsync(0);
	h.digests.push({ manifestDigest: "sealed" }); h.events.onUpdate("manifest_apply_digest");
	await expect(pending).resolves.toMatchObject({ ok: true, digest: "sealed" });
	expect(vi.getTimerCount()).toBe(1);
	h.world.close();
	await expect(apply({ digestHandle: undefined, outcomeHandle: undefined, enqueue })).rejects.toThrow();
	expect(enqueue).toHaveBeenCalledOnce();
});

it("checks publisher authority before and after SQL and passes the exchanged credential with cancellation", async () => {
	const h = await owner(60_000, true);
	let finish!: (rows: Record<string, unknown>[]) => void;
	const query = vi.fn(() => new Promise<Record<string, unknown>[]>((done) => { finish = done; }));
	const reader = vi.fn(() => query);
	const sql = createWorldPublisherSqlReader(h.world, { url: "http://fixture.invalid", db: "world", token: "explicit", reader });
	expect(reader).toHaveBeenCalledWith(expect.objectContaining({ token: "exchanged", fetch: expect.any(Function) }));
	const pending = sql("SELECT anything");
	Object.defineProperty(h.session, "readsAsPublisher", { value: false }); finish([{ secret: "private" }]);
	await expect(pending).rejects.toThrow("publisher access required");
	await expect(sql("SELECT anything")).rejects.toThrow("publisher access required");
	expect(query).toHaveBeenCalledOnce(); h.world.close();
});

it("aborts real publisher HTTP work with its owner rather than leaving a fetch alive", async () => {
	vi.useFakeTimers();
	const h = await owner(1000, true);
	let signal: AbortSignal | undefined;
	vi.stubGlobal("fetch", vi.fn((_input, init: RequestInit) => new Promise((_resolve, reject) => {
		signal = init.signal ?? undefined;
		signal!.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
	})));
	const query = createWorldPublisherSqlReader(h.world, { url: "http://fixture.invalid", db: "world", token: "explicit" });
	const pending = h.world.run(() => query("SELECT unused"));
	const rejected = expect(pending).rejects.toThrow(WORLD_CREDENTIAL_EXPIRED_MESSAGE);
	await vi.advanceTimersByTimeAsync(1000); await rejected;
	expect(signal?.aborted).toBe(true);
});
