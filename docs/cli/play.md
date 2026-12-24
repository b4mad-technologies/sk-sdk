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

## Discover and claim a seat

With a signed-in profile for the intended world, discover offered seats before
selecting a body. These commands connect without an actor and need no author
privileges:

```sh
sk --format json --profile player seat list
sk --format json --profile player seat claim 7
sk --format json --profile player seat held
```

Replace `7` with the chosen seat's `actor_id` from the list. The public catalog
includes `actor_id`, `entity_id`, `name`, `embodied` and `claimed`. A claim
requests primary control only for the signed-in caller; the world enforces
seat admission, capacity and occupied-seat refusal. `claimed` means an identity
binding exists, not that anyone is online. Occupant identities are never listed.

Read the held seats in the result after the claim. An entry such as
`{ "seatActorId": "7", "bodyId": "107", "boundAtTick": 3 }` confirms the caller's
primary binding to that body. Actor and body IDs can differ. Use the returned
body ID for PLAYER operations:

```sh
sk --profile player --actor 107 orient
sk --profile player --actor 107 self_states
```

A body ID of `0` is unembodied and cannot be used to play. The claim command
reports acknowledgement only; `seat held` provides a fresh readback. If a
connection fails or a command is interrupted, read held seats before deciding
whether to retry. No command retries a claim automatically. Missing readers
produce an infrastructure error, not an empty seat list. Exit codes are `0`
for success, `2` for a world refusal and `1` for usage or infrastructure failure.
Use `sk help seat` for the installed version's support; older releases may not
include these commands.

Each CLI invocation closes its world connection. A connection-scoped claim ends
at that disconnect; only bindings the server makes durable survive for later
PLAYER calls. Use an admitted signed-in human credential for durable claims.
Localhost credentials and hosted operator/service claims can be connection-scoped.
The command does not change claim lifetime, issuer trust or account roles.
A primary binding also does not establish a stored location; check orientation
before acting.

Package callers use `seatOperations.list`, `.claim` and `.held` from
`@spellkave/host`, with a `per-call` operation context. Bind the world's existing
caller-scoped ports using `createSeatOperationClient(ports, target, credential)`
as `world.client`; the host owns credentials, cancellation and connection
cleanup. The MCP consent route uses the same list and claim operations, then
resolves the selected seat to its body. Its existing world routing and consent
requirements still apply; the session's PLAYER tool roster does not gain
management tools.

The offline adapter tests verify offer listing, primary claims, distinct IDs,
readback, occupied-seat refusal, unavailable readers and uncertain delivery.
They do not establish hosted onboarding or live play outcomes.

## The session daemon

PLAYER calls dispatch through a binding-keyed background daemon owned by
`@spellkave/host`. It reuses its authenticated world session across CLI
invocations and drains pending world pushes with tool answers. The binding's
identity field is a token fingerprint used for routing; the world handshake
authenticates the bearer. Closing or credential expiry invalidates the session.

If the requested body is still absent from the controlled locations after
the lookup window, the CLI exits with status 1. With `--format json` the
error has scope `usage`, code `actor_not_controlled` and phase `resolve_actor`.
Check the active profile and compare the body ID with `sk seat held`. A
wrong ID or a body without a stored location can also cause this error.

If this sk build cannot read the world, because the world's tables, calls or
row shapes differ, the error names the world module version and the bindings
version of this sk. Its code says what to do:

- `client_outdated`: the world is newer. Update sk with
  `npm install --global --prefix "$HOME/.local" @spellkave/cli@latest`.
- `world_outdated`: the world is older. Use a client built for the world's
  version, or ask the world operator to update the world.
- `binding_mismatch`: the versions are equal or the world's is unknown. Try a
  newer sk if one is published; otherwise report it to the world operator.

This happens before dispatch. Only a rejected server receipt can establish
that the server refused a turn advance with `AUTH-CONTROL-001`. The server
behaviour test for a stranger advancing another player's turn covers that
refusal for both direct and batched requests.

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
