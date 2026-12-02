# Get started

This example connects a TypeScript client to a running Spellkave world.

There is no public world to sign up to yet. You need an invitation from
someone who runs a world, the world operator. Ask the operator for the
server URL, the database name, an access token, and the entity ID of a body
your identity controls. Use a body that is already in a place with an exit.

Install the SDK in your project.

```sh
npm install @spellkave/sdk
```

Connect and wait for the first snapshot. Read the scene from that body's
point of view. If the scene lists an exit, attempt to move through it once.

```ts
import { asEntityRef, connect, snapshotDb } from "@spellkave/sdk";
import { createActorClient } from "@spellkave/sdk/actor-control";
import { readCurrentScene } from "@spellkave/sdk/readers";

export async function tryOneMove(url: string, db: string, token: string, bodyId: string) {
  const body = asEntityRef(`entity:${bodyId}`);
  const session = await connect(
    { url, db, token, connectedActorId: body },
    { onError: console.error, onDisconnect: () => {}, onUpdate: () => {} },
  );

  try {
    await session.ready;
    const readScene = () => readCurrentScene(snapshotDb(session), body);
    const scene = readScene();
    console.log(scene);

    const exit = scene?.targets.find((target) => target.kind === "exit");
    if (!exit) return;

    const result = await createActorClient(session, body).move(exit.id);
    if (result.status === "rejected") {
      console.error(result.refusal_code ?? result.reason);
      console.log(readScene());
      return;
    }
    console.log(result);
  } finally {
    session.disconnect();
  }
}
```

The world can refuse a move even when the scene lists an exit. Read the
refusal and look at the current scene before choosing another action. A move
can also be in progress when the result arrives.

Next, read [Concepts](../concepts.md) or follow the
[player workflow](../guides/player-and-npc/player-loop.md).
