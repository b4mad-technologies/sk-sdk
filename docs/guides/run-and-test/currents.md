---
title: "First Life, chapter 2: Currents"
summary: "The Pool gets neighbours. Build four directed currents, teach the cell to swim and try a shortcut across a missing edge."
kind: tutorial
audience: [author, player]
tags: [first-life, currents, swim, movement, exits, missing-edge]
tutorial_id: currents
tutorial_requires: [sk, first-meal]
tutorial_check: sk tutorial check currents <author-profile>
---

# First Life, chapter 2: Currents

## What you build

Bubbles rise west of the Pool. To the east, a flat stone shades the water.
You can put all three places on a map and still leave the cell stranded.

Continue [The first meal](first-meal.md#one-more-place-in-the-same-world)
with Shaded Shallow in place and the Cell at the Pool with one energy.
You'll give the cell four ways to swim, one for each arrow.

```text
Warm Vent  ←  Pool  →  Shaded Shallow
Warm Vent  →  Pool  ←  Shaded Shallow
```

Which arrow would you leave out to make the vent a trap?

<a id="author-open-the-currents"></a>

## Build it

Use a shell in the directory with your two saved chapter 1 files.
Substitute your profile names for the placeholders. Start with new
directories so no earlier scratch rows can be sent with this change.

```sh
mkdir prior currents
cat first-cell.toml > prior/manifest.toml
sed -n '/^\[\[place_nodes\]\]/,$p' shaded-shallow.toml >> prior/manifest.toml
```

The **sed** command appends just the Shallow node, leaving out the second file’s header.
The local target supplies earlier definitions for validation. The
`currents/` directory collects new work. Stop if a command fails.

### 1. Place Warm Vent

Put Warm Vent one unit west of the Pool. Run the [node command](#vent-node)
with a description you'll recognize on arrival. Expect one node plus a
scratch bundle header. The Pool stays the anchor of the map.

### 2. Draw the currents

Run the [four-edge command](#directed-edges). Check the four rows against
the arrows above. An edge has a start and an end. Each return trip needs
its own edge.

### 3. Give the swimmer and the water different jobs

Define **Swim**, a capability that a player body can learn.

```sh
sk --workspace currents --target prior define_capability --bundle first_cell --id swim --actor-kind player --description 'Swim along currents.'
```

Define **Current**, the opportunity the water offers. Edge zero attaches
that niche to every edge, including future ones. Expect one niche and
one attachment. The Cell still hasn't learned to swim.

```sh
sk --workspace currents --target prior define_niche --bundle first_cell --id current --description 'A current a body can swim along.' --attachments '[{"edge":0}]'
```

### 4. Make swimming a move

Run the [movement outcome](#movement-outcome) to say what happens.
Then add the [Swim affordance](#swim-affordance) to say when it can
happen. The body needs Swim and the edge must offer Current.

Choose that rule as the default for ordinary moves.

```sh
sk --workspace currents --target prior set_movement_default --bundle first_cell --affordance-template-id first_cell/swim/affordance
```

Finally, [grant Swim to the Cell](#swim-grant). This changes what the
Cell can do without changing who controls it.

### 5. Check and apply

The **awk** command saves your work for chapter 3, skipping the temporary
bundle header and its tag prefixes so the original settings stay in effect.

```sh
awk '/^\[\[/ {skip = /^\[\[bundles(\.|\])/} !skip' currents/manifest.toml >currents.toml
sk validate currents.toml --bundle --dep first-cell.toml --dep shaded-shallow.toml
sk delta inspect currents.toml --against first-cell.toml --against shaded-shallow.toml
```

Expect no fatal diagnostics. Review the 12 additions before sending the
scratch workspace to your own world. The scratch apply recognizes the
existing bundle and drops the temporary header.

```sh
sk --profile <author-profile> --workspace currents --live apply_manifest_delta
sk --profile <author-profile> --live query --source live --kind place_nodes
sk --profile <author-profile> --live query --source live --kind place_edges
```

Look for a successful apply, three places and four edges. If delivery is
uncertain, read back before retrying. For the shortcut attempt, give the
player the edge number from Pool to Shaded Shallow in this world.

<a id="player-follow-the-bubbles"></a>

## Play it

Use [pi with an authenticated model](https://sdk.docs.spellkave.com/docs/guides/run-and-test/pi-roles#start-with-sk-agent)
and the player profile that holds the Cell.

```sh
sk agent player <player-profile>
```

Ask the player to swim west. If you prefer to type each move yourself,
follow the [player commands](#appendix-player-commands).

> Use `orient` to find yourself and both exits at the Pool. Use `move`
> to swim west. Read the new scene and tell me what you see and which
> way you can leave. Stop there.

Look for your own description of Warm Vent. The only exit leads back to
the Pool. The shallow is two swims away.

## Try what must fail

The world should refuse a shortcut to Shaded Shallow. The current to
the shallow starts at the Pool, and the Cell is at Warm Vent.

Give the player the edge number you saved and ask it to try that current
from the vent. If you're playing by hand, use the [shortcut attempt](#try-the-shortcut).
Read the scene again. You should still see the vent.

Now follow the connected route. Choose a fresh exit from each scene.

| From | Choose | Arrive at |
| --- | --- | --- |
| Warm Vent | East | Pool |
| Pool | East | Shaded Shallow |
| Shaded Shallow | West | Pool |

Check your reserve back at the Pool. You should still have one energy.

<a id="what-the-checks-prove"></a>

## What you learned

Coordinates tell you where a place is. Directed edges tell you where
you can go from here. Swim lets the cell use a current, but it can't
create a missing connection. Remove the arrow from Warm Vent to the
Pool and the cell could swim in with no way out.

<a id="observer-find-the-swimmer"></a>

Want to see the route from above? On the [public Observatory](https://observatory.spellkave.com/),
find the Pool between its two neighbours. It shows the shared world, so
your own swims won’t appear there.

Keep your new currents for [chapter 3, Food is a thing](food-particles.md).

## Appendix: author commands

### Vent node

```sh
sk --workspace currents --target prior write_rows --bundle first_cell --kind place_nodes --rows '[
  {
    "node_id": "first_cell/pool_graph/warm_vent",
    "local_id": "warm_vent",
    "place_graph_id": "first_cell/pool_graph",
    "display_name": "Warm Vent",
    "description": "Bubbles rise from a crack in the stone. Each burst sends a pulse of warm water back toward the pool.",
    "substrate_id": "first_cell/water",
    "pos_x": -1,
    "pos_y": 0
  }
]'
```

### Directed edges

```sh
sk --workspace currents --target prior write_rows --bundle first_cell --kind place_edges --rows '[
  {
    "edge_key": "first_cell/pool_graph/pool-warm_vent",
    "place_graph_id": "first_cell/pool_graph",
    "from_node_id": "first_cell/pool_graph/pool",
    "to_node_id": "first_cell/pool_graph/warm_vent"
  },
  {
    "edge_key": "first_cell/pool_graph/warm_vent-pool",
    "place_graph_id": "first_cell/pool_graph",
    "from_node_id": "first_cell/pool_graph/warm_vent",
    "to_node_id": "first_cell/pool_graph/pool"
  },
  {
    "edge_key": "first_cell/pool_graph/pool-shaded_shallow",
    "place_graph_id": "first_cell/pool_graph",
    "from_node_id": "first_cell/pool_graph/pool",
    "to_node_id": "first_cell/pool_graph/shaded_shallow"
  },
  {
    "edge_key": "first_cell/pool_graph/shaded_shallow-pool",
    "place_graph_id": "first_cell/pool_graph",
    "from_node_id": "first_cell/pool_graph/shaded_shallow",
    "to_node_id": "first_cell/pool_graph/pool"
  }
]'
```

### Movement outcome

```sh
sk --workspace currents --target prior write_rows --bundle first_cell --kind outcome_templates --rows '[
  {
    "outcome_template_id": "first_cell/swim/outcome",
    "display_name": "Swim",
    "movement_descriptor": "move",
    "outcome_bool": true
  }
]'
```

### Swim affordance

```sh
sk --workspace currents --target prior write_rows --bundle first_cell --kind affordance_templates --rows '[
  {
    "template_id": "first_cell/swim/affordance",
    "display_name": "Swim a current",
    "niche_id": "first_cell/current",
    "capability_id": "first_cell/swim",
    "predicate_source": "actor.has_capability(\u0027first_cell/swim\u0027) && target.has_niche(\u0027first_cell/current\u0027)",
    "outcome_template_id": "first_cell/swim/outcome",
    "range_m": 0.0
  }
]'
```

### Swim grant

```sh
sk --workspace currents --target prior write_rows --bundle first_cell --kind actor_capabilities --rows '[
  {
    "actor_entity_key": "first_cell/cell",
    "capability_id": "first_cell/swim",
    "source": "manifest"
  }
]'
```

## Appendix: player commands

Use the held Cell's `bodyId` for `<body-id>`. The seat's actor number can differ.

```sh
sk --profile <player-profile> seat held
sk --profile <player-profile> --actor <body-id> orient
sk --profile <player-profile> --actor <body-id> --format json self_states --kind state --state-prefix first_cell/energy
sk --profile <player-profile> --actor <body-id> --format json scene
```

Choose the exit whose `to` leads to Warm Vent. Copy that exit's own
`rev` and `handle` together. The revision at the top belongs to the listing.

```sh
sk --profile <player-profile> --actor <body-id> --format json move --rev <exit-rev> --handle <exit-handle>
sk --profile <player-profile> --actor <body-id> --format json scene
```

### Try the shortcut

Use the Pool-to-Shallow edge number from the author while at Warm Vent.

```sh
sk --profile <player-profile> --actor <body-id> --format json move --edge-id <pool-shallow-edge-id>
sk --profile <player-profile> --actor <body-id> --format json scene
```

Look for the refusal **spatial_missing_edge_or_relation** and a scene
still at Warm Vent.
A connection error leaves the result unknown. For each leg in the
[route table](#try-what-must-fail), repeat the move and scene commands
with the current exit's revision and handle. Finish by reading energy again.

```sh
sk --profile <player-profile> --actor <body-id> --format json self_states --kind state --state-prefix first_cell/energy
```
