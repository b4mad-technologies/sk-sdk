# @spellkave/world-events

Shared event types and text rendering for changes an actor observes in a world,
plus pure place-frame geometry and effective spatial environment-state resolution.
This package has no runtime dependencies.

```ts
import { renderWorldEventLine, type WorldEvent } from "@spellkave/world-events";

export function showEvent(event: WorldEvent) {
  console.log(renderWorldEventLine(event));
}
```

[Generated reference](https://github.com/b4mad-technologies/sk-sdk/blob/main/docs/reference/world-events.md) · [SDK guide](https://github.com/b4mad-technologies/sk-sdk/blob/main/docs/sdk/typescript-sdk.md)
