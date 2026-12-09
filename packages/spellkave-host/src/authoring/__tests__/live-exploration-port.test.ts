import type { SpellkaveSession } from "@spellkave/world-client";
import { readPublisherSnapshot } from "@spellkave/world-manifest";
import { explore } from "@spellkave/author-tools";
import { describe, expect, it, vi } from "vitest";
import { createLiveExplorationPort, explorationCoverageFromScoped, keepVisiblePlaceLinks } from "../live-exploration-port";

const scoped = vi.hoisted(() => ({ read: vi.fn(), close: vi.fn() }));
vi.mock("../live-scoped-instance-port", () => ({ createLiveScopedSnapshotPort: () => scoped }));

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

	it("never invokes publisher inspection for an ordinary caller without scopes", async () => {
		scoped.read.mockResolvedValueOnce({ snapshot: {}, source: { authorized_scopes: [], identity: "caller" } });
		const query = vi.fn();
		const port = createLiveExplorationPort({ session: { ...session, readsAsPublisher: false } as SpellkaveSession, world,
			publisher: { snapshot: vi.fn(), query } });
		await expect(port.snapshot("live")).rejects.toThrow("no authorized scope");
		expect(query).not.toHaveBeenCalled();
	});
});
