---
title: "First Life, chapter 2: Currents"
summary: "The pool gets neighbours: swim west to Warm Vent and east to Shaded Shallow, then see a missing edge refused. Author, player and observer paths through directed exits, niches and a movement default."
kind: guide
audience: [author, player]
tags: [first-life, currents, swim, movement, exits, missing-edge]
---

# First Life, chapter 2: Currents

The cell has eaten. Bubbles rise west of its Pool, from a crack at Warm
Vent. East, a stone shades the shallow water. The cell can now swim out,
visit both neighbours and return. It cannot swim directly from the vent
to the shallow: there is no connecting edge.

Continue [The first meal](first-meal.md), including its Shaded Shallow
addition, on **your own world**. Keep the saved base and delta files. The
public First Life world is shared and its Cell seat is already held; use
it for observation. The commands below use released `sk` 0.7.8 or later
and bindings 4.3.0, with the author and player profiles from chapter 1.

Choose your way in:

| You are… | Start here | What you need |
| --- | --- | --- |
| An author | Author: open the currents | Your owned world with the base and Shaded Shallow already applied |
| A player | Player: follow the bubbles | The prepared world and control of its Cell body |
| An observer | Observer: find the swimmer | A browser; no sign-in |

## Author: open the currents

Check your owner profile and intended hosted destination before writing:

```sh
sk version
sk --profile <author-profile> config view
sk --profile <author-profile> world list
```

