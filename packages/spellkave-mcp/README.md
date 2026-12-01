# @spellkave/player-mcp

For SDK integrators on the Spellkave team and in sibling repositories. This
workspace app exposes player tools over Model Context Protocol (MCP). Import
the gateway from `@spellkave/player-mcp`, or import identity and seat helpers
from `@spellkave/player-mcp/identity`.

For example, order candidate seats by their decimal actor IDs.

```ts
import { compareActorIds } from "@spellkave/player-mcp/identity";

const actorIds = ["100", "9", "42"];
console.log(actorIds.sort(compareActorIds));
```

[Generated package map](../../docs/reference/packages.md#workspace-packages) · [Gateway guide](docs/guide.md)
