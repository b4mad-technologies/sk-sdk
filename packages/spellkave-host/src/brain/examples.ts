import type { Brain } from "./index.ts";

export const passTurn: Brain = (observation) => {
	const reaction = observation.reaction;
	if (reaction) return {
		kind: "react", pending_id: reaction.pending_id,
		response_intent: "decline", rule: "decline-reaction",
	};
	return observation.session.my_turn
		? { kind: "end_turn", rule: "pass-turn" }
		: { kind: "idle", rule: "wait-for-turn" };
};

export const followExit: Brain = (observation) => {
	const exit = observation.scene.exits[0];
	return exit && !observation.session.travelling
		? { kind: "move", edge_id: exit.edge_id, rule: "follow-first-exit" }
		: { kind: "idle", rule: "wait-for-exit" };
};
