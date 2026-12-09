# @spellkave/session

Hosts open worlds through this package with an explicit authenticated bearer.
A credential needs a future JWT `exp` or an explicit `leaseExpiresAt` deadline
in epoch milliseconds. When both are present, the earlier deadline applies.
The host resolves the credential; the world handshake authenticates it.

Use `openWorldBinding` for a single world binding, or
`createWorldBindingRegistry` to manage credential channels. Actorless seat
ports can inspect the caller's seats before choosing an actor:

```ts
import {
  createActorlessSeatPorts, createWorldBindingRegistry,
  type WorldCredential, type WorldTarget,
} from "@spellkave/session";

export async function inspectHeldSeats(target: WorldTarget, credential: WorldCredential) {
  const registry = createWorldBindingRegistry();
  try {
    return await createActorlessSeatPorts(registry).heldSeats(target, credential);
  } finally {
    registry.close();
  }
}
```

[Generated reference](https://github.com/b4mad-technologies/sk-sdk/blob/main/docs/reference/session.md) · [Player tools guide](https://github.com/b4mad-technologies/sk-sdk/blob/main/docs/sdk/bind-player-tools.md)
