// Contract-authored view/SQL fixtures; no server or recordings.
// keep-file(K2): identity/lease and filesystem interleavings require injected SDK and file ports.
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync, unlinkSync } from "node:fs";
import * as fs from "node:fs/promises";
import * as fsSync from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { connect, SpellkaveSession } from "@spellkave/world-client";
import { snapshotDbFromRows, type FixtureRow } from "@spellkave/world-client/testing";
import { createWorldBindingRegistry, createActorlessMapPorts, openWorldBinding } from "@spellkave/session";
import { exportWorld } from "@spellkave/world-map";
import { VectorTile } from "@mapbox/vector-tile";
import Pbf from "pbf";
import { afterEach, expect, it, vi } from "vitest";
import { createGatewayMapSource } from "../map-source";
vi.mock("node:fs/promises", async (original) => ({ ...await original<typeof import("node:fs/promises")>(), readFile: vi.fn((await original<typeof import("node:fs/promises")>()).readFile), stat: vi.fn((await original<typeof import("node:fs/promises")>()).stat), realpath: vi.fn((await original<typeof import("node:fs/promises")>()).realpath) }));
vi.mock("node:fs", async (original) => ({ ...await original<typeof import("node:fs")>(), existsSync: vi.fn((await original<typeof import("node:fs")>()).existsSync) }));
const target = { url: "http://fixture.invalid", db: "world" }, origin = "https://maps.example.test";
const h3 = 622215095455449087n;
function harness() {
	const root = mkdtempSync(join(tmpdir(), "map-admission-"));
	mkdirSync(join(root, "demo", "module"), { recursive: true });
	writeFileSync(join(root, "demo", "module", "visible.webp"), "0123456789");
	writeFileSync(join(root, "demo", "module", "hidden.webp"), "HIDDEN ART");
	mkdirSync(join(root, "demo", "satellite"));
	writeFileSync(join(root, "demo", "satellite", "outdoor.pmtiles"), "PRIVATE ARCHIVE");
	symlinkSync(join(root, "demo", "satellite", "outdoor.pmtiles"), join(root, "demo", "module", "alias.webp"));
	mkdirSync(join(root, "outside")); writeFileSync(join(root, "outside", "secret.webp"), "OTHER WORLD ART");
	symlinkSync(join(root, "outside"), join(root, "demo", "escaped"));
	const nodes: FixtureRow<"place_node">[] = [{ nodeId: "visible", displayName: "Alice place", placeGraphId: "g", substrateId: "outdoor", posPresent: true, posX: 0, posY: 0 }];
	const layers: FixtureRow<"map_layer">[] = [{ mapLayerId: "image", assetModule: "module", assetPath: "visible.webp", placeGraphId: "g", imageWidthPx: 256, imageHeightPx: 256, gridSizePx: 64, gridDistanceM: 1, localWidthCells: 4, localHeightCells: 4 },
		{ mapLayerId: "alias", assetModule: "module", assetPath: "alias.webp" },
		{ mapLayerId: "escaped", assetModule: "escaped", assetPath: "secret.webp" }];
	const events = new Map<string, Parameters<typeof connect>[1]>();
	const connectFn: typeof connect = async (args, callbacks) => {
		events.set(args.token!, callbacks);
		const db = snapshotDbFromRows({ place_node: args.token === "bob" ? [] : nodes, map_layer: args.token === "bob" ? [] : layers,
			place_graph_definition: [{ placeGraphId: "g", originCellRes10: h3, substrateId: "outdoor", metresPerUnit: 1 }], world_time: [{ tick: 7n }] });
		return { ready: Promise.resolve(), authenticatedIdentity: { toHexString: () => (args.token === "publisher" ? "f" : args.token === "bob" ? "b" : "a").repeat(64) }, readsAsPublisher: args.token === "publisher",
			authenticatedToken: args.token, conn: { db }, disconnect() {}, replaceReaderManifests: async () => {} } as unknown as SpellkaveSession;
	};
	const query = vi.fn(async (sql: string) => {
		if (sql === "SELECT * FROM raw_place_node") return [{ node_id: "secret", display_name: "PUBLISHER SECRET", place_graph_id: "g", substrate_id: "outdoor", pos_present: true, pos_x: 0, pos_y: 0 }];
		if (sql === "SELECT * FROM raw_place_graph_definition") return [{ place_graph_id: "g", origin_cell_res10: h3, substrate_id: "outdoor", metres_per_unit: 1 }];
		return [];
	});
	const registry = createWorldBindingRegistry({ open: (world, deps) => openWorldBinding(world, { ...deps, connectFn }),
		map: { project: async (rows, stamp) => exportWorld(rows, stamp), publisherSql: () => query } });
	const ports = createActorlessMapPorts(registry);
	const admit = vi.spyOn(ports, "assetAdmission");
	const fetch = createGatewayMapSource({ ports, worldUrl: target.url, worlds: [{ slug: "demo", db: target.db }], worldAssetsRoot: root }, origin);
	const credentials = new Map(["alice", "bob", "publisher"].map((token) => [token, { token, leaseExpiresAt: Date.now() + 60_000 }]));
	const request = (path: string, token = "alice", init?: RequestInit) => fetch(new Request(`${origin}/w/demo/${path}`, init), credentials.get(token)!);
	return { request, root, events, nodes, layers, query, admit, close() { registry.close(); rmSync(root, { recursive: true, force: true }); } };
}
afterEach(() => { vi.clearAllMocks(); vi.useRealTimers(); });

