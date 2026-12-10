# @spellkave/host

Hosts open worlds through this package with an explicit authenticated bearer.
A credential needs a future JWT `exp` or an explicit `leaseExpiresAt` deadline
in epoch milliseconds. When both are present, the earlier deadline applies.
The host resolves the credential; the world handshake authenticates it.

Use `openWorldBinding` for a single world binding, or
`createWorldBindingRegistry` to manage credential channels. Actorless seat
ports can inspect the caller's seats before choosing an actor:

```ts
import {
  createActorlessSeatPorts, createWorldBindingRegistry,
  type WorldCredential, type WorldTarget,
} from "@spellkave/host";

export async function inspectHeldSeats(target: WorldTarget, credential: WorldCredential) {
  const registry = createWorldBindingRegistry();
  try {
    return await createActorlessSeatPorts(registry).heldSeats(target, credential);
  } finally {
    registry.close();
  }
}
```

[Generated reference](https://github.com/b4mad-technologies/sk-sdk/blob/main/docs/reference/host.md) · [Player tools guide](https://github.com/b4mad-technologies/sk-sdk/blob/main/docs/sdk/bind-player-tools.md)

## Player brains

`@spellkave/host/brain` exports `createBrainSeat`, `Brain`, `BrainSeat`, and
`BrainStateRangeError` and `BrainStepError`. Types and validators live at
`@spellkave/tool-contracts/brain`: `Observation`, `Decision`, `Last`,
`isObservation`, and `isDecision`. The runtime is browser-safe and uses the
existing player execution registry; it does not depend on host lifecycle.
The caller supplies an explicit session invocation and schedules each step.
Concurrent steps on the same seat are refused.

```ts
import { createBrainSeat, type Brain } from "@spellkave/host/brain";
import type { OperationContext } from "@spellkave/tool-contracts/operation";
import type { SpellkaveToolContext } from "@spellkave/play-tools";

declare const invocation: OperationContext<"session", SpellkaveToolContext>;

const decide: Brain = (observation) => observation.reaction
  ? { kind: "react", pending_id: observation.reaction.pending_id,
      response_intent: "decline", rule: "example/decline" }
  : { kind: "idle", rule: "example/wait" };

// invocation.world.client is the caller's configured SpellkaveToolContext.
const seat = createBrainSeat(invocation, decide);
const { observation, decision, last } = await seat.step();
```

A step builds and validates a snapshot, calls the brain, validates the decision
and offered references, then executes through player tools. Copy exit `edge_id`,
reaction `pending_id`, target/action references and prompt `occurrence_id` from
the observation. The tools build prompt semantic context. Idle sends nothing;
its result is unobserved. Each stable author-chosen `rule` is echoed in the next
observation's `last`, whose outcome comes from `classifyActResult`.
The SDK's closed `HostCode` set applies to `last.host_code`, as documented by
the existing host_code exception in `scripts/contract-drift-exceptions.json`.

IDs are canonical decimal strings matching `DECIMAL_ID_PATTERN`; the pattern
alone does not enforce the u64 maximum. Missing coordinates and inactive
reactions are null; `last` starts null. `self.states` maps state IDs to boolean,
integer or text scalars read without display parsing. The pinned schema labels
integers int64 without explicit minimum/maximum bounds. At the JSON boundary,
bigint integers become exact JavaScript numbers. **Known limit:** any state
outside `[-9007199254740991, 9007199254740991]` rejects the entire step with
`BrainStateRangeError` (including `state_id` and the bigint `value`) before the
brain or dispatch runs. Nothing is rounded, omitted or converted to text.
Tick, step and trace timestamps must also be safe integers. Dispatch text is
limited to 1024 UTF-8 bytes. Trace `inscribed_by_ref` becomes `entity:<id>` for
canonical numeric inscribers and null for other inscribers.

SDK-owned policies in `src/brain/examples.ts` illustrate declining reactions,
yielding turns and following an offered exit. Player seats are the only brain
surface; connection handling and scheduling belong to the caller.

Seat and validation failures throw `BrainStepError`. Its closed `reason` is one
of invalid_observation, invalid_decision, unoffered_reference, step_in_flight
or seat_unavailable. An unoffered reference also sets `reference_name` (for
example, "exit" or "prompt response"). Integer state range failures use
`BrainStateRangeError` as described above. Errors thrown by the brain or the
dispatch itself are rethrown unchanged.

If the brain throws, returns an invalid decision or selects an unoffered
reference, nothing is dispatched: the step counter and `last` stay unchanged.
Once dispatch starts, the step advances exactly once. If its promise rejects,
`last` records that decision's rule with an unobserved outcome and null codes
before the original error is rethrown. The next observation therefore describes
the failed decision rather than an older result. The seat releases its in-flight
guard after either kind of failure, allowing the caller to retry.
