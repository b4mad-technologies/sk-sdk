import type { SpellkaveSession } from "@spellkave/world-client";
import { createInstanceProjector, readPublisherSnapshot } from "@spellkave/world-manifest";
import { explore } from "@spellkave/author-tools";
import { describe, expect, it, vi } from "vitest";
import { createLiveExplorationPort, explorationCoverageFromScoped, keepVisiblePlaceLinks } from "../live-exploration-port";

const scoped = vi.hoisted(() => ({ read: vi.fn(), close: vi.fn() }));
vi.mock("../live-scoped-instance-port", () => ({ createLiveScopedSnapshotPort: () => scoped }));
vi.mock("@spellkave/world-manifest", async (original) => ({
	...(await original<typeof import("@spellkave/world-manifest")>()),
	createInstanceProjector: vi.fn(),
}));

describe("WE-06 scoped reader coverage codes leak nothing about inaccessible rows", () => {
	it.each([
		"complete",
		"masked",
		"outside_read_scope",
	])("retains the same fixed authored projection limit for '%s', without forwarding the code", (status) => {
		expect(explorationCoverageFromScoped("entities", status, true)).toEqual({
			family: "entities",
			state: "incomplete",
			reason: "authored_entities_only",
		});
	});
	it("keeps the examined-row bound and unknown codes incomplete with fixed reasons", () => {
		expect(explorationCoverageFromScoped("entities", "incomplete", true)).toEqual({
			family: "entities",
			state: "incomplete",
			reason: "examined_row_bound",
		});
		for (const status of [undefined, "reader_unavailable", "something_new"])
			expect(explorationCoverageFromScoped("entities", status, true)).toEqual({
				family: "entities",
				state: "incomplete",
				reason: "reader_unavailable",
			});
	});
	it("WE-07 never reads a caller without any scope as complete, whatever code the server sends", () => {
		for (const status of ["complete", "masked", "outside_read_scope", "incomplete"])
			expect(explorationCoverageFromScoped("entities", status, false)).toEqual({
				family: "entities",
				state: "incomplete",
				reason: "reader_unavailable",
			});
	});
});

describe("WE-06 public place links never name a hidden graph or edge", () => {
	it("keeps bundle-wide defaults and rows on visible places, drops the rest", () => {
		const manifest: Record<string, unknown> = {
			place_graphs: [{ place_graph_id: "b/forest" }],
			place_edges: [{ edge_key: "b/forest/root->b/forest/clearing" }],
			movement_defaults: [
				{ place_graph_id: "", affordance_template_id: "b/step" },
				{ place_graph_id: "b/forest", affordance_template_id: "b/step" },
				{ place_graph_id: "b/village", affordance_template_id: "b/step" },
				{ affordance_template_id: "b/step" },
			],
			place_edge_affordance: [
				{ edge_key: "b/forest/root->b/forest/clearing", affordance_template_id: "b/step" },
				{ edge_key: "b/village/root->b/village/crypt", affordance_template_id: "b/step" },
			],
		};
		keepVisiblePlaceLinks(manifest);
		expect(manifest.movement_defaults).toEqual([
			{ place_graph_id: "", affordance_template_id: "b/step" },
			{ place_graph_id: "b/forest", affordance_template_id: "b/step" },
		]);
		expect(manifest.place_edge_affordance).toEqual([
			{ edge_key: "b/forest/root->b/forest/clearing", affordance_template_id: "b/step" },
		]);
		expect(JSON.stringify(manifest)).not.toContain("village/root->");
	});
});

