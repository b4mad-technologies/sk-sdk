# Observe, attempt and recover through offered gameplay tools

For developers building a player or NPC (non-player character) client. Use
this loop to choose an action from what your character can see. Start with a
connected actor (the character you control) and access to its gameplay tools.

1. Call `spellkave_orient` with an empty argument object. Read the current
   situation before choosing a target or action.
2. For an interaction, call `spellkave_manipulation_context`. Use a disclosed
   action and target with `spellkave_manipulate`. The world checks whether the
   action is allowed when you submit it.
3. Read the result and any world events before deciding again. If a target has
   gone stale, refresh the observation that supplied it. If the outcome is
   uncertain, observe before deciding whether to try again.

For example, send this first call through a connector that offers orientation.
The object holds a tool name and its arguments.

```ts
import { SPELLKAVE_ORIENT_TOOL } from "@spellkave/tool-contracts/schemas";

export const firstRead = { name: SPELLKAVE_ORIENT_TOOL, arguments: {} };
```

For movement that takes several world ticks, pass the arrival-wait option to
`spellkave_move`. If the journey is still in progress when the call returns,
use the same option with `spellkave_scene` to wait for an updated scene.

See the [player tool reference](../../reference/player-tools.md) for parameters
and the [shared terms](../../reference/terms.md) for contract vocabulary.

## Orient

The connected actor determines which facts the host can expose. When an
adapter offers `spellkave_docs`, you can open this workflow as
`player/workflows` before connecting.

## Choose an attempt

Use the manipulation context to distinguish a disclosed action from an
eligible attempt. Request named actions for more detail when you need it.
For sensing, use `spellkave_sense_context` and then `spellkave_sense`.
For speech, use `spellkave_communicate` with the authored action and the
target you observed. The [player tool reference](../../reference/player-tools.md)
gives the input shapes.

## Recover and observe

Keep opaque handles and cursors within the actor and world that returned
them. After a stale-handle refusal, refresh the source observation. If a
journey is still running, use the scene tool's arrival-wait option.

## DM and elevated-player limits

A role name describes a task. Actions require the capabilities the world
grants in that context. Use the [player and DM reference](../../reference/player-tools.md)
to check which tools the role can use.

## Proof boundary

Tool schemas describe the call surface. The world decides admission.
Response labels are tied to the visible prompt occurrence when there is
one. An action reused on a later prompt does not identify an earlier
response. For fields and presentation metadata, see the
[contract reference](../../reference/contracts.md).
