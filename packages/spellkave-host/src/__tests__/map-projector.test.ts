// Contract-derived rows and injected SQL only. No server, saved snapshots or recordings.
import type { connect, SpellkaveSession } from "@spellkave/world-client";
import { snapshotDbFromRows, type FixtureRow } from "@spellkave/world-client/testing";
import { exportWorld } from "@spellkave/world-map";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createActorlessMapPorts, MapBusyError, MapUnavailableError, type MapProjectionPort } from "../map-projector";
import { createWorldBindingRegistry } from "../world-registry";
import { openWorldBinding } from "../world-binding";
import { projectMapInWorker } from "../node/map-project";

const target = { url: "http://localhost:3000", db: "world" };
const origin = 622215095455449087n;
const identity = (token: string) => (token === "bob" ? "b" : token === "publisher" ? "f" : "a").repeat(64);
const credential = (token = "alice") => ({ token, leaseExpiresAt: Date.now() + 60_000 });
function deferred<T>() {
	let resolve!: (value: T) => void;
	const promise = new Promise<T>((done) => { resolve = done; });
	return { promise, resolve };
}
function harness(project: MapProjectionPort = async (rows, stamp) => exportWorld(rows, stamp)) {
	const nodes: FixtureRow<"place_node">[] = [{ nodeId: "visible", placeGraphId: "demo", substrateId: "outdoor",
		displayName: "Visible place", posPresent: true, posX: 0, posY: 0 }];
	const layers: FixtureRow<"map_layer">[] = [{ mapLayerId: "art", placeGraphId: "demo", assetModule: "module",
		assetPath: "maps/visible.webp", imageWidthPx: 256, imageHeightPx: 256, gridSizePx: 64,
		gridDistanceM: 1, localWidthCells: 4, localHeightCells: 4 }];
	const db = snapshotDbFromRows({ place_node: nodes, place_graph_definition: [{ placeGraphId: "demo",
		substrateId: "outdoor", originCellRes10: origin, metresPerUnit: 1 }], map_layer: layers,
		world_time: [{ tick: 7n }], substrate_definition: [{ substrateId: "outdoor", coordinateKindId: "h3_cell" }] });
	const channels: { session: SpellkaveSession; events: Parameters<typeof connect>[1]; disconnect: ReturnType<typeof vi.fn> }[] = [];
	const connectFn = vi.fn<typeof connect>(async (args, events) => {
		const disconnect = vi.fn();
		const session = { ready: Promise.resolve(), authenticatedIdentity: { toHexString: () => identity(args.token!) },
			authenticatedToken: `exchanged-${args.token}`, readsAsPublisher: args.token === "publisher",
			conn: { db: args.token === "bob" ? snapshotDbFromRows({}) : db }, disconnect,
			replaceReaderManifests: vi.fn(async () => {}) } as unknown as SpellkaveSession;
		channels.push({ session, events, disconnect });
		return session;
	});
	// SQL rows use the SDK HTTP decoder's snake_case contract, not binding rows.
	// DslValue tags follow server/src/engine/kernel/dsl/mirror.rs (Bool/Int/Text).
	const sqlRows: Record<string, Record<string, unknown>[]> = {
		raw_place_graph_definition: [{ place_graph_id: "secret", origin_cell_res10: origin, substrate_id: "outdoor", metres_per_unit: 1 }],
		raw_place_node: [{ node_id: "hidden", place_graph_id: "secret", substrate_id: "outdoor", display_name: "Hidden place", pos_present: true, pos_x: 0, pos_y: 0 }],
		raw_map_layer: [{ map_layer_id: "hidden-art", asset_module: "secret", asset_path: "hidden.webp", place_graph_id: "secret" }],
		world_time: [{ tick: 12n, last_tick_at: { __timestamp_micros_since_unix_epoch__: 1_800_000_000_000_000n } }],
	};
	const query = vi.fn(async (sql: string) => sqlRows[sql.replace("SELECT * FROM ", "")] ?? []);
	const publisherSql = vi.fn(() => query);
	const projectSpy = vi.fn(project);
	const registry = createWorldBindingRegistry({
		open: (world, deps) => openWorldBinding(world, { ...deps, connectFn }),
		map: { project: projectSpy, publisherSql },
	});
	return { db, registry, ports: createActorlessMapPorts(registry), nodes, layers, channels, connectFn,
		project: projectSpy, publisherSql, query, sqlRows };
}
afterEach(() => vi.useRealTimers());

