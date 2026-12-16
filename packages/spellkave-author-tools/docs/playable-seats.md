---
title: "Discovering playable seats"
summary: "Distinguish authored SRD seat offers from current live claimed/embodied state, with Explorer searches and the existing seat reader."
kind: guide
tags: [playable, seats, claim, player, explore, inventory]
audience: author
---

# Discovering playable seats

For a missing player seat or an empty scene, follow
[When a player sees nothing](empty-player-scene.md) to check readable inventory,
the authored marker, actor position and controlled body together.

An Explorer inventory describes rows admitted by its chosen source. An authored
body kind such as `player`, an actor row, or an arbitrary `playable` tag does
not establish current seat availability or human control. The Explorer does
not project live seat state. A zero tag search only means that tag did not
match in the searched collection and reader scope.

Start with `sk explore summary --tag srd.player_character --source local`.
`--tag` is required: choose the literal authored tag to count on definitions
and distinct objects. `>=1` means at least one match in an incomplete
projection; `0` is exact only for complete coverage. Definition tags are not
inherited into the instance-tag count. This is authored metadata, not a
seat-status query. `srd.player_character` is the server's claim tag, not
example vocabulary.
The inventory line explains objects versus technical body, controller and tag rows.
File and live counts can differ because live reads a caller-visible authored
projection, which may omit contained/runtime bodies and projects catalogs separately.

`sk docs playable-seats` prints this guidance as text; an explicit
`sk --format json docs playable-seats` retains its metadata envelope.

## Authored offers

The server seat contract requires the tag `srd.player_character` on an
entity or its definition. Inspect authored offers with:

```sh
sk explore search --collection definitions --tag srd.player_character --source local
sk explore search --kind entities --tag srd.player_character --source local
```

To match the summary's distinct-object tag count, use
`sk explore search --collection instances --tag srd.player_character --source local`.
An actor and its entity body share literal instance-tag membership when their
authored key and bundle identify one unambiguous admitted endpoint. An explicit
`--kind entities` or `--kind actors` searches that facet; the object view still
returns the body once, while `--view rows` can return both technical facets.
This does not inherit tags from the entity's definition.

Choose the collection or kind when searching instance tags. A tag-only search
without either still defaults to places; a nonempty unrestricted text search
spans all collections. Summary counts all collections, so a zero in a default
places search does not contradict a positive instance tag count.

Keep the coverage stated by each answer: definitions can hit a fixed reader
bound, and local authored rows do not prove a runtime body exists. Creation
Candidate is a reusable definition; opening a creation seat can create its
body later. Do not add the tag merely to host an NPC. Loaded rules bundles may also
grant capabilities from it; those grants are content, while claim admission
is server behavior.

## Current live seats

The public `seat` table carries `actor_id`, `entity_id`, `name`, `embodied`
and `claimed`, without occupant identity. With a signed-in profile for the
intended world, read the caller's existing control first:

```sh
sk --profile player seat held
```

`seat held` reads the caller's primary bindings, including
`seatActorId` and `bodyId`. Use the returned nonzero body ID for `--actor` on
PLAYER commands. These IDs can differ. If the intended body is already held,
continue with read-only scene diagnosis without claiming again:

```sh
sk --profile player --actor <body-id> scene
sk --profile player --actor <body-id> orient
```

A zero `bodyId` means the held seat is unembodied; stop and retain the result
for the authorized maintainer. A failed or unavailable held read does not prove
that no seat is held. Do not guess a body ID or claim another seat to repair
an empty scene.

### Optional first claim when no seat is held

Only after a successful held read shows no held seats, inspect offers:

```sh
sk --profile player seat list
```

If the intended offer is missing, unavailable or already claimed, stop and
retain the result for the authorized author. Do not guess an actor ID or
claim an unrelated offer. A listing failure does not prove an empty catalog.

If the intended offer is available and the player wants to take control:

```sh
sk --profile player seat claim 7
sk --profile player seat held
```

Replace `7` with the intended offer's `actor_id`, not its `entity_id`. The
world decides whether the caller may claim primary control; listing or selecting
a seat grants no authority. A claim acknowledgement alone does not confirm the
controlled body. Read back the intended seat and nonzero `bodyId` before PLAYER
calls. On uncertain delivery, inspect held seats before retrying; the CLI never
retries a claim automatically. A refusal or missing body binding is a reason to
stop, not to try another offer.

Missing readers fail instead of reporting an empty catalog. `claimed` is an
identity binding, not online status. The SDK's `readSeats` remains available;
`@spellkave/host` exports `seatOperations` and `createSeatOperationClient` for
typed caller-scoped list, claim and held readback. Exit codes are 0 for success,
2 for world refusal and 1 for usage or infrastructure failure. Check
`sk help seat` on older installations. Offline tests cover the adapters;
hosted onboarding and live play outcomes remain unverified.

Each command closes its world connection. Connection-scoped claims end at
disconnect; only bindings the server makes durable survive for subsequent
PLAYER calls. Use an admitted signed-in human credential for durable claims.
The commands do not change claim lifetime, issuer trust or account roles.

`sk explore` describes authored inventory rather than live seat availability.
Use the seat commands to inspect current offered and claimed state.

The detailed existing contract is in
[actor identity bindings](../../spellkave-world-manifest/docs/repairs/actor-identity-bindings.md), including claim
lifetime and the `seat_catalog_readable` doctor check. Reading seats does not
claim, release, or modify them.
