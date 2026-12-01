# @spellkave/sdk

For TypeScript player and NPC client developers. Read a connected world's subscription cache and submit actions as the connected character.

```sh
npm install @spellkave/sdk
```

```ts
import { readWorldStatus, snapshotDb, type SpellkaveSession } from "@spellkave/sdk";

export function showStatus(session: SpellkaveSession) {
  console.log(readWorldStatus(snapshotDb(session)));
}
```

[Generated reference](../../docs/reference/sdk.md) · [Guide](../../docs/guides/player-and-npc/typescript-sdk.md)
