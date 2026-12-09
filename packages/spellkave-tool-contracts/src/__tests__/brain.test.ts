import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { isDecision, isObservation, type Observation } from "../brain/index.ts";

it("keeps generated types aligned with the pinned schema", () => {
	execFileSync(process.execPath, [fileURLToPath(new URL("../../../../scripts/generate-brain-types.mjs", import.meta.url)), "--check"]);
});

const observation: Observation = {
	view: "turn", tick: 1, step: 0, reaction: null, traces: [],
	self: { actor_id: "9", entity_id: "1", target_ref: "entity:1", cell: null, place_node_id: null, place_graph_id: null, states: { count: 4, ready: true, text: "4" }, tags: [], conditions: [] },
	session: { in_session: false, my_turn: false, travelling: false },
	scene: { exits: [] }, palette: { ready: false, actions: [], targets: [], prompts: [] },
};

it("validates nullable arrays, optional last, scalar states and SDK local diagnostics", () => {
	expect(isObservation(observation)).toBe(true);
	expect(isObservation({ ...observation, last: { rule: "yield", outcome: "rejected", host_code: "no_active_session" } })).toBe(true);
	expect(isObservation({ ...observation, last: { rule: "yield", outcome: "rejected", host_code: "foreign-code" } })).toBe(false);
	expect(isObservation({ ...observation, last: { rule: "yield", outcome: "rejected", host_code: "unrecognized_host_code" } })).toBe(true);
	for (const value of [1.5, 9007199254740992, 1n, null, {}, []]) {
		expect(isObservation({ ...observation, self: { ...observation.self, states: { invalid: value } } })).toBe(false);
	}
});

it("requires rule names and canonical decimal IDs", () => {
	expect(isDecision({ kind: "idle", rule: "wait" })).toBe(true);
	expect(isDecision({ kind: "idle" })).toBe(false);
	for (const edge_id of ["00", "01", "-1", "1.0", "123456789012345678901"]) {
		expect(isDecision({ kind: "move", rule: "walk", edge_id })).toBe(false);
	}
	expect(isDecision({ kind: "move", rule: "walk", edge_id: "9007199254740993" })).toBe(true);
});

it("enforces nonempty dispatch text within the schema and UTF-8 byte limit", () => {
	const decision = { kind: "communicate", rule: "speak", action_id: "example/speak", target_ref: "entity:2" };
	for (const dispatch_text of ["", "a".repeat(1025), "é".repeat(513), "😀".repeat(257), "\ud800".repeat(342)]) expect(isDecision({ ...decision, dispatch_text })).toBe(false);
	for (const dispatch_text of ["a".repeat(1024), "é".repeat(512), "😀".repeat(256), "\ud800".repeat(341)]) expect(isDecision({ ...decision, dispatch_text })).toBe(true);
});
