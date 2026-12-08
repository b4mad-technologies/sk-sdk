// Contract-derived rows and injected transport; no server or recorded world state.
import type { connect, SpellkaveSession } from "@spellkave/sdk";
import { snapshotDbFromRows, type FixtureRow } from "@spellkave/sdk/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import { openWorldBinding } from "../world-binding";
import { createWorldBindingRegistry, WorldRegistryCapacityError } from "../world-registry";
import { createActorlessSeatPorts } from "../seat-ports";

const target = { url: "http://localhost:3000", db: "world" };
const alice = "a".repeat(64), bob = "b".repeat(64);
function credential(token = "alice") { return { token, leaseExpiresAt: Date.now() + 60_000 }; }
function deferred<T>() {
	let resolve!: (value: T) => void;
	const promise = new Promise<T>((done) => { resolve = done; });
	return { promise, resolve };
}
function harness() {
	const actors: FixtureRow<"actor">[] = [{ actorId: 1n, currentBody: 10n }];
	const bindings: FixtureRow<"actor_identity">[] = [{ actorId: 1n, role: "primary", boundAtTick: 2n }];
	const seats: FixtureRow<"seat">[] = [{ actorId: 1n, entityId: 10n, name: "Hero", claimed: false, embodied: true }];
	const db = snapshotDbFromRows({ actor: actors, actor_identity: bindings, seat: seats, world_time: [{ tick: 7n }] });
	const channels: { token: string; session: SpellkaveSession; disconnect: ReturnType<typeof vi.fn>;
		replace: ReturnType<typeof vi.fn>; claim: ReturnType<typeof vi.fn>; events: Parameters<typeof connect>[1] }[] = [];
	const connectFn = vi.fn<typeof connect>(async (args, events) => {
		const disconnect = vi.fn();
		const replace = vi.fn(async () => {});
		const claim = vi.fn(async () => {});
		const callerDb = args.token === "bob"
			? snapshotDbFromRows({ world_time: [{ tick: 99n }], actor: [], actor_identity: [], seat: [] })
			: db;
		const session = {
			ready: Promise.resolve(),
			authenticatedIdentity: { toHexString: () => args.token === "bob" ? bob : alice },
			conn: { db: callerDb, reducers: { rClaimActor: claim } }, disconnect, replaceReaderManifests: replace,
		} as unknown as SpellkaveSession; // Only the SDK transport port is faked.
		channels.push({ token: args.token!, session, disconnect, replace, claim, events });
		return session;
	});
	const registry = createWorldBindingRegistry({
		open: (world, deps) => openWorldBinding(world, { ...deps, connectFn }),
	});
	return { registry, channels, connectFn, db, actors, bindings, seats };
}
afterEach(() => vi.useRealTimers());

