// Contract-derived rows and injected transport; no server or recorded world state.
import type { connect, ReaderManifest, SpellkaveSession } from "@spellkave/world-client";
import { snapshotDbFromRows, refusalError, catalogueRefusal, type FixtureRow } from "@spellkave/world-client/testing";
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
	it("rejects missing credentials and unknown lifetimes before reusing a cached channel", async () => {
		const h = harness();
		try {
			const valid = await h.registry.acquire(target, credential());
			await expect(h.registry.acquire(target, { token: "" })).rejects.toThrow();
			await expect(h.registry.acquire(target, { token: "alice" })).rejects.toThrow("future exp");
			expect(h.connectFn).toHaveBeenCalledOnce();
			valid.release();
		} finally { h.registry.close(); }
	});

	it("keeps an idle channel through a two-minute pause and evicts five minutes after reuse", async () => {
		vi.useFakeTimers();
		const h = harness();
		const stable = { token: "alice", leaseExpiresAt: Date.now() + 10 * 60_000 };
		try {
			const first = await h.registry.acquire(target, stable);
			first.release();
			await vi.advanceTimersByTimeAsync(2 * 60_000);
			expect(h.channels[0]!.disconnect).not.toHaveBeenCalled();
			const later = await h.registry.acquire(target, stable);
			expect(later.generation).toBe(first.generation);
			later.release();
			await vi.advanceTimersByTimeAsync(5 * 60_000);
			expect(h.channels[0]!.disconnect).toHaveBeenCalledOnce();
		} finally { h.registry.close(); }
	});

	it("reuses a no-exp credential's stable host deadline across later acquires", async () => {
		vi.useFakeTimers();
		const h = harness();
		const stable = credential();
		try {
			const first = await h.registry.acquire(target, stable);
			first.release();
			await vi.advanceTimersByTimeAsync(1000);
			const later = await h.registry.acquire(target, stable);
			try {
				expect(h.connectFn).toHaveBeenCalledOnce();
				expect(later.generation).toBe(first.generation);
				expect(later.expiresAt).toBe(stable.leaseExpiresAt);
			} finally { later.release(); }
		} finally { h.registry.close(); }
	});

	it("captures the target, credential deadline and reader request before asynchronous lookup", async () => {
		const h = harness();
		const world = { ...target };
		const auth = credential();
		const originalDeadline = auth.leaseExpiresAt;
		const tables: ReaderManifest["requiredTables"][number][] = ["world_time", "actor", "actor"];
		try {
			const pending = h.registry.acquire(world, auth, [{ requiredTables: tables }]);
			world.db = "another-world";
			auth.leaseExpiresAt += 60_000;
			tables.push("seat");
			const lease = await pending;
			expect(lease.binding.db).toBe(target.db);
			expect(lease.expiresAt).toBe(originalDeadline);
			expect(h.connectFn.mock.calls[0]![0]).toMatchObject({
				db: target.db, readerManifests: [{ requiredTables: ["actor", "world_time"] }],
			});
			lease.release();
		} finally { h.registry.close(); }
	});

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
			const extra = await h.registry.acquire(target, auth, [{ requiredTables: ["config"] }]);
			expect(h.channels[0]!.replace).toHaveBeenLastCalledWith([
				{ requiredTables: ["actor", "config", "seat"] },
			]);
			extra.release();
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

	it("rejects an expired queued credential before the preceding caller finishes, without sending it", async () => {
		vi.useFakeTimers();
		const h = harness();
		const gate = deferred<void>();
		try {
			const first = await h.registry.acquire(target, credential("alice-long"));
			const second = await h.registry.acquire(target, { token: "alice-short", leaseExpiresAt: Date.now() + 20 });
			const active = first.mutate(() => gate.promise);
			const neverSent = vi.fn(async () => {});
			const refused = expect(second.mutate(neverSent)).rejects.toThrow();
			await vi.advanceTimersByTimeAsync(21);
			await refused;
			expect(neverSent).not.toHaveBeenCalled();
			gate.resolve();
			await active;
			expect(neverSent).not.toHaveBeenCalled();
		} finally { gate.resolve(); h.registry.close(); }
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

	it("evicts a subscription-faulted channel even without a transport disconnect", async () => {
		const h = harness();
		const auth = credential();
		try {
			const lease = await h.registry.acquire(target, auth);
			h.channels[0]!.events.onError(new Error("subscription failed"));
			expect(() => lease.read(() => "stale")).toThrow();
			expect(h.channels[0]!.disconnect).toHaveBeenCalledOnce();
			const replacement = await h.registry.acquire(target, auth);
			expect(replacement.generation).toBeGreaterThan(lease.generation);
			replacement.release();
		} finally { h.registry.close(); }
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
	it("ranks primary seats before presence and keeps disembodied holdings out of actor routing", async () => {
		const h = harness();
		h.actors.push({ actorId: 2n, currentBody: 20n }, { actorId: 3n, currentBody: 0n });
		h.bindings.push(
			{ actorId: 2n, role: "presence", boundAtTick: 10n },
			{ actorId: 3n, role: "primary", boundAtTick: 99n },
		);
		const ports = createActorlessSeatPorts(h.registry);
		const auth = credential();
		try {
			expect(await ports.findSeat(target, auth)).toMatchObject({ actorId: "10", role: "primary" });
			expect(await ports.findSeat(target, auth, "3")).toBeNull();
			expect(await ports.findSeat(target, auth, "2")).toBeNull();
			expect(await ports.heldSeats(target, auth)).toEqual([
				{ seatActorId: "3", bodyId: "0", boundAtTick: 99 },
				{ seatActorId: "1", bodyId: "10", boundAtTick: 2 },
			]);
			h.bindings.splice(0, 1);
			expect(await ports.findSeat(target, auth)).toMatchObject({ actorId: "20", role: "presence" });
		} finally { h.registry.close(); }
	});

	it("serializes claims from differently pinned bearers without substituting a connection", async () => {
		const h = harness();
		const ports = createActorlessSeatPorts(h.registry);
		const firstAuth = credential("alice-seat-1"), secondAuth = credential("alice-seat-2");
		const gate = deferred<void>(), started = deferred<void>();
		try {
			await ports.snapshot(target, firstAuth);
			h.channels[0]!.claim.mockImplementationOnce(() => { started.resolve(); return gate.promise; });
			const first = ports.claim(target, firstAuth, "1");
			await started.promise;
			const second = ports.claim(target, secondAuth, "2");
			await vi.waitFor(() => expect(h.channels).toHaveLength(2));
			expect(h.channels[1]!.claim).not.toHaveBeenCalled();
			gate.resolve();
			await Promise.all([first, second]);
			expect(h.channels.map((channel) => channel.token)).toEqual(["alice-seat-1", "alice-seat-2"]);
			expect(h.channels[0]!.claim).toHaveBeenCalledWith({ actorId: 1n, role: "primary" });
			expect(h.channels[1]!.claim).toHaveBeenCalledWith({ actorId: 2n, role: "primary" });
		} finally { gate.resolve(); h.registry.close(); }
	});

	it("classifies a refusal during claim binding acquisition and preserves transport failures", async () => {
		const h = harness();
		const ports = createActorlessSeatPorts(h.registry);
		try {
			const refusal = new Error(JSON.stringify(catalogueRefusal("SEAT-PIN-001")));
			h.connectFn.mockRejectedValueOnce(refusal);
			await expect(ports.claim(target, credential(), "1")).rejects.toMatchObject({ refusalCode: "SEAT-PIN-001", cause: refusal });
			const transport = new Error("connection lost");
			h.connectFn.mockRejectedValueOnce(transport);
			await expect(ports.claim(target, credential(), "1")).rejects.toBe(transport);
		} finally { h.registry.close(); }
	});

	it("preserves a server seat-pin refusal and leaves the mutation lane usable", async () => {
		const h = harness();
		const ports = createActorlessSeatPorts(h.registry);
		const auth = credential();
		try {
			await ports.snapshot(target, auth);
			// Server identity_seats/model/seat_pin.rs uses SEAT-PIN-001.
			const refusal = refusalError("SEAT-PIN-001");
			h.channels[0]!.claim.mockRejectedValueOnce(refusal);
			await expect(ports.claim(target, auth, "2")).rejects.toMatchObject({ refusalCode: "SEAT-PIN-001", cause: refusal, message: refusal.message });
			expect(h.channels[0]!.claim).toHaveBeenCalledOnce();
			await ports.claim(target, auth, "1");
			expect(h.channels[0]!.claim).toHaveBeenCalledTimes(2);
			expect(h.connectFn).toHaveBeenCalledOnce();
		} finally { h.registry.close(); }
	});

	it("reports an unavailable world instead of an empty seat result", async () => {
		const h = harness();
		const ports = createActorlessSeatPorts(h.registry);
		const auth = credential();
		const failure = new Error("world offline");
		h.connectFn.mockImplementationOnce(async (_args, events) => {
			events.onError(failure);
			throw failure;
		});
		try {
			await expect(ports.heldSeats(target, auth)).rejects.toBe(failure);
			expect(await ports.findSeat(target, auth)).toMatchObject({ actorId: "10" });
		} finally { h.registry.close(); }
	});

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
