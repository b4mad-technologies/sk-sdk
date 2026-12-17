---
title: "First Life, chapter 1: The first meal"
summary: "One cell in a pool: feed once, then see the world refuse a second meal. Separate author, player and anonymous observer paths."
kind: guide
audience: [author, player]
tags: [first-life, cell, feed, getting-started]
---

# First Life, chapter 1: The first meal

A cell floats in a quiet pool. Food is always available in the water. Its
energy reserve starts empty; one meal fills it. Another meal must be refused.
There is no food object to collect, timer to wait for or reproduction rule yet.

This happened in the public First Life world on December 17, 2026, using
released CLI 0.7.7 and bindings 4.3.0: the first action succeeded, energy went
from 0 to 1, and a fresh second attempt failed with energy still 1. The open
Observatory showed the change without a reload. The commands below reproduce
that sequence on **your own world**, using its returned IDs.

Choose your way in:

| You are… | Start here | What you need |
| --- | --- | --- |
| An author | Author: write and apply | An empty hosted world you own and its owner profile |
| A player | Player: claim and feed | The author's prepared world and a separate signed-in player profile |
| An observer | Observer: watch First Life | A browser; no sign-in |

The public world is shared: its Cell seat is already taken and its cell is
full. Watch it, but do the exercise on your own world. For installation and
operator-provided hosted access, follow
[Get a world and an operator/author profile](https://sdk.docs.spellkave.com/docs/guides/run-and-test/first-world#2-get-a-world-and-an-operatorauthor-profile).
There is no self-service world creation step in this chapter. You need `sk`
0.7.7 or later for the commands below; pi is not required.

## Author: write and apply

The author supplies places, a body and the rules. Use the assigned owner
profile, never the player's profile, for this section. Replace
`<author-profile>` with that profile's name. Confirm that `world list` reports
the intended hosted URL and database and world_admin true before applying:

```sh
sk version
sk --profile <author-profile> config view
sk --profile <author-profile> world list
```

Start from the public
[First Cell manifest](https://github.com/b4mad-technologies/sk-content/blob/45ab2c593b4c7924f4478905a306987cb8e42db9/packages/spellkave-adventure-first-cell/fixtures/manifest.toml)
in `sk-content`, package `spellkave-adventure-first-cell`. Save the raw file as
`first-cell.toml` in a new working directory. It is the complete content, with
no other rules bundle to install. Open it in your editor: write your own Pool
and Cell descriptions before applying, retaining the IDs and rules for this
exercise. Keep this file as the source for rebuilding your world.

The manifest's pieces explain the first meal:

| Content | Meaning here |
| --- | --- |
| Pool and Cell | One place in Still Water, one actor and its body at that place. The actor's spatial-location row makes its position available to scene readers. |
| Resource `first_cell/energy` | A stored integer reserve, initially 0, with minimum 0 and maximum 1. Its public state lets the cell's energy be observed. |
| Capability `first_cell/feed` | Permission in the game rules to feed. The manifest grants it directly to the Cell; it is separate from world ownership and login. |
| Action `first_cell/feed` | Feed Self is `self_eligible` and `self_only`: the cell acts on itself. Discovery and resolution both require the capability and energy below 1. Success adds one energy. |
| Tag srd.player_character | The runtime's marker for a playable seat: a body a player can claim to control. `kind = "player"` alone does not offer a seat. This compatibility tag does not install SRD content. |

Validate offline, then apply once to the empty world you checked above:

```sh
sk validate first-cell.toml --bundle
sk --profile <author-profile> --live apply_manifest_delta --toml "$(cat first-cell.toml)"
```

Require validation without fatal diagnostics and an apply result with
`ok: true`. `--toml` takes the file's contents, not its path. Apply waits for
the world's verdict. If it fails or delivery is uncertain, read back before
retrying: a failed result does not prove that nothing was written.
Do not reapply initial energy to an already played world.

Use the live reader to check the authored Pool and Cell:

```sh
sk --profile <author-profile> --live query --source live --kind place_nodes
sk --profile <author-profile> --live query --source live --kind actors
```

Look for `first_cell/pool_graph/pool` and `first_cell/cell`. Authored rows
alone do not prove that a player can claim the body. The player checks the
live seat and location next. For the authoring operation's limits, read
`sk help apply_manifest_delta`.

## Player: claim and feed

Use a distinct signed-in player account authorized to reach the author's
world. Follow [profile configuration](https://sdk.docs.spellkave.com/docs/cli/configure) to prepare
`<player-profile>` for that same URL and database. A profile name does not
select a different browser account; verify the account during sign-in.
The player needs control of the cell, not owner or publisher authority.

Read existing control before claiming:

```sh
sk --profile <player-profile> seat held
sk --profile <player-profile> seat list
```

If the intended Cell is already held by you, use its returned body and skip
the claim. Otherwise require a successful held read with no held seats and
an embodied, unclaimed Cell offer. Stop if it is missing, unavailable or
claimed by someone else; ask the author to inspect their world.

Replace `<seat-actor-id>` with the offer's `actor_id`:

```sh
sk --profile <player-profile> seat claim <seat-actor-id>
sk --profile <player-profile> seat held
```

Require a primary binding for the intended seat and a nonzero `bodyId`.
Use that `bodyId` as `<body-id>` below. Seat actor IDs and body IDs can differ;
neither is the authored key `first_cell/cell`. `--actor` selects a controlled
body; it grants no control. On uncertain claim delivery, inspect `seat held`
before trying again. [Playable seats](https://sdk.docs.spellkave.com/packages/spellkave-author-tools/docs/playable-seats)
explains the contract.

Find the cell, its reserve and the action syntax:

```sh
sk --profile <player-profile> --actor <body-id> --format json orient
sk --profile <player-profile> --actor <body-id> --format json self_states --kind state --state-prefix first_cell/energy
sk --profile <player-profile> --actor <body-id> --format json manipulation_context --action-ids first_cell/feed
```

Require the Pool, energy 0 and the Feed Self action. Copy the typed self
target returned by context as `<self-target-ref>`: `entity:<body-id>`.
For the recorded run only, seat actor and body were both 1 and the target
was `entity:1`; do not assume those numbers in your world.

Eat once, then read the stored state and evaluation:

```sh
sk --profile <player-profile> --actor <body-id> --format json manipulate --action-id first_cell/feed --target-ref <self-target-ref>
sk --profile <player-profile> --actor <body-id> --format json self_states --kind state --state-prefix first_cell/energy
sk --profile <player-profile> --actor <body-id> --format json self_states --kind evaluation
```

Expect exit 0, `ok: true`, energy 1 and an evaluation with status `Succeeded`.
Now request fresh context and repeat the same typed attempt once:

```sh
sk --profile <player-profile> --actor <body-id> --format json manipulation_context --action-ids first_cell/feed
sk --profile <player-profile> --actor <body-id> --format json manipulate --action-id first_cell/feed --target-ref <self-target-ref>
sk --profile <player-profile> --actor <body-id> --format json self_states --kind state --state-prefix first_cell/energy
sk --profile <player-profile> --actor <body-id> --format json self_states --kind evaluation
```

This is the **refusal**: the world evaluates the full cell's attempt and
rejects it. Expect exit 2, `ok: false`, a new `Failed` evaluation and energy
still 1. Exit 1 is a usage or infrastructure failure; it proves no feeding
rule. Energy staying at its maximum alone would not prove refusal.
In the recorded run, fresh context still offered the action and self target;
the world refused the meal with no selected templates. Discovery is not a
promise that an action will succeed. Stop after the refused repeat.

## Observer: watch First Life

Open [the Observatory](https://observatory.spellkave.com/) to watch First
Life. No account or sign-in is needed. Inspect the Cell's public energy and
the places on its map. The recorded meal changed the open page from 0 to 1
without reloading; a visitor arriving now sees the current full reserve,
not a replay of that meal. Anonymous observation gives no seat or gameplay
authority. Your exercise world is separate and is not automatically public.

## One more place, in the same world

The world grew from one place to two by adding Shaded Shallow at (1, 0),
beside the Pool at (0, 0). The Cell, its energy and the feeding rules stayed
in place; no exit was added yet. The public
[Shaded Shallow delta](https://github.com/b4mad-technologies/sk-content/blob/45ab2c593b4c7924f4478905a306987cb8e42db9/packages/spellkave-adventure-first-cell/fixtures/shaded-shallow.toml)
contains just that new place. Save it as `shaded-shallow.toml` to extend your
own world after the base. Check it offline against your saved base first:

```sh
sk validate shaded-shallow.toml --bundle --dep first-cell.toml
sk delta inspect shaded-shallow.toml --against first-cell.toml
sk --profile <author-profile> --live apply_manifest_delta --toml "$(cat shaded-shallow.toml)"
```

An assigned owner can also replace existing rows with `apply_manifest_delta`.
It has no preview and can reset played state. Keep the original content files.

## Change something that exists

Use the assigned owner's profile for the same world. In `first-cell.toml`,
change `max_value` from 1 to 3 in the `[[resource_definitions]]` block for
`first_cell/energy` and update its description. Leave the initial value and
the `object_state` row alone. Raising the capacity leaves the feeding rule's
own limit of 1 in place.

```sh
sk --profile <author-profile> --live --format json applyset_apply --dir ./first-cell.toml --dry-run
```

Check the resource's `before` and `after` values and find the cell's energy
among the preserved rows. The owner preview distinguishes creates, updates,
unchanged rows and unknowns. Review each `not_checked` entry for rows that
would be sent. For each row you accept writing without a comparison, add
`--allow-unknown 'kind:key'` to the next command. For example, an export may omit
`coordinate_kind_definitions:first_cell/local`. Stop if you cannot account
for a row. Use `--force` only after reviewing any conflicts.

```sh
sk --profile <author-profile> --live --format json applyset_apply --dir ./first-cell.toml --preview <digest-from-dry-run>
sk --profile <author-profile> --live query --source live --kind resource_definitions --id first_cell/energy
```

The SDK rechecks the preview before sending, but another writer can still
change the row between that read and the server commit. Repeat the dry run
after a stale preview. Check `sent`, the rows read back from the world and
`verified` before retrying.
Accepted unknown rows can remain unverified. Confirm the maximum is 3 and
repeat the player's `self_states` check above to confirm energy is still 1.

Existing instance rows, including positions and energy, stay in the world
even with `--force`. Only use `--overwrite-state` on both calls when you
intend to replace them. MCP and TypeScript use the same
`applyset_apply` operation with `dry_run`, `preview`, `allow_unknown`
and `overwrite_state`. Use `source` with root text and fragments on hosts
without local files.

## What the checks prove

SDK docs tests check these command examples offline with simulated world
responses, including success, refused repeat and infrastructure failure.
The content package separately tests its feeding predicates and energy delta
offline. Those tests do not reproduce a hosted claim, stored action or browser
update. The December 17 sequence above is recorded production evidence;
this guide does not require another live tutorial run.

Continue to [chapter 2: Currents](currents.md) to swim to the Pool’s neighbours.
