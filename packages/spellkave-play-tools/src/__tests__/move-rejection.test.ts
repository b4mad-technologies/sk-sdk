import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import { snapshotDbFromRows } from "@spellkave/world-client/testing";
import { expect, it, vi } from "vitest";
import { slimMoveResultForPlayer } from "../resolution";
import { createPlayerFacingToolMap, type SpellkaveToolContext } from "../tools";

const missing = "edge_key=demo/hall->demo/yard;missing_traversal_affordance";
const message = "This exit has no traversal action available, so you cannot move through it.";

it.each([
	[missing, message],
	["affordance_template=demo/walk;mode=;predicate_source=canonical(template=demo/walk,root_node_id=4,nodes=4);span=unavailable;predicate_value=false",
		"You cannot move through this exit because the traversal requirement “demo/walk” is not satisfied."],
	["", "That cannot be done right now."],
	["unknown;predicate_value=false", "That cannot be done right now."],
	['{"reason":"predicate_rejected"}', "That cannot be done right now."],
])("renders only supported move causes: %s", (detail, expected) => {
	const result = slimMoveResultForPlayer({
		status: "rejected", reason: "r_move rejected by server", refusal_code: "MOVE-CODE",
		provenance: { failure_kind: "predicate_rejected", failure_detail: detail },
	});
	expect(result).toMatchObject({ player_message: expected, failure_kind: "predicate_rejected", refusal_code: "MOVE-CODE" });
	if (detail) expect(result.failure_detail).toBe(detail);
});

it("does not turn a diagnostic on an unconfirmed move into a refusal", () => {
	expect(slimMoveResultForPlayer({ status: "unobserved_timeout", provenance: {
		failure_kind: "predicate_rejected", failure_detail: missing,
	} })).not.toHaveProperty("player_message");
});

it.each([false, true])("keeps exit passability unknown with explicit gate = %s and renders both move modes", async (gated) => {
	const db = snapshotDbFromRows({
		entity_tag: [], entity_tag_coverage: [{ status: "complete", projectionVersion: 1 }],
		manifest_authored_entity: [], manifest_authored_entity_coverage: [{ status: "complete", projectionVersion: 1 }],
		world_time: [{ tick: 1n }],
		entity: [{ entityId: 1n, name: "Hero", kind: "actor", quantity: 1n }],
		actor_spatial_location: [{ entityId: 1n, placeNodeId: "hall" }],
		place_graph_definition: [{ placeGraphId: "house", description: "" }],
		place_node: ["hall", "yard"].map((nodeId) => ({ nodeId, placeGraphId: "house", description: "", posPresent: false })),
		place_edge: [{ edgeId: 1n, edgeKey: "hall-yard", fromNodeId: "hall", toNodeId: "yard" }],
		place_edge_affordance: gated ? [{ edgeKey: "hall-yard", affordanceTemplateId: "demo/walk", modeId: "" }] : [],
	});
	const move = vi.fn(async () => ({ status: "rejected", actor_id: "1", edge_id: "1",
		from_node_id: "hall", to_node_id: "yard", reason: "r_move rejected by server", observedAtTick: 1n,
		provenance: { id: "r_move:1:1", failure_kind: "predicate_rejected", failure_detail: missing },
	}));
	const client = { db, act: { actorId: "1", actorClient: { move } } } as unknown as SpellkaveToolContext;
	const tools = createPlayerFacingToolMap({ host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal,
		world: { kind: "session", connection: { url: "offline", db: "fixture", profile: undefined }, client } });
	const scene = await tools.scene.execute("scene", {});
	const exit = (scene.details as { items: { kind: string; handle: string; rev: string }[] }).items.find((item) => item.kind === "exit")!;
	expect(exit).toMatchObject({ passability: "unknown" });
	const orient = await tools.orient.execute("orient", {});
	expect(orient.details).toMatchObject({ view: { scene: { exits: [{ passability: "unknown", traversalGates: gated ? [{ template_id: "demo/walk", mode_id: "" }] : [] }] } } });
	const byHandle = await tools.move.execute("handle", { handle: exit.handle, rev: exit.rev });
	expect(byHandle.details).toMatchObject({ receipt: { outcome: "rejected", move: { player_message: message, failure_detail: missing, failure_kind: "predicate_rejected" } } });
	const byEdge = await tools.move.execute("edge", { edge_id: "1" });
	expect(byEdge.details).toMatchObject({ player_message: message, failure_detail: missing, failure_kind: "predicate_rejected" });
});
