---
title: "When a player sees nothing in an empty scene"
summary: "Cannot choose a cell, see a scene or find actors? Check seats, body bindings and the owner inventory fallback before changing content."
kind: guide
tags: [player, scene, seats, placement, troubleshooting]
audience: author
---

# When a player sees nothing in an empty scene

A place can exist while a player sees nothing. Check the world profile,
authored body, seat binding and actor position in that order. A successful
apply or claim acknowledgement alone does not establish a playable scene.

If you are starting from scratch, follow [first-world](../../../docs/guides/run-and-test/first-world.md)
for profiles and [first-place](first-place.md) for a complete AUTHOR recipe.
For a standalone TOML example, use the public
[First Cell guide](https://github.com/b4mad-technologies/sk-content/blob/e7b498b70a54fe6d04ce0e02d93545f9f8bf8908/packages/spellkave-adventure-first-cell/README.md)
and its [manifest](https://github.com/b4mad-technologies/sk-content/blob/e7b498b70a54fe6d04ce0e02d93545f9f8bf8908/packages/spellkave-adventure-first-cell/fixtures/manifest.toml).
The checks below diagnose existing content; they are not instructions to
reapply a bundle or relocate a body in a populated world.

## 1. Confirm the world and readable inventory

Check `sk --version`, `sk world list --local` and `sk help seat`. Use the intended
world's author profile for inventory and a separate authorized player profile
for play. The player needs control of its body, not an author role.

As the author, inspect admitted stored rows using [Reading a running world](reading-a-world.md):

```sh
sk --profile <author-profile> get actors
sk --profile <author-profile> get actor_spatial_locations
sk --profile <author-profile> get entity_tag
```

Keep the returned source and coverage. An empty complete inventory establishes
absence within its admitted scope. `reader_unavailable`, masked or incomplete
coverage does not prove that the cell or its position is missing. A player's
restricted view cannot certify an empty world.

### Owner fallback when get reports reader_unavailable

A hosted owner can have admitted actor inventory without an instance reader
for `get`. If `get actors` returns `reader_unavailable`, use the same world's
owner author profile with a **new, empty workspace**:

```sh
SCRATCH=$(mktemp -d)
sk --format json --live --profile <author-profile> --workspace "$SCRATCH" query --source live --kind actors --fields '"preferred"'
```

Keep the JSON result's `details`, including `source`, `items` and
`read_coverage`. This flat query merges scratch and live rows, so it reports
`source: "workspace+live"` even with `--source live`. The empty workspace keeps
authored local rows from being mistaken for stored actors. Do not reuse a
workspace containing a draft.

Require a successful result, `actors` in `read_coverage.readable_kinds`, no
unavailable requested kind, and `read_coverage.row_counts.actors` matching the
returned list. A count of one with the expected authored ID establishes an
admitted stored actor; a count of zero and an empty list establish no actors
within that readable scope. A refusal, missing mapping or incomplete coverage
establishes neither. Preserve the error and stop rather than interpreting it
as zero. Ownership alone does not guarantee this reader is available.

This fallback is **actor inventory only**. Flat `query` refuses
`actor_spatial_locations` as an unknown kind. A query for `entity_tag` can
itself return `reader_unavailable`; the successful actors query supplies no
coverage for tags. Do not infer the offer marker or position from the actor
list. The actor's `current_body` identifies its body; it is not a
spatial-location readback.

If either corresponding `get` remains unavailable, continue only with offline
input inspection and the authorized seat/player observations below. An offered
seat is runtime offer evidence; an embodied seat reports a body binding, not
its position. Neither proves the exact stored tag or spatial row. If those
stored rows are needed to distinguish the cause, stop and retain the world,
profile, CLI version, failed commands and coverage for an authorized maintainer
with an already supported reader. Do not change access, substitute the owner's
identity for the player, reapply content or relocate the body to resolve a read
limitation. Offline input is intent, not stored world readback.

## 2. Check the authored offer and initial position

Save the linked manifest as `<manifest.toml>` and inspect it offline:

```sh
sk --format json validate <manifest.toml> --bundle
sk --format json inspect <manifest.toml> --bundle
```

Require zero validation diagnostics. Inspection of this fixture reports one
entity, one actor, one entity-tag row and one actor spatial-location row.
For a player body, require:

- An `entities` row and an `actors` row for the same authored entity key.
- The exact tag value `"srd.player_character"` on the entity or its definition.
  `kind = "player"` or an arbitrary `"playable"` tag is insufficient.
- An `actor_spatial_locations` row for that entity key, with a place node
  matching its initial `entities.place_node_id`.

In First Cell, the entity key is `first_cell/cell`, the marker is an
`entity_tag` row, and both placements name `first_cell/pool_graph/pool`.
The bundle declares the marker's tag prefix without loading SRD content.
Its feeding rules and capabilities belong to First Cell itself.

For tool authoring, `sk place --help` explains `--as actor`: it writes the
entity, actor and spatial-location rows to scratch. Entity placement alone
does not supply the actor's scene position. A direct TOML manifest needs the
matching spatial row explicitly; the linked manifest shows the full input.
Offline inspection proves authored intent. Have the authorized author compare
the stored position before attempting any repair. Seat binding does not place
a body, and a position does not grant control.

## 3. Read back the player's controlled body first

[Discovering playable seats](playable-seats.md) explains authored tag searches
and current runtime seat state. Start with the same signed-in player profile
that already controls the body. This diagnosis is read-only:

```sh
sk --profile <player-profile> seat held
```

If the intended body is already held, copy its nonzero `bodyId` and continue
directly to step 4 without claiming another seat. An empty scene is not a
reason to claim again. If a held seat has `bodyId` zero, it is unembodied:
stop and retain that result for the authorized maintainer rather than guessing
a body ID or claiming another seat. A failed or unavailable held reader does
not establish that you hold no seats; stop and preserve the error.

`--actor` selects a body already controlled by that caller; it grants no rights.

### Optional first claim when no seat is held

Only after a successful `seat held` read shows no held seats, inspect offers:

```sh
sk --profile <player-profile> seat list
```

If the intended offer is missing, unavailable or already claimed, stop and
retain the result for the authorized author. Do not guess an actor ID, claim
an unrelated offer or change content to bypass this check. Listing failure
does not establish an empty offer catalog.

If the intended offer is available and the player wants to take control,
copy its numeric `actor_id` for this optional state-changing step:

```sh
sk --profile <player-profile> seat claim <offered-actor-id>
sk --profile <player-profile> seat held
```

Read back the intended seat and its nonzero `bodyId` before step 4. The
offer's `actor_id` and the held `bodyId` can differ; neither is the authored
key `first_cell/cell`. On uncertain claim delivery, inspect held seats before
retrying. A refusal or missing body binding is a reason to stop, not to try
another offer.

An operator-created player profile, such as the one in first-place, is a
separate provisioning route. It does not show that a signed-in player can
discover and claim an offer. Check durable control with the same player
identity on the next connection: connection-scoped claims end at disconnect.
Never substitute the owner's identity to make a player check pass.

CLI 0.7.1 with bindings 4.3.0 can validate and inspect the linked First Cell
manifest, but CLI 0.7.1 does not provide `sk seat`. If `sk help seat` reports
an unknown command, this self-service route is unavailable in that installation.
Do not treat examples from newer SDK source as released CLI support.

## 4. Verify the scene before the action

With the confirmed runtime body ID, read the player's view:

```sh
sk --profile <player-profile> --actor <body-id> scene
sk --profile <player-profile> --actor <body-id> orient
```

For First Cell, require the pool and the controlled cell. No exits is expected
for this pool; an absent location is not. If the scene remains empty, compare
the held body ID and stored actor position with steps 1–3, preserving any
coverage errors. An unbound owner has no player scene merely by owning the world.

Then read `self_states --kind state --state-prefix first_cell/energy` and
`manipulation_context --action-ids first_cell/feed` with the same profile and
`--actor`. Require energy zero and the discovered self target before feeding.
The linked First Cell guide gives the action sequence: require stored energy
0 → 1, fresh context, then a world refusal with energy still 1. An unchanged
clamped value after a successful second action does not prove refusal. A
connection error does not prove a game rule either.

The offline regression executes the two manifest commands against a copy of
the linked public revision and checks its marker and matching positions. It
also exercises the owner fallback with readable empty and populated actor
fixtures, incomplete coverage and unavailable instance reads.
These are diagnostic expectations, not hosted execution evidence. Offline
validation and adapter tests do not establish durable player onboarding,
scene discovery or stored action outcomes. Keep those checks unverified until
they are observed from the separate player's authorized connection.