it("isolates OSM, Overpass and derived tile indexes by actual authenticated identity/scope/generation", async () => {
	const h = harness();
	try {
		const full = await h.request("tiles.json", "publisher");
		expect(full.headers.get("X-Spellkave-Map-Scope")).toBe("publisher-full");
		const publisherTag = full.headers.get("etag")!;
		const ordinary = await h.request("tiles.json", "alice", { headers: { "if-none-match": publisherTag } });
		expect(ordinary.status).toBe(200);
		expect(ordinary.headers.get("etag")).not.toBe(publisherTag);
		expect(ordinary.headers.get("X-Spellkave-Map-Scope")).toBe("caller-scoped");
		expect(ordinary.headers.get("cache-control")).toBe("private, no-store");
		expect(ordinary.headers.get("vary")).toBe("Authorization, Origin");
		for (const token of ["publisher", "alice", "bob"]) {
			const osm = await h.request(`api/0.6/nodes.json?nodes=missing`, token);
			expect(osm.headers.get("X-Spellkave-Map-Scope")).toBe(token === "publisher" ? "publisher-full" : "caller-scoped");
			const overpass = await h.request(`api/interpreter?data=${encodeURIComponent("[out:json];node;out;")}`, token);
			const text = await overpass.text();
			expect(text.includes("PUBLISHER SECRET")).toBe(token === "publisher");
			expect(text.includes("Alice place")).toBe(token === "alice");
			const metadata = await (await h.request("tiles.json", token)).json() as { bounds: number[] };
			const [west, south, east, north] = metadata.bounds as [number, number, number, number];
			if (token !== "bob") {
				const bbox = [west - 0.0001, south - 0.0001, east + 0.0001, north + 0.0001].join(",");
				const map = await h.request(`api/0.6/map.json?bbox=${bbox}`, token);
				expect(map.status).toBe(200);
				const body = await map.text();
				expect(body.includes("PUBLISHER SECRET")).toBe(token === "publisher");
				expect(body.includes("Alice place")).toBe(token === "alice");
			}
			const z = 12, n = 2 ** z, lat = (south + north) / 2 * Math.PI / 180;
			const x = Math.floor(((west + east) / 2 + 180) / 360 * n);
			const y = Math.floor((1 - Math.log(Math.tan(lat) + 1 / Math.cos(lat)) / Math.PI) / 2 * n);
			const tile = await h.request(`tiles/${z}/${x}/${y}.pbf`, token);
			const names: unknown[] = [];
			if (tile.status === 200) {
				for (const layer of Object.values(new VectorTile(new Pbf(new Uint8Array(await tile.arrayBuffer()))).layers))
					for (let index = 0; index < layer.length; index++) names.push(layer.feature(index).properties);
			} else expect(tile.status).toBe(204);
			expect(JSON.stringify(names).includes("PUBLISHER SECRET")).toBe(token === "publisher");
			expect(JSON.stringify(names).includes("Alice place")).toBe(token === "alice");
		}
		const before = await h.request("tiles.json");
		const tag = before.headers.get("etag")!;
		h.nodes.splice(0); h.layers.splice(0); h.events.get("alice")!.onUpdate("place_node");
		const after = await h.request("tiles.json", "alice", { headers: { "if-none-match": tag } });
		expect(after.status).toBe(200); expect(after.headers.get("etag")).not.toBe(tag);
	} finally { h.close(); }
});