describe("publisher exploration admission", () => {
	const world = { url: "http://node.test", db: "empty-world" };
	const session = { readsAsPublisher: true, currentWorldTick: () => 1n,
		authenticatedIdentity: { toHexString: () => "publisher" } } as unknown as SpellkaveSession;

	it("reads publisher instances without any graph, and keeps authored projection coverage", async () => {
		const query = vi.fn(async (sql: string): Promise<Record<string, unknown>[]> => {
			if (sql === "SELECT * FROM config") return [{ world_instance_id: "fresh" }];
			if (sql === "SELECT * FROM raw_manifest_authored_entity") return [{ entity_id: 1n, manifest_key: "demo:hero", bundle_id: "demo" }];
			if (sql === "SELECT * FROM entity") return [{ entity_id: 1n, name: "Hero", kind: "player" }];
			return [];
		});
		const snapshot = await readPublisherSnapshot(query);
		const port = createLiveExplorationPort({ session, world, publisher: { snapshot: () => snapshot, query } });
		const answer = await explore(port, { operation: "search", source: "live", collection: "instances", kind: "entities" });
		expect(answer.ok).toBe(true);
		expect(answer.items.map((row) => row.ref.id)).toEqual(["hero"]);
		expect(answer.source.coverage).toEqual(expect.arrayContaining([expect.objectContaining({ reason: "authored_entities_only" })]));
		expect(scoped.read).not.toHaveBeenCalled();
		port.close();
		await expect(port.snapshot("live")).rejects.toThrow("exploration reader is closed");
	});

	it("refuses missing publisher inspection rather than using scoped data", async () => {
		const port = createLiveExplorationPort({ session, world });
		await expect(port.snapshot("live")).rejects.toThrow("publisher inspection unavailable");
	});

	it("retains missing config and SQL causes", async () => {
		const empty = await readPublisherSnapshot(async () => []);
		const query = vi.fn(async (): Promise<Record<string, unknown>[]> => []);
		const port = createLiveExplorationPort({ session, world, publisher: { snapshot: () => empty, query } });
		await expect(port.snapshot("live")).rejects.toThrow("world_instance_id missing");
		query.mockRejectedValue(new Error("publisher SQL refused: HTTP 403"));
		const answer = await explore(port, { operation: "summary", source: "live" });
		expect(answer.cause).toBe("reader_unavailable: exploration table config: publisher SQL refused: HTTP 403");
	});

	it("keeps failed kinds and unknown scoped coverage incomplete while other families answer", async () => {
		scoped.read.mockResolvedValue({ snapshot: {
			config: { iter: () => [{ world_instance_id: "scoped-world" }] },
			explore_capability_definitions: { iter: () => [{ capabilityId: "demo/look", bundleId: "demo", displayName: "Look" }] },
		}, source: { authorized_scopes: ["binding"], identity: "caller", tick: "1", connection_epoch: 1,
			coverage: { actors: "unknown_future_code", entities: "complete" } } });
		vi.mocked(createInstanceProjector).mockReturnValue({
			get: ({ kind }: { kind: string }) => kind === "entities"
				? { ok: false, code: "usage", message: "secret row failure" }
				: { ok: true, kind, rows: [], tick: "1", labels: [] },
		} as ReturnType<typeof createInstanceProjector>);
		const port = createLiveExplorationPort({ session: { ...session, readsAsPublisher: false } as SpellkaveSession, world });
		const answer = await explore(port, { operation: "search", source: "live", collection: "definitions", kind: "capability_definitions" });
		expect(answer.ok).toBe(true);
		expect(answer.items.map((row) => row.ref.id)).toEqual(["demo/look"]);
		const snapshot = await port.snapshot("live");
		expect(snapshot.source.coverage).toEqual(expect.arrayContaining([
			{ family: "entities", state: "incomplete", reason: "reader_unavailable" },
			{ family: "actors", state: "incomplete", reason: "reader_unavailable" },
		]));
		expect(JSON.stringify(answer)).not.toContain("secret");
	});

	it("keeps an assigned owner's exploration scoped and refuses absent read coverage", async () => {
		scoped.read.mockResolvedValueOnce({ snapshot: {}, source: { authorized_scopes: [], identity: "owner" } });
		const port = createLiveExplorationPort({ session: { ...session, readsAsPublisher: false, readsAsWorldAdmin: true } as SpellkaveSession, world });
		expect(port.readsAsPublisher).toBe(false);
		await expect(port.snapshot("live")).rejects.toThrow("no authorized scope");
		expect(scoped.read).toHaveBeenCalled();
	});

	it("reads a publisher session through the scoped views when callerScoped", async () => {
		scoped.read.mockResolvedValueOnce({ snapshot: {}, source: { authorized_scopes: [], identity: "caller" } });
		const port = createLiveExplorationPort({ session, world, callerScoped: true });
		expect(port.readsAsPublisher).toBe(false);
		await expect(port.snapshot("live")).rejects.toThrow("no authorized scope");
		expect(scoped.read).toHaveBeenCalled();
		expect(() => createLiveExplorationPort({ session, world, callerScoped: true,
			publisher: { snapshot: vi.fn(), query: vi.fn() } })).toThrow("callerScoped excludes publisher inspection");
	});

	it("never invokes publisher inspection for an ordinary caller without scopes", async () => {
		scoped.read.mockResolvedValueOnce({ snapshot: {}, source: { authorized_scopes: [], identity: "caller" } });
		const query = vi.fn();
		const port = createLiveExplorationPort({ session: { ...session, readsAsPublisher: false } as SpellkaveSession, world,
			publisher: { snapshot: vi.fn(), query } });
		await expect(port.snapshot("live")).rejects.toThrow("no authorized scope");
		expect(query).not.toHaveBeenCalled();
	});
});
