# @spellkave/world-events

For SDK integrators on the Spellkave team and in sibling repositories. Use the shared event types to present changes an actor observes in the world.

```sh
npm install @spellkave/world-events
```

```ts
import { renderWorldEventLine, type WorldEvent } from "@spellkave/world-events";

export function showEvent(event: WorldEvent) {
  console.log(renderWorldEventLine(event));
}
```

[Generated reference](../../docs/reference/world-events.md) · [Guide](../../docs/guides/player-and-npc/typescript-sdk.md)
