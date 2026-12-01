# Bind player tools to a host

For SDK integrators on the Spellkave team and in sibling repositories. Use
this guide to expose gameplay tools from a host that already supplies a
player tool context. The context provides access to the actor's current
snapshot and, for action tools, a client that acts as that actor.

## PLAYER workflow

1. Build the tool map once for the acting context. Its observation cursors
   track what has already been delivered for that context.
2. Route a request to the bound tool. For a first read, call orientation with
   an empty argument object and a request ID.
3. For an interaction, let the caller read
   `spellkave_manipulation_context` before it submits
   `spellkave_manipulate`.
4. Build a fresh map when you switch to a different acting context.

```ts
import {
  createPlayerFacingToolMap, type SpellkaveToolContext,
} from "@spellkave/session/player";

export function bindPlayer(context: SpellkaveToolContext) {
  const tools = createPlayerFacingToolMap(context);
  return {
    orient: (requestId: string) => tools.orient.execute(requestId, {}),
  };
}
```

If your host delivers NPC replies through an event channel, configure event
delivery when you build the context. Bundled delivery waits for a reply in the
tool call and requires cache-update notifications. See the [player entry
point](../../reference/session/player.md) for context options and the
[player and DM tool reference](../../reference/player-tools.md) for arguments.
