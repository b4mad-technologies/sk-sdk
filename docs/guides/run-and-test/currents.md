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

Work as the author. Use the [author commands](#appendix-author-commands)
in order, stopping after each step to check what you added.

1. **Place Warm Vent.** Put it one unit west of the Pool. Write a sentence
   the swimmer will recognize on arrival. Use `write_rows` to extend the
   existing map without moving its anchor.
2. **Draw the currents.** Write one edge for each arrow. An edge has a
   start and an end. The return trip needs a second edge.
3. **Give the swimmer and the water different jobs.** Use `define_capability`
   to name what a body can do, **Swim**. Use `define_niche` to name what
   the water offers, **Current**, and attach it to every edge. Future edges
   will offer it too. The Cell still hasn't learned to swim.
4. **Make swimming a move.** Write an outcome that moves a body. Pair it
   with an affordance, the rule that lets a body with Swim use an edge
   offering Current. Select it with `set_movement_default` so an ordinary
   move uses that rule. Grant Swim to the Cell.
5. **Apply the new work once.** Check for one new place and four edges.
   Leave the cell's energy, position and seat out of the change.

<a id="player-follow-the-bubbles"></a>

## Play it

Switch to the player who holds the Cell. Follow the [player commands](#appendix-player-commands)
or use an existing [pi player session](https://sdk.docs.spellkave.com/docs/guides/run-and-test/pi-roles#start-with-sk-agent)
with `sk agent player <player-profile>`. Give the player this instruction.

> Use `orient` to find yourself, then `scene` to find both exits at the Pool.
> Remember the east exit for later. Use `move` to swim west. Read the new
> scene and tell me what you see and which way you can leave. Stop there.

Look for your own description of Warm Vent. The only exit leads back to
the Pool. The shallow is two swims away.

## Try what must fail

At Warm Vent, try the eastward current **that starts at the Pool**.
The [shortcut attempt](#try-the-shortcut) uses the exact edge from the Pool.
The world should refuse it. Read the scene again. You should still see
the vent, with no direct exit to the shallow.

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

Use a shell in the directory with your two saved chapter 1 files.
Substitute your profile names for the placeholders. Start with new
directories so no earlier scratch rows can be sent with this change.

```sh
mkdir prior currents
cat first-cell.toml > prior/manifest.toml
sed -n '/^\[\[place_nodes\]\]/,$p' shaded-shallow.toml >> prior/manifest.toml
```

The local target supplies earlier definitions for validation. The
`currents/` directory collects new work. Stop if a command fails.

### 1. Place Warm Vent

Edit the description before running this command. Expect one node plus
a scratch bundle header on the first write.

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

### 2. Draw four arrows

Read each edge from its starting node to its destination. Check that the four rows include both
ways home and no connection between the outer places.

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

### 3. Define Swim and Current

An attachment with edge zero covers every edge. Expect one capability,
one niche and one attachment.

```sh
sk --workspace currents --target prior define_capability --bundle first_cell --id swim --actor-kind player --description 'Swim along currents.'
```

```sh
sk --workspace currents --target prior define_niche --bundle first_cell --id current --description 'A current a body can swim along.' --attachments '[{"edge":0}]'
```

### 4. Set the rule and teach the Cell

The outcome says what happens. The predicate requires both sides of the
interaction. Write the outcome before referring to it, then choose the
default and grant the capability.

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

```sh
sk --workspace currents --target prior set_movement_default --bundle first_cell --affordance-template-id first_cell/swim/affordance
```

```sh
sk --workspace currents --target prior write_rows --bundle first_cell --kind actor_capabilities --rows '[
  {
    "actor_entity_key": "first_cell/cell",
    "capability_id": "first_cell/swim",
    "source": "manifest"
  }
]'
```

### 5. Check and apply

Keep a copy for chapter 3. Exclude the temporary bundle header and its
tag prefixes so the copy leaves the original bundle settings intact.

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
player the numeric `edge_id` from Pool to Shaded Shallow in this world.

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