describe("authenticated in-process world registry", () => {
	it("deduplicates exact credentials, keys by handshake identity and hydrates a live reader union", async () => {
		const h = harness();
		const auth = credential();
		try {
			const [one, two] = await Promise.all([
				h.registry.acquire(target, auth, [{ requiredTables: ["actor"] }]),
				h.registry.acquire({ ...target, url: "http://127.0.0.1:3000/" }, auth, [{ requiredTables: ["seat"] }]),
			]);
			expect(h.connectFn).toHaveBeenCalledOnce();
			expect(one.binding.identity).toBe(alice);
			expect(one.generation).toBe(two.generation);
			expect(h.channels[0]!.replace).toHaveBeenCalledWith([{ requiredTables: ["actor", "seat"] }]);
			h.channels[0]!.events.onUpdate("actor_identity");
			expect(two.revision()).toBe(1);
			one.release();
			expect(() => one.read(() => 1)).toThrow("lease is closed");
			expect(two.read(() => "live")).toBe("live");
			two.release();
		} finally { h.registry.close(); }
	});

	it("serializes one identity/world's claims while preserving each exact bearer channel", async () => {
		const h = harness();
		const one = await h.registry.acquire(target, credential("alice-seat-1"));
		const two = await h.registry.acquire(target, credential("alice-seat-2"));
		const other = await h.registry.acquire(target, credential("bob"));
		const gate = deferred<void>();
		const calls: SpellkaveSession[] = [];
		try {
			const first = one.mutate(async (session) => { calls.push(session); await gate.promise; });
			const second = two.mutate(async (session) => { calls.push(session); });
			await other.mutate(async (session) => { expect(session).toBe(h.channels[2]!.session); });
			expect(calls).toEqual([h.channels[0]!.session]);
			gate.resolve();
			await Promise.all([first, second]);
			expect(calls).toEqual([h.channels[0]!.session, h.channels[1]!.session]);
			expect(other.binding.identity).toBe(bob);
			expect(one.read((db) => [...db.world_time!.iter()][0]!.tick)).toBe(7n);
			expect(other.read((db) => [...db.world_time!.iter()][0]!.tick)).toBe(99n);
			expect(h.channels.map((channel) => channel.token)).toEqual(["alice-seat-1", "alice-seat-2", "bob"]);
		} finally { h.registry.close(); }
	});

	it("bounds queued mutations and pins a released lease until its in-flight write settles", async () => {
		const h = harness();
		const registry = createWorldBindingRegistry({
			maxBindings: 1, maxPendingMutations: 1,
			open: (world, deps) => openWorldBinding(world, { ...deps, connectFn: h.connectFn }),
		});
		const gate = deferred<void>();
		try {
			const lease = await registry.acquire(target, credential());
			const pending = lease.mutate(() => gate.promise);
			const refused = expect(pending).rejects.toThrow("lease is closed");
			const neverSent = vi.fn(async () => {});
			await expect(lease.mutate(neverSent)).rejects.toThrow("queue is full");
			expect(neverSent).not.toHaveBeenCalled();
			lease.release();
			await expect(registry.acquire(target, credential("bob"))).rejects.toThrow(WorldRegistryCapacityError);
			gate.resolve();
			await refused;
			const next = await registry.acquire(target, credential("bob"));
			next.release();
		} finally { registry.close(); h.registry.close(); }
	});

	it("bounds capacity, evicts idle LRU channels and never evicts a busy lease", async () => {
		const h = harness();
		const registry = createWorldBindingRegistry({
			maxBindings: 1,
			open: (world, deps) => openWorldBinding(world, { ...deps, connectFn: h.connectFn }),
		});
		try {
			const one = await registry.acquire(target, credential());
			await expect(registry.acquire(target, credential("bob"))).rejects.toBeInstanceOf(WorldRegistryCapacityError);
			one.release();
			const next = await registry.acquire(target, credential("bob"));
			expect(h.channels[0]!.disconnect).toHaveBeenCalledOnce();
			expect(next.generation).toBeGreaterThan(one.generation);
			next.release();
		} finally { registry.close(); h.registry.close(); }
	});

	it("expires held leases, aborts in-flight writes, and evicts idle channels after release", async () => {
		vi.useFakeTimers();
		const h = harness();
		const registry = createWorldBindingRegistry({
			idleMs: 10,
			open: (world, deps) => openWorldBinding(world, { ...deps, connectFn: h.connectFn }),
		});
		try {
			const idle = await registry.acquire(target, credential());
			await vi.advanceTimersByTimeAsync(11);
			expect(h.channels[0]!.disconnect).not.toHaveBeenCalled();
			idle.release();
			await vi.advanceTimersByTimeAsync(11);
			expect(h.channels[0]!.disconnect).toHaveBeenCalledOnce();
			const lease = await registry.acquire(target, { token: "bob", leaseExpiresAt: Date.now() + 20 });
			const refused = expect(lease.mutate(() => new Promise<never>(() => {}))).rejects.toThrow();
			await vi.advanceTimersByTimeAsync(21);
			await refused;
			expect(() => lease.read(() => "stale")).toThrow();
		} finally { registry.close(); h.registry.close(); }
	});

	it("bounds an abandoned open until its late transport settles", async () => {
		vi.useFakeTimers();
		const h = harness();
		const delayed = deferred<void>(), started = deferred<void>(), finished = deferred<void>();
		const registry = createWorldBindingRegistry({
			maxBindings: 1, openTimeoutMs: 10,
			open: async (world, deps) => {
				started.resolve();
				await delayed.promise;
				const result = await openWorldBinding(world, { ...deps, connectFn: h.connectFn });
				finished.resolve();
				return result;
			},
		});
		try {
			const pending = registry.acquire(target, credential());
			const refused = expect(pending).rejects.toThrow("timed out");
			await started.promise;
			await vi.advanceTimersByTimeAsync(11);
			await refused;
			await expect(registry.acquire(target, credential("bob"))).rejects.toThrow(WorldRegistryCapacityError);
			delayed.resolve();
			await finished.promise;
			await vi.advanceTimersByTimeAsync(0);
			expect(h.channels[0]!.disconnect).toHaveBeenCalledOnce();
			const next = await registry.acquire(target, credential("bob"));
			expect(next.binding.identity).toBe(bob);
			next.release();
		} finally { registry.close(); h.registry.close(); }
	});

	it("fails closed on reader hydration errors rather than serving an old snapshot", async () => {
		const h = harness();
		const auth = credential();
		try {
			const lease = await h.registry.acquire(target, auth, [{ requiredTables: ["actor"] }]);
			h.channels[0]!.replace.mockRejectedValueOnce(new Error("reader refused"));
			await expect(h.registry.acquire(target, auth, [{ requiredTables: ["seat"] }])).rejects.toThrow("reader refused");
			expect(() => lease.read(() => "old")).toThrow();
			expect(h.channels[0]!.disconnect).toHaveBeenCalledOnce();
		} finally { h.registry.close(); }
	});

	it("closes pending opens promptly and disconnects their late world", async () => {
		const h = harness();
		const delayed = deferred<void>();
		const started = deferred<void>();
		const registry = createWorldBindingRegistry({
			open: async (world, deps) => {
				started.resolve();
				await delayed.promise;
				return openWorldBinding(world, { ...deps, connectFn: h.connectFn });
			},
		});
		const opening = registry.acquire(target, credential());
		await started.promise;
		registry.close();
		await expect(opening).rejects.toThrow();
		delayed.resolve();
		await vi.waitFor(() => expect(h.channels[0]?.disconnect).toHaveBeenCalledOnce());
		h.registry.close();
	});
});

describe("actorless seat ports", () => {
	it("projects live held/offered seats and claims through the caller's own connection", async () => {
		const h = harness();
		const ports = createActorlessSeatPorts(h.registry);
		const auth = credential();
		try {
			expect(await ports.findSeat(target, auth)).toMatchObject({ actorId: "10", boundAtTick: 2, role: "primary" });
			expect(await ports.heldSeats(target, auth)).toEqual([{ seatActorId: "1", bodyId: "10", boundAtTick: 2 }]);
			h.bindings.splice(0);
			expect(await ports.findSeat(target, auth)).toBeNull();
			expect(await ports.heldSeats(target, auth)).toEqual([]);
			expect((await ports.snapshot(target, auth)).seats[0]).toMatchObject({ claimed: false, embodied: true });
			await ports.claim(target, auth, "1");
			expect(h.channels[0]!.claim).toHaveBeenCalledWith({ actorId: 1n, role: "primary" });
			expect(h.connectFn).toHaveBeenCalledOnce();
			await expect(ports.claim(target, auth, "0")).rejects.toThrow("positive u64");
		} finally { h.registry.close(); }
	});
});
