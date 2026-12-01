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

The actor readers return sorted, caller-visible rows. The player tool layer
adds bounded pages, cursors, and revision-bound handles. The world still
checks each attempt. Capability details attach authored descriptions to
visible grants. Item state details attach authored descriptions after the
item has resolved through the actor's possession view. Supply your own
fallback copy when the description is absent. See the [reader API](../../reference/sdk/readers.md)
and [player tool contracts](../../reference/player-tools.md).

## General/operator compatibility

Broader readers and low-level `ActorClient` methods remain available for
operator automation and compatibility tests. They are not the canonical PLAYER
workflow and must not be used to bypass server-defined caller scope, direct-body
control, capabilities, or gameplay predicates.

## Lightweight subpaths (no live connection)

`@spellkave/sdk/readers` and `@spellkave/sdk/schema-surface` are the names and
HTTP schema helpers used at process start. They do not import `connection.ts`
or the generated world bindings. Live `connect()` stays on the package
root (`src/index.ts`).

## Live tests live in `@spellkave/test-lab`

The live-node TypeScript test harness (test worlds, private scenes, forced
RNG seed, manual scheduler control; ADR-0088 D-2) is its own package,
[`packages/spellkave-test-lab`](../run-and-test/test-lab.md)
(`@spellkave/test-lab`). It depends on this SDK; the SDK does not depend on
it and does not re-export it, so test-lab semantics stay out of the
production surface (`connection.ts`, `readers.ts`, `replay.ts`,
`provenance.ts`).

## Actor action observation

The SDK submits an action once. It observes delivered rows and reducer
callbacks against the connection's subscribed cache. Snapshot hosts
without removable cache listeners use the configured polling fallback.
Observation can end without an attributable outcome. Observe again before
deciding whether to submit another action.

Manipulation receipt tracking matches the callback's original reducer
arguments to the invocation. This matters when two processes act through
the same character. A state change alone cannot identify which one caused
it. A pending reaction can require another action before a terminal result
exists. The [delivery tests](../../../packages/spellkave-sdk/src/__tests__/reducer_observation_delivery.test.ts)
and the [shared result reference](../../reference/contracts.md) cover this
boundary.

## World-event stream

Use the SDK event builder to track changes from the actor's current
subscription. Keep the builder across drains so it can advance its cursor.
See the [world-event types and schemas](../../reference/world-events.md)
and [SDK builder reference](../../reference/sdk/world-events.md).

Within a drain, resource and condition deltas share oldest-first event ID
order. Trace events keep reader order, newest first. A session close event
comes last. A resource delta with an explicit different source actor does
not render as a self spend. A hit can identify its attacker when the
builder resolves a visible name. See the tests for
[ordering](../../../packages/spellkave-sdk/src/__tests__/world_events_builder_order.test.ts),
[resource sources](../../../packages/spellkave-sdk/src/__tests__/world_events_builder_spend_source.test.ts)
and [attacker names](../../../packages/spellkave-sdk/src/__tests__/world_events_builder_attacker_name.test.ts).

## Manifest apply observation

Manifest apply submits once and watches the subscribed outcome inserts.
SDK callers that supply a cache update source use notifications. Callers
without it use the polling fallback. When the server supplies a failure,
the throwing wrapper preserves the outcome in the error. Use the apply
ID or digest to correlate a failure with server logs. See the [SDK
reference](../../reference/sdk/index.md#export-manifestapplyerror).