it("checks admission before filesystem reads for ordinary, HEAD, range and conditional assets", async () => {
	const h = harness();
	try {
		for (const init of [{}, { method: "HEAD" }, { headers: { range: "bytes=0-2" } }, { headers: { "if-none-match": '"guessed"' } }]) {
			vi.mocked(fs.readFile).mockClear(); vi.mocked(fs.stat).mockClear(); vi.mocked(fs.realpath).mockClear(); vi.mocked(fsSync.existsSync).mockClear(); h.admit.mockClear();
			const denied = await h.request("assets/module/hidden.webp", "alice", init);
			expect(denied.status).toBe(404);
			expect(h.admit).toHaveBeenCalledOnce(); expect(fs.readFile).not.toHaveBeenCalled();
			expect(fs.stat).not.toHaveBeenCalled(); expect(fs.realpath).not.toHaveBeenCalled(); expect(fsSync.existsSync).not.toHaveBeenCalled();
			expect(await denied.text()).not.toContain("HIDDEN ART");
		}
		const allowed = await h.request("assets/module/visible.webp");
		expect(await allowed.text()).toBe("0123456789");
		const tag = allowed.headers.get("etag")!;
		expect((await h.request("assets/module/visible.webp", "alice", { headers: { "if-none-match": tag } })).status).toBe(304);
		const range = await h.request("assets/module/visible.webp", "alice", { headers: { range: "bytes=2-5" } });
		expect(range.status).toBe(206); expect(await range.text()).toBe("2345");
		const head = await h.request("assets/module/visible.webp", "alice", { method: "HEAD" });
		expect(head.status).toBe(200); expect(await head.text()).toBe("");
		expect((await h.request("assets/module/alias.webp")).status).toBe(404);
		expect((await h.request("assets/escaped/secret.webp")).status).toBe(404);
		h.layers.splice(0); h.events.get("alice")!.onUpdate("map_layer");
		for (const init of [{}, { method: "HEAD" }, { headers: { range: "bytes=0-2", "if-none-match": tag } }])
			expect((await h.request("assets/module/visible.webp", "alice", init)).status).toBe(404);
	} finally { h.close(); }
});

it("hides satellite reads, root advertisement and style from non-publishers for every method/condition", async () => {
	const h = harness();
	try {
		for (const init of [{}, { method: "HEAD" }, { headers: { range: "bytes=0-2", "if-none-match": '"old"' } }])
			expect((await h.request("satellite.pmtiles", "alice", init)).status).toBe(404);
		for (const path of ["", "style.json"]) expect(await (await h.request(path)).text()).not.toContain("satellite");
		expect((await h.request("satellite.pmtiles", "publisher", { headers: { range: "bytes=0-2" } })).status).toBe(206);
		expect(await (await h.request("style.json", "publisher")).text()).toContain("satellite.pmtiles");
		const archive = join(h.root, "demo", "satellite", "outdoor.pmtiles");
		unlinkSync(archive); symlinkSync(join(h.root, "outside", "secret.webp"), archive);
		expect((await h.request("satellite.pmtiles", "publisher")).status).toBe(404);
		expect(await (await h.request("style.json", "publisher")).text()).not.toContain("satellite.pmtiles");
	} finally { h.close(); }
});

it("discards file bytes when map admission retracts while the read is in flight", async () => {
	const h = harness();
	const original = vi.mocked(fs.readFile).getMockImplementation()!;
	let release!: () => void;
	const gate = new Promise<void>((done) => { release = done; });
	vi.mocked(fs.readFile).mockImplementationOnce(async (...args) => { await gate; return original(...args); });
	try {
		const pending = h.request("assets/module/visible.webp");
		await vi.waitFor(() => expect(h.admit).toHaveBeenCalledOnce());
		h.layers.splice(0); h.events.get("alice")!.onUpdate("map_layer"); release();
		const response = await pending;
		expect(response.status).toBe(503); expect(response.headers.get("retry-after")).toBe("1");
		expect(await response.text()).not.toContain("0123456789");
	} finally { release(); h.close(); }
});

// keep(K2): SQL refusal after TTL must not turn a full export into a stale 304.
it("returns unavailable with Retry-After instead of a stale publisher response on SQL refusal", async () => {
	vi.useFakeTimers();
	const h = harness();
	try {
		const previous = await h.request("tiles.json", "publisher");
		await vi.advanceTimersByTimeAsync(30_000);
		h.query.mockRejectedValue(new Error("private SQL diagnostic"));
		const failed = await h.request("tiles.json", "publisher", { headers: { "if-none-match": previous.headers.get("etag")! } });
		expect(failed.status).toBe(503); expect(failed.headers.get("retry-after")).toBe("1");
		expect(failed.headers.get("X-Spellkave-Map-Scope")).toBe("publisher-full");
		const text = await failed.text();
		expect(text).not.toContain("PUBLISHER SECRET"); expect(text).not.toContain("private SQL diagnostic");
	} finally { h.close(); }
});
