# @spellkave/session

For SDK integrators on the Spellkave team and in sibling repositories. Bind player tools to an acting context provided by your host.

```sh
npm install @spellkave/session
```

```ts
import { createPlayerFacingToolMap, type SpellkaveToolContext } from "@spellkave/session/player";

export function orientPlayer(context: SpellkaveToolContext, requestId: string) {
  const tools = createPlayerFacingToolMap(context);
  return tools.orient.execute(requestId, {});
}
```

[Generated reference](../../docs/reference/session.md) · [Guide](../../docs/guides/player-and-npc/README.md)
