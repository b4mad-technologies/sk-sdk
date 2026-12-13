---
title: "Play through a CLI session"
summary: "Inspect and act through an authenticated CLI player session."
kind: guide
audience: [player]
quality: unverified
tags: [cli]
---

# Play through a CLI session

Configure an admitted world, bearer credential and controlled body or alias
before calling PLAYER tools. [Configuration](configure.md#select-an-authenticated-world)
describes profile and environment resolution. Opening or selecting an actor
does not create a character or grant authority.

```sh
sk --profile player orient
sk --profile player scene
sk --profile player help move
```

Use current discovery results to select a typed action/target or a movement
handle. Keep handles and cursors within their producing revision and domain.
The [player loop](../guides/player-and-npc/player-loop.md) explains the
canonical sequence and how to handle refusal or an unconfirmed outcome.
Never retry an uncertain write automatically.

## The session daemon

PLAYER calls dispatch through a binding-keyed background daemon owned by
`@spellkave/host`. It reuses its authenticated world session across CLI
invocations and drains pending world pushes with tool answers. The binding's
identity field is a token fingerprint used for routing; the world handshake
authenticates the bearer. Closing or credential expiry invalidates the session.

```sh
sk session list
sk --profile player session stop
sk session stop <hash>
sk session stop --all
sk --profile player events --drain
```

The unqualified stop selects the current invocation's binding. Explicit
hashes come from session inventory. Inventory probes known sockets and can
report stale sockets. An idle daemon also shuts itself down after its configured
timeout. Settings captured at spawn require stopping and respawning the daemon
to take effect; see [Observability](commands.md#observability) and the
[environment settings](../reference/cli/commands.md#environment).

Read [Output](output.md) before consuming tool results and push records in a script.