describe("actorless map exports", () => {
	it("reads exactly each caller's delivered views without actor setup or publisher SQL", async () => {
		const h = harness();
		try {
			const alice = await h.ports.mapExport(target, credential());
			const bob = await h.ports.mapExport(target, credential("bob"));
			expect(alice).toMatchObject({ scope: "caller-scoped", authenticated_identity: identity("alice"), satellite_allowed: false, unchanged: false });
			expect(bob).toMatchObject({ scope: "caller-scoped", authenticated_identity: identity("bob"), unchanged: false });
			expect(JSON.stringify(alice)).toContain("Visible place");
			expect(JSON.stringify(bob)).not.toContain("Visible place");
			expect(JSON.stringify(alice)).not.toContain("Hidden place");
			expect(h.publisherSql).not.toHaveBeenCalled();
			expect(h.connectFn.mock.calls.every(([args]) => args.connectedActorId === "")).toBe(true);
			const tables = h.connectFn.mock.calls[0]![0].readerManifests!.flatMap((m) => [...m.requiredTables]);
			expect(tables).toContain("niche_definition");
			expect(tables.some((table) => table.startsWith("raw_"))).toBe(false);
		} finally { h.registry.close(); }
	});

	it("uses only the actual SDK publisher flag and exchanged credential for full SQL", async () => {
		const h = harness();
		try {
			const full = await h.ports.mapExport(target, credential("publisher"));
			expect(full).toMatchObject({ scope: "publisher-full", authenticated_identity: identity("publisher"), satellite_allowed: true });
			expect(h.publisherSql).toHaveBeenCalledWith(expect.objectContaining({ ...target, token: "exchanged-publisher" }));
			expect(JSON.stringify(full)).toContain("Hidden place");
			expect(JSON.stringify(full)).not.toContain("Visible place");
			expect(h.query).toHaveBeenCalledTimes(11);
			expect(h.query.mock.calls.map(([sql]) => sql)).toContain("SELECT * FROM raw_metadata_attachment");
			expect(full.unchanged ? undefined : full.manifest.tick).toBe(12);
			// Publisher full output never enters another caller's channel cache.
			const ordinary = await h.ports.mapExport(target, credential());
			expect(JSON.stringify(ordinary)).not.toContain("Hidden place");
		} finally { h.registry.close(); }
	});

	it("coalesces reads, replies unchanged, ignores time ticks and invalidates row retractions immediately", async () => {
		const gate = deferred<void>();
		const h = harness(async (rows, stamp) => { await gate.promise; return exportWorld(rows, stamp); });
		const auth = credential();
		try {
			const first = h.ports.mapExport(target, auth);
			const second = h.ports.mapExport(target, auth);
			await vi.waitFor(() => expect(h.project).toHaveBeenCalledOnce());
			gate.resolve();
			const [one, two] = await Promise.all([first, second]);
			expect(one).toBe(two);
			h.channels[0]!.events.onUpdate("world_time");
			const condition = { if_generation: one.generation, if_revision: one.revision };
			expect(await h.ports.mapExport(target, auth, condition)).toMatchObject({ unchanged: true });
			expect(h.project).toHaveBeenCalledOnce();
			h.nodes.splice(0);
			h.layers.splice(0);
			h.channels[0]!.events.onUpdate("place_node");
			const withdrawn = await h.ports.mapExport(target, auth, condition);
			expect(withdrawn.unchanged).toBe(false);
			expect(withdrawn.revision).toBeGreaterThan(one.revision);
			expect(JSON.stringify(withdrawn)).not.toContain("Visible place");
			expect(await h.ports.assetAdmission(target, auth, { module: "module", path: "maps/visible.webp" })).toMatchObject({ admitted: false });
		} finally { h.registry.close(); }
	});

	it("cannot answer unchanged with a validator from a previous host/registry lifetime", async () => {
		const before = harness(), after = harness();
		try {
			const previous = await before.ports.mapExport(target, credential());
			before.registry.close();
			after.nodes[0]!.displayName = "Changed after restart";
			const current = await after.ports.mapExport(target, credential(), {
				if_generation: previous.generation, if_revision: previous.revision,
			});
			expect(current.unchanged).toBe(false);
			expect(current.generation).not.toBe(previous.generation);
			expect(JSON.stringify(current)).toContain("Changed after restart");
		} finally { before.registry.close(); after.registry.close(); }
	});

	it("rebuilds once for all waiters after a retraction instead of publishing interrupted work", async () => {
		const gate = deferred<void>();
		const h = harness(async (rows, stamp) => { await gate.promise; return exportWorld(rows, stamp); });
		const auth = credential();
		try {
			const first = h.ports.mapExport(target, auth), second = h.ports.mapExport(target, auth);
			await vi.waitFor(() => expect(h.project).toHaveBeenCalledOnce());
			h.nodes.splice(0); h.channels[0]!.events.onUpdate("place_node"); gate.resolve();
			const [one, two] = await Promise.all([first, second]);
			expect(one).toBe(two);
			expect(JSON.stringify(one)).not.toContain("Visible place");
			expect(h.project).toHaveBeenCalledTimes(2);
		} finally { h.registry.close(); }
	});

	it("stops after the second interrupted build", async () => {
		const h = harness(async (rows, stamp) => {
			h.channels[0]!.events.onUpdate("spatial_environment_state");
			return exportWorld(rows, stamp);
		});
		try {
			await expect(h.ports.mapExport(target, credential())).rejects.toBeInstanceOf(MapUnavailableError);
			expect(h.project).toHaveBeenCalledTimes(2);
		} finally { h.registry.close(); }
	});

	it("keeps the automatic retry inside the first build's 30-second budget", async () => {
		vi.useFakeTimers();
		const first = deferred<void>();
		let calls = 0;
		const h = harness(async (rows, stamp, signal) => {
			if (++calls === 1) { await first.promise; return exportWorld(rows, stamp); }
			return new Promise<never>((_, reject) => signal.addEventListener("abort", () => reject(new Error("cancelled")), { once: true }));
		});
		try {
			const pending = h.ports.mapExport(target, credential());
			const rejected = expect(pending).rejects.toBeInstanceOf(MapUnavailableError);
			await vi.waitFor(() => expect(h.project).toHaveBeenCalledOnce());
			await vi.advanceTimersByTimeAsync(29_000);
			h.channels[0]!.events.onUpdate("map_layer"); first.resolve();
			await vi.waitFor(() => expect(h.project).toHaveBeenCalledTimes(2));
			await vi.advanceTimersByTimeAsync(1_000);
			await rejected;
			expect(h.project).toHaveBeenCalledTimes(2);
		} finally { first.resolve(); h.registry.close(); }
	});

	it("renews publisher SQL at 30 seconds; refusal never falls back to views or stale full data", async () => {
		vi.useFakeTimers();
		const h = harness();
		const auth = credential("publisher");
		try {
			const one = await h.ports.mapExport(target, auth);
			await vi.advanceTimersByTimeAsync(29_999);
			expect(await h.ports.mapExport(target, auth)).toBe(one);
			await vi.advanceTimersByTimeAsync(1);
			h.query.mockRejectedValue(new Error("secret SQL error text"));
			await expect(h.ports.mapExport(target, auth, { if_generation: one.generation, if_revision: one.revision }))
				.rejects.toMatchObject({ code: "map_unavailable", scope: "publisher-full" });
			expect(h.project).toHaveBeenCalledOnce();
			h.query.mockResolvedValue([]);
			const recovered = await h.ports.mapExport(target, auth);
			expect(recovered.revision).toBeGreaterThan(one.revision);
			expect(JSON.stringify(recovered)).not.toContain("Hidden place");
		} finally { h.registry.close(); }
	});

	it("does not retry a refused SQL statement even when a map update races with it", async () => {
		const h = harness();
		h.query.mockImplementation(async () => { h.channels[0]!.events.onUpdate("map_layer"); throw new Error("SQL refused"); });
		try {
			await expect(h.ports.mapExport(target, credential("publisher"))).rejects.toBeInstanceOf(MapUnavailableError);
			expect(h.query).toHaveBeenCalledOnce();
			expect(h.project).not.toHaveBeenCalled();
		} finally { h.registry.close(); }
	});

	it("guards cached and pending results after expiry, disconnect and credential generation changes", async () => {
		vi.useFakeTimers();
		const h = harness();
		try {
			const auth = credential();
			const one = await h.ports.mapExport(target, auth);
			h.channels[0]!.events.onDisconnect(new Error("lost transport"));
			const next = await h.ports.mapExport(target, auth, { if_generation: one.generation, if_revision: one.revision });
			expect(next.generation).not.toBe(one.generation);
			expect(next.unchanged).toBe(false);
			await vi.advanceTimersByTimeAsync(60_000);
			await expect(h.ports.mapExport(target, auth)).rejects.toThrow();
			await expect(h.ports.mapExport(target, { token: "" })).rejects.toThrow();
		} finally { h.registry.close(); }
	});

	it("admits only normalized visible layer references, including unplaced layers; archives require publisher", async () => {
		const h = harness();
		const auth = credential();
		h.layers.push({ mapLayerId: "unplaced", placeGraphId: "missing", assetModule: "module", assetPath: "unplaced\\map.webp" },
			{ mapLayerId: "satellite", assetModule: "module", assetPath: "outdoor.pmtiles" },
			{ mapLayerId: "traversal", assetModule: "module", assetPath: "../private.webp" });
		try {
			expect(await h.ports.assetAdmission(target, auth, { module: "module", path: "maps//visible.webp" })).toMatchObject({ admitted: true, satellite_allowed: false });
			expect(await h.ports.assetAdmission(target, auth, { module: "module", path: "unplaced/map.webp" })).toMatchObject({ admitted: true });
			for (const path of ["hidden.webp", "../private.webp", "outdoor.pmtiles", "%2e%2e/private.webp", "/maps/visible.webp", "maps/./visible.webp", "C:\\private.webp"]) {
				expect(await h.ports.assetAdmission(target, auth, { module: "module", path })).toMatchObject({ admitted: false });
			}
		} finally { h.registry.close(); }
	});

	it("keeps exact credentials isolated even for the same authenticated identity", async () => {
		const h = harness();
		try {
			const one = await h.ports.mapExport(target, credential("alice-seat-one"));
			h.nodes[0]!.displayName = "Narrowed view";
			const two = await h.ports.mapExport(target, credential("alice-seat-two"));
			expect(one.authenticated_identity).toBe(two.authenticated_identity);
			expect(two.generation).not.toBe(one.generation);
			expect(JSON.stringify(one)).not.toContain("Narrowed view");
			expect(JSON.stringify(two)).toContain("Narrowed view");
		} finally { h.registry.close(); }
	});

	it("bounds builds process-wide while leaving the mutation lane available", async () => {
		const gate = deferred<void>();
		const h = harness(async (rows, stamp) => { await gate.promise; return exportWorld(rows, stamp); });
		try {
			const first = h.ports.mapExport(target, credential());
			const second = h.ports.mapExport(target, credential("bob"));
			await vi.waitFor(() => expect(h.project).toHaveBeenCalledTimes(2));
			await expect(h.ports.mapExport(target, credential("third"))).rejects.toBeInstanceOf(MapBusyError);
			const lease = await h.registry.acquire(target, credential("writer"));
			try { expect(await lease.mutate(async () => "claimed")).toBe("claimed"); } finally { lease.release(); }
			gate.resolve();
			await Promise.all([first, second]);
		} finally { gate.resolve(); h.registry.close(); }
	});

	it("rejects pending projection after close and never publishes late work", async () => {
		const gate = deferred<void>();
		const h = harness(async (rows, stamp) => { await gate.promise; return exportWorld(rows, stamp); });
		const pending = h.ports.mapExport(target, credential());
		const rejected = expect(pending).rejects.toThrow();
		await vi.waitFor(() => expect(h.project).toHaveBeenCalledOnce());
		h.registry.close();
		await rejected;
		gate.resolve();
		await vi.waitFor(() => expect(h.project.mock.results[0]!.value).resolves.toBeDefined());
	});

	it("projects publisher private metadata, niche definitions and ADT environment state without a binding-row codec", async () => {
		const h = harness();
		h.sqlRows.raw_place_node!.push({ node_id: "second", place_graph_id: "secret", pos_present: true, pos_x: 1, pos_y: 1 });
		h.sqlRows.raw_place_edge = [{ edge_id: 18_446_744_073_709_551_600n, edge_key: "door", from_node_id: "hidden", to_node_id: "second" }];
		h.sqlRows.raw_metadata_attachment = [{ key: "poi", target_kind: "place_node", target_ref: "hidden", namespace: "maps.poi", payload_json: '{"icon":"temple"}' }];
		h.sqlRows.raw_spatial_niche_attachment = [{ place_node_id: "hidden", niche_id: "custom" }];
		h.sqlRows.niche_definition = [{ niche_id: "custom", display_name: "Acid" }];
		h.sqlRows.raw_spatial_environment_state = [{ state_row_id: 1n, bundle_id: "one", target_kind: "place_edge", place_edge_id: 18_446_744_073_709_551_600n, state_id: "door.open", updated_tick: 10n, value: { tag: "Bool", value: false } }];
		try {
			const result = await h.ports.mapExport(target, credential("publisher"));
			if (result.unchanged) throw new Error("Expected full export");
			expect(result.doc.nodes.find((node) => node.tags.name === "Hidden place")?.tags)
				.toMatchObject({ "spellkave:poi_icon": "temple", "spellkave:hazard": "acid" });
			expect(result.doc.ways.some((way) => way.tags["spellkave:locked"] === "yes")).toBe(true);
			expect(JSON.stringify(h.project.mock.calls[0]![0])).toContain("18446744073709551600");
		} finally { h.registry.close(); }
	});

	it("rejects expired SQL results without making them available to another generation", async () => {
		vi.useFakeTimers();
		const h = harness();
		const gate = deferred<Record<string, unknown>[]>();
		h.query.mockImplementation(() => gate.promise);
		try {
			const pending = h.ports.mapExport(target, credential("publisher"));
			const rejected = expect(pending).rejects.toThrow();
			await vi.waitFor(() => expect(h.query).toHaveBeenCalledTimes(3));
			await vi.advanceTimersByTimeAsync(60_000);
			await rejected;
			gate.resolve([]);
			await Promise.all(h.query.mock.results.map((result) => result.value));
			await vi.advanceTimersByTimeAsync(0);
			expect(h.project).not.toHaveBeenCalled();
		} finally { gate.resolve([]); h.registry.close(); }
	});

	it("keeps SQL capacity pinned until all in-flight statements settle after a refusal", async () => {
		const gate = deferred<Record<string, unknown>[]>();
		const work = deferred<void>();
		const h = harness(async (rows, stamp) => { await work.promise; return exportWorld(rows, stamp); });
		h.query.mockRejectedValueOnce(new Error("refused")).mockImplementation(() => gate.promise);
		const failed = h.ports.mapExport(target, credential("publisher"));
		const rejection = expect(failed).rejects.toBeInstanceOf(MapUnavailableError);
		const ordinary = h.ports.mapExport(target, credential());
		try {
			await vi.waitFor(() => expect(h.query).toHaveBeenCalledTimes(3));
			await vi.waitFor(() => expect(h.project).toHaveBeenCalledOnce());
			await expect(h.ports.mapExport(target, credential("third"))).rejects.toBeInstanceOf(MapBusyError);
			gate.resolve([]); work.resolve();
			await rejection; await ordinary;
		} finally { gate.resolve([]); work.resolve(); h.registry.close(); }
	});

	it("caps queued readers and row/payload sizes without dispatching tools behind map work", async () => {
		const gate = deferred<void>();
		const h = harness(async (rows, stamp) => { await gate.promise; return exportWorld(rows, stamp); });
		const auth = credential();
		const jobs = Array.from({ length: 33 }, () => h.ports.mapExport(target, auth));
		const all = Promise.allSettled(jobs);
		try {
			await vi.waitFor(() => expect(h.project).toHaveBeenCalledOnce());
			// Wait for the actual overload reply, independent of concurrent-open completion order.
			const busy = await Promise.any(jobs.map((job) => job.then(
				() => Promise.reject(new Error("Unexpected completion before gate")), (error) => error,
			)));
			expect(busy).toBeInstanceOf(MapBusyError);
			gate.resolve();
			const replies = await all;
			expect(replies.filter((reply) => reply.status === "fulfilled")).toHaveLength(32);
			expect(replies.find((reply) => reply.status === "rejected")).toMatchObject({ reason: { code: "map_busy" } });
			h.nodes.push(...Array.from({ length: 25_001 }, () => ({ nodeId: "too-many" })));
			h.channels[0]!.events.onUpdate("place_node");
			await expect(h.ports.mapExport(target, auth)).rejects.toBeInstanceOf(MapUnavailableError);
			h.nodes.splice(1);
			h.nodes[0]!.description = "x".repeat(8 * 1024 * 1024);
			h.channels[0]!.events.onUpdate("place_node");
			await expect(h.ports.mapExport(target, auth)).rejects.toBeInstanceOf(MapUnavailableError);
			expect(h.project).toHaveBeenCalledOnce();
		} finally { gate.resolve(); h.registry.close(); }
	});

	it("does not pin cached exports against registry idle eviction and fails closed if unconfigured", async () => {
		vi.useFakeTimers();
		const h = harness();
		const auth = { token: "alice", leaseExpiresAt: Date.now() + 10 * 60_000 };
		const disabled = createWorldBindingRegistry({ open: (world, deps) => openWorldBinding(world, { ...deps, connectFn: h.connectFn }) });
		try {
			await h.ports.mapExport(target, auth);
			await vi.advanceTimersByTimeAsync(5 * 60_000);
			expect(h.channels[0]!.disconnect).toHaveBeenCalledOnce();
			await expect(createActorlessMapPorts(disabled).mapExport(target, auth)).rejects.toBeInstanceOf(MapUnavailableError);
		} finally { h.registry.close(); disabled.close(); }
	});

	it("projects JSON-safe IDs in a real Node worker and handles pre-cancelled work", async () => {
		const h = harness(projectMapInWorker);
		try {
			const result = await h.ports.mapExport(target, credential());
			expect(JSON.stringify(result)).toContain("Visible place");
			expect(result.unchanged ? [] : result.doc.nodes.map((node) => typeof node.id)).toEqual(["string"]);
			const abort = new AbortController(); abort.abort();
			await expect(projectMapInWorker({}, { tick: 0, timestamp: "2026-01-01T00:00:00Z" }, abort.signal)).rejects.toThrow("cancelled");
		} finally { h.registry.close(); }
	});
});
