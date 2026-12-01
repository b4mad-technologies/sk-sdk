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
