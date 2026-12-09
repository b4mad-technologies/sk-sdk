# @spellkave/world-model

Shared event types and text rendering for changes an actor observes in a world,
plus pure place-frame geometry and effective spatial environment-state resolution.
This package has no runtime dependencies.

```ts
import { renderWorldEventLine, type WorldEvent } from "@spellkave/world-model";

export function showEvent(event: WorldEvent) {
  console.log(renderWorldEventLine(event));
}
```

[Generated reference](https://github.com/b4mad-technologies/sk-sdk/blob/main/docs/reference/world-model.md) · [SDK guide](https://github.com/b4mad-technologies/sk-sdk/blob/main/docs/sdk/typescript-sdk.md)