Require the expected URL, database and `world_admin true`. Save the pinned
[Currents delta](https://github.com/b4mad-technologies/sk-content/blob/d7e24e3022dbcf0cdd951a23185bdba558ab60cc/packages/spellkave-adventure-first-cell/fixtures/currents.toml)
as `currents.toml` beside your saved `first-cell.toml` and
`shaded-shallow.toml`. The package's
[Currents README](https://github.com/b4mad-technologies/sk-content/blob/d7e24e3022dbcf0cdd951a23185bdba558ab60cc/packages/spellkave-adventure-first-cell/README.md#currents)
explains the content and its offline checks.

Shaded Shallow was a place without a path. This delta adds Warm Vent and
four **directed edges**: Pool to Vent, Vent to Pool, Pool to Shallow and
Shallow to Pool. Each return needs its own edge. Positions on the map do
not create paths.

The cell also needs a rule that allows swimming:

| New feature | Why the cell needs it |
| --- | --- |
| Capability `first_cell/swim` | The delta grants Swim to the existing Cell. This is a game capability, separate from ownership or seat control. |
| Niche `first_cell/current` | A place-provided opportunity for swimming. Its attachment uses edge ID zero, which marks every edge in the world, including future edges. Only rules that ask for this niche use it. |
| Swim affordance | Its predicate requires both the actor's Swim capability and the target's Current niche. |
| Movement outcome and default | The outcome uses the `move` descriptor; the bundle's movement default selects this Swim affordance. The player still submits an ordinary move. |

Check the delta offline against both earlier files:

```sh
sk validate currents.toml --bundle --dep first-cell.toml --dep shaded-shallow.toml
sk delta inspect currents.toml --against first-cell.toml --against shaded-shallow.toml
```

Require validation without fatal diagnostics and inspect the proposed
additions. Apply **only Currents**, once, to your existing world:

```sh
sk --profile <author-profile> --live apply_manifest_delta --toml "$(cat currents.toml)"
sk --profile <author-profile> --live query --source live --kind place_nodes
sk --profile <author-profile> --live query --source live --kind place_edges
```

`--toml` takes contents, not a filename. Require `ok: true` and read back
three places and four edges. If delivery is uncertain, read back before
retrying. Do not reapply the base: that includes the cell's initial energy.
Currents adds Swim without resetting its energy, seat or position.

## Player: follow the bubbles

Use the separate player profile and controlled body from chapter 1.
Check the held seat again; use its `bodyId` for `<body-id>`, which need
not equal the seat actor ID. If you have not claimed the Cell, follow
[chapter 1's seat checks](first-meal.md#player-claim-and-feed) first.
`--actor` selects a controlled body; it grants no control.

```sh
sk --profile <player-profile> seat held
sk --profile <player-profile> --actor <body-id> --format json scene
sk --profile <player-profile> --actor <body-id> --format json self_states --kind state --state-prefix first_cell/energy
```

Start at Pool with energy 1 after the first meal. The scene offers two
exits. Choose the west exit whose `to` leads to Warm Vent. For the refused attempt below, have the author share the **numeric
`edge_id`** from the earlier `place_edges` read-back whose origin is Pool
and destination is Shaded Shallow. Save it as `<pool-shallow-edge-id>`.
Use IDs returned by your world; the public world's numbers are not instructions.

Copy the west exit row's own `rev` and `handle` verbatim into
`<exit-rev>` and `<exit-handle>`. Do not copy the listing's top-level
revision. An exit handle identifies the exit; its revision checks that
exit's freshness. The scene describes candidates; the world decides
whether an attempted move succeeds.

```sh
sk --profile <player-profile> --actor <body-id> --format json move --rev <exit-rev> --handle <exit-handle>
sk --profile <player-profile> --actor <body-id> --format json scene
```

Require an accepted movement receipt and a fresh scene at Warm Vent.
Now try the saved Pool-to-Shallow edge while the cell is at the vent:

```sh
sk --profile <player-profile> --actor <body-id> --format json move --edge-id <pool-shallow-edge-id>
sk --profile <player-profile> --actor <body-id> --format json scene
```

This is the **refused case**. The edge starts at Pool, not at the cell's
current place. Require a world rejection with
spatial_missing_edge_or_relation and a fresh scene still at Warm Vent.
A connection or usage error does not prove refusal. An edge ID from
somewhere else grants no shortcut.

Return through Pool and visit the shallow. For **each row** below, read
`scene`, choose the indicated exit and copy that row's fresh `rev` and
`handle` into the move command above; read `scene` after each move.

| From | Choose | Confirm arrival |
| --- | --- | --- |
| Warm Vent | East | Pool |
| Pool | East | Shaded Shallow |
| Shaded Shallow | West | Pool |

Read the reserve again at the end:

```sh
sk --profile <player-profile> --actor <body-id> --format json self_states --kind state --state-prefix first_cell/energy
```

Require energy still 1. This chapter's recorded swims did not spend energy
or advance time. For the general movement contract, use `sk help move`.

## Observer: find the swimmer

Open [the live Observatory](https://observatory.spellkave.com/) without
signing in. On the Still Water map, find Pool between Warm Vent and
Shaded Shallow. Select the Cell's location to inspect its relationship
to a place. The screenshots recorded during this chapter showed the Cell
at the vent and later back at Pool. The page shows current observations,
not a replay of that route; later chapters may already have changed it.
Observation gives no gameplay authority. Your exercise world is separate
and is not automatically public.

## What the checks prove

On December 17, 2026, an AI agent played the production Cell using released
CLI 0.7.8 and bindings 4.3.0. It swam Pool → Warm Vent → Pool → Shaded
Shallow → Pool. At the vent, the Pool-to-Shallow edge was refused by the
server. The Cell ended at Pool with energy 1, the same held seat and tick 0.
Fourteen readable prior rows were compared unchanged after applying Currents.

The SDK docs tests exercise these command examples offline through CLI
dispatch with simulated responses, including the route, wrong-origin refusal
and infrastructure failure. The content package separately validates the
combined files and evaluates the movement predicate with mocked capability
and niche facts. A swimmer without Swim is an **offline predicate check**;
that denial was not attempted in production. These checks do not prove a
new hosted setup or a browser update. There is still no ticking ecosystem
or reproduction in this chapter.

Continue to [chapter 3: Food is a thing](food-particles.md) to absorb food particles.
