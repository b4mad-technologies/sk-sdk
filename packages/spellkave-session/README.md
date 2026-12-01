# Spellkave session

## TypeScript NPC brains

A brain reads one player seat's observation and returns a decision. Import the
API from `@spellkave/session/brain`. The brain v2 schema is the contract the
Spellkave NPC host implements. This API covers NPC player seats.

```ts
import type { Brain } from "@spellkave/session/brain";

export const decide: Brain = (observation) => {
  const reaction = observation.reaction;
  if (reaction) return {
    kind: "react", pending_id: reaction.pending_id,
    response_intent: "decline", rule: "decline-reaction",
  };
  return observation.session.my_turn
    ? { kind: "end_turn", rule: "pass-turn" }
    : { kind: "idle", rule: "wait-for-turn" };
};
```

A brain that explores can return a movement decision using an exit from the
same observation.

```ts
export const explore: Brain = ({ scene, session }) => {
  const exit = scene.exits[0];
  return exit && !session.travelling
    ? { kind: "move", edge_id: exit.edge_id, rule: "follow-first-exit" }
    : { kind: "idle", rule: "wait-for-exit" };
};
```

Create a seat with `createBrainSeat(context, decide)` using your player tool
context. Supply a snapshot reader and an acting transport for the seat.
Call `await seat.step()` whenever the NPC should act. Each step reads the
current snapshot, validates the decision, and routes the action through the
player tool for that verb. Use the existing SDK connection lifecycle and its
default reader manifest to supply the seat's visible tables. The next step
includes the previous result, correlated by the decision's `rule`.
