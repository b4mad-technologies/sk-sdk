# Read a world with the TypeScript SDK

For developers building a player or NPC (non-player character) client. Use
this guide to read world status from a live connection. Before you start, get
the world URL, database name, actor ID and access token from your world host.

1. Open a connection for the actor. Supply callbacks so your client can react
   to cache updates, errors and disconnects.
2. Read from the connection's snapshot, the SDK's view of the local
   subscription cache. Display a missing status as unknown.
3. For an interactive client, refresh the view on subsequent cache updates.
   Close the connection when the client is done.

```ts
import {
  connect, disconnectConnection, readWorldStatus, snapshotDb,
  type ConnectArgs,
} from "@spellkave/sdk";

export async function showWorldStatus(config: ConnectArgs) {
  const session = await connect(config, {
    onError: console.error,
    onDisconnect: console.error,
    onUpdate: () => {},
  });
  try {
    console.log(readWorldStatus(snapshotDb(session)) ?? "World status unknown");
  } finally {
    disconnectConnection(session.conn);
  }
}
```

## PLAYER projection flow

If your client uses gameplay tools for actor-scoped interactions, read
`spellkave_manipulation_context` before calling `spellkave_manipulate`.
Follow the [player loop](player-loop.md) to handle the result. The
[SDK reference](../../reference/sdk.md) covers connection options, readers and
the typed action API. The [contract reference](../../reference/contracts.md)
defines world events and action results.
