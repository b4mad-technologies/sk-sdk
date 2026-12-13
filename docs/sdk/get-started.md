---
title: "Open a world and attempt a move"
summary: "Open an authenticated world binding, attach an actor and attempt a move."
kind: guide
audience: [developer]
quality: unverified
tags: [sdk]
---

# Open a world and attempt a move

For hosts integrating TypeScript clients. Start with an operator-provided world
URL and database name, an explicit bearer credential, and a body that credential
may direct. A credential needs a future JWT `exp` or an explicit
`leaseExpiresAt` deadline in epoch milliseconds; the earlier bound applies when
both are supplied. Resolve the credential before calling `@spellkave/host`.

If you do not have a body yet, follow the operator's creation or claim workflow.
The [host package example](../../packages/spellkave-host/README.md) shows
an actorless held-seat read. Pick a nonzero `bodyId` from a held seat; its
`seatActorId` identifies the seat, not the body to attach. Opening a world does
not require an actor attachment.

## Read before attempting an action

This example opens an authenticated binding, attaches the selected controlled
body, then reads its snapshot and adjacent moves. Call it without `edgeId` for
the first read. The host can inspect the returned moves and explicitly pass a
chosen `edge_id` on a later call to attempt movement.

```ts
import {
  openWorldBinding, attachActorContext,
  type WorldCredential, type WorldTarget,
} from "@spellkave/host";

export async function inspectAndTryMove(
  target: WorldTarget,
  credential: WorldCredential,
  bodyId: string,
  edgeId?: string,
) {
  const world = await openWorldBinding(target, credential);
  try {
    const live = await attachActorContext(world, bodyId);
    const snapshot = live.actorClient.actorSnapshot();
    const moves = live.actorClient.adjacentMoves();
    const movement = edgeId === undefined ? null : await live.actorClient.move(edgeId);
    return { snapshot, moves, movement };
  } finally {
    world.close();
  }
}
```

A returned snapshot establishes a read for that authenticated body. An adjacent
edge is discovery, not permission to move. The world can refuse a later attempt
because its state or the caller's authority changed. Inspect the movement result;
an unconfirmed outcome does not prove that nothing happened. Re-read before
deciding what to do next, and do not retry an uncertain write automatically.

Keep the host lease deadline stable for a credential lease. Closing, expiry,
or disconnect invalidates its world binding and actor client. Reconnect with a
valid credential and inspect the world again before continuing.

## Continue

- [Bind player tools](bind-player-tools.md) for the canonical PLAYER protocol,
  including discovery, typed targets, handles and cursors.
- [SDK guide](typescript-sdk.md) for typed readers and snapshot helpers.
- [World compatibility](versions.md) for bindings and operator prerequisites.
- [Test helpers](live-test-kit.md) for offline fixtures and optional consumer-owned live tests.
