---
title: "@spellkave/play-tools"
summary: "Bind canonical player and DM tool execution to authenticated host sessions."
kind: guide
audience: [developer]
quality: unverified
tags: [tools]
---

# `@spellkave/play-tools`

Browser-safe canonical execution for the PLAYER tool roster and the DM extension.
The package owns tool bodies and projections. Hosts open authenticated bindings
and attach actors through `@spellkave/host`, then compose this context from
the session-owned snapshot and guarded actor client. Use a lazy snapshot provider
so each read checks the binding's lifetime. Additional world-backed port trees
can use `guardWorldPort` to enforce the same lifetime and generation checks.
Optional host capabilities come through `@spellkave/tool-contracts/runtime`.
See [session onboarding](get-started.md) for opening and closing a binding.

- [Player and DM tool reference](../reference/player-tools.md) lists the tools by role and links their parameter schemas.
- [`player-scoped-map-view.md`](../maintainers/player-scoped-map-view.md) records the player-visible map contract.
- Node hosts compose the same tools through `@spellkave/host/player-tools`.

## Binding tools

Use `createPlayerFacingTools`, `createDmExtensionTools`, or
`createPlayerFacingToolMap` for role rosters with shared observation cursors,
scene suppression and session-termination handling. For a single bare tool,
use the generic binder instead of the removed per-tool factories:

```ts
import { bindPlayerTool, type SpellkaveToolContext } from "@spellkave/play-tools";
import type { OperationContext } from "@spellkave/tool-contracts/operation";

export function bindScene(invocation: OperationContext<"session", SpellkaveToolContext>) {
  return bindPlayerTool("spellkave_scene", invocation);
}
```

`invocation` supplies the host, configuration, cancellation signal and owned session
grant; its world client is the configured `SpellkaveToolContext`. Factories open no
connection and do not close that client.

`bindPlayerTool` resolves a canonical registry name, runs the native operation,
validates arguments and classifies act refusals. It does not
apply the role registry's observation decorators. Node hosts can pass explicit
capabilities as the third argument, including `companionNodeCapabilities` from
`@spellkave/host/player-tools`.

## Portable product guidance

The package owns [player-loop.md](../guides/player-and-npc/player-loop.md), projected through the
shared corpus as `player/workflows`. Retrieve it with `sk docs player/workflows`
or `spellkave_docs` using that `doc` ID when the adapter offers public help.
The guide describes established gameplay tools; role presence and privileged DM
workflows retain their own pending prerequisites and proof. Persona/access routing
is `personas/access`; reading it grants no world authority.

## PLAYER workflow

Start with `spellkave_orient`. Read `spellkave_manipulation_context` for independent action and target facts, then attempt a typed target and action through `spellkave_manipulate`. Communication uses `spellkave_communicate` with an authored `action_id`, typed `target_ref`, and optional `dispatch_text`. Sensing uses `spellkave_sense_context` and a direct `spellkave_sense` attempt. These facts do not promise eligibility; the world validates each attempt.

Scene movement, detail inspection, reactions, and pagination retain their own opaque handles and cursors. Keep these within the revision and domain that produced them.

Reaction and intervention listings also disclose `window_key`, an opaque
continuity key derived from the visible window identity. It remains stable when
other windows change the listing revision. It is not a dispatch handle or a
permission token: responses still use the current handle and revision. A host
persisting this key must scope it to the actor and world generation, because a
world reset may reuse internal identifiers. `SeatView.pending.windowKey` carries
it to deterministic brains; older hosts may omit it, leaving identity unknown.
The reaction-options test verifies stability across a changed listing.

## Communication delivery

The host chooses `worldEvents.replyDelivery` when composing its PLAYER tools:

- `bundled` (default) saves follow-up calls for clients without an event return
  channel. After an accepted dispatch, a cache-update listener claims the first
  matching NPC reply before the bounded deadline. The reply appears in
  `conversation.response`; subsequent drains deliver unclaimed events.
- `events` returns after confirmed dispatch and immediate consequences, without
  waiting for or claiming NPC speech. `conversation.response` remains `null` and
  `awaiting_response` remains `true`. The client's event channel delivers replies.

The browser Play host selects `events`. The session daemon defaults to bundling;
daemon hosts can select a mode through `StartDaemonOptions.replyDelivery`. MCP as
a protocol does not imply either capability. The model does not choose this
setting on individual tool calls, and existing tool result fields are retained.

Bundling hosts must provide `onUpdate(notify)`, returning an unsubscribe function,
alongside their one long-lived event builder. Missing notification wiring fails
before dispatch. `replyWindowMs` overrides the estimated window; otherwise
`replyWindowCapMs` bounds the estimate. `pollMs` is deprecated and ignored.
`replySignal` cancels the wait when the host connection closes. The listener and
deadline are removed on completion or cancellation. A notification at or after
the deadline leaves the reply available to a later drain, even if the timer
callback itself was delayed by load.

Tests inject `replyClock` with `now()` and `schedule(callback, delayMs)`, where
`schedule` returns a cancellation function. This controls only the reply window;
SDK/network timers remain real. Deterministic boundary and delivery proofs live
in `src/__tests__/reply-window.test.ts` and the Session package's
`src/player-tools/__tests__/act-affordance-communicate-reply.test.ts`.

## Unconfirmed outcomes

Manipulate and communicate results with SDK status `unobservable`,
`unobserved_timeout`, or `unobserved_no_provenance` retain receipt outcome
`unobserved`. Their PLAYER message is "The outcome could not be confirmed."
They return `observation: null` and an `observation_gap`, without a completion
provenance ID or a resolution summary derived from diagnostic Predicate rows.
This does not establish refusal or no effect and must not trigger an automatic
retry. Confirmed successes, refusals and malformed requests retain their
existing result contracts.

The session implementation uses the SDK internally. The host owns the world
binding lifetime and closes it when the host session ends.
