---
title: "First Life, chapter 1: The first meal"
summary: "Give one cell a public energy reserve, feed it once and find out why a full cell refuses food."
kind: tutorial
audience: [author, player]
tags: [first-life, cell, feed, energy, getting-started]
tutorial_id: first-meal
tutorial_requires: [sk, published-world]
tutorial_check: sk tutorial check first-meal <author-profile>
---

# First Life, chapter 1: The first meal

## What you build

A cell floats in a quiet pool. Food surrounds it, but its reserve has room
for just one meal. Can you let it eat once and refuse a second helping?

Start with the empty world and two profiles from [Get your world](first-life.md).
Keep a new directory for the whole series. Run each linked command block
when you reach it, then return to the next step. Stop if a command fails.

<a id="author-write-and-apply"></a>

## Build it

### 1. Fill the Pool

Start with the [bundle and water definitions](#water).
The bundle gives your places a common size. The coordinate system lets you
position them relative to each other. Water is the surface they share.

Now [create Still Water and anchor it at the Pool](#pool).
Put the Pool at the origin. Change its description to something you can
recognize when you wake up there. You should have one graph and one place.

### 2. Give the player a body

Place one Cell at the Pool. The actor option gives it a position of its
own. The tag marks it as a seat a player can claim. Expect four rows for
the body, actor, position and tag.

```sh
sk --workspace meal --no-target place --bundle first_cell --as actor --kind player \
  --at first_cell/pool_graph/pool --entity-key first_cell/cell --name Cell \
  --description 'A small cell with an empty energy reserve. Feed yourself from the surrounding water.' \
  --tags '["srd.player_character"]'
```

### 3. Decide how much it can eat

Define an integer reserve. Zero means hungry, one means full, and the
value persists between actions.

```sh
sk --workspace meal --no-target define_resource --bundle first_cell --id energy \
  --display-name Energy --description 'The Cell stores energy in whole units. At zero, its reserve is empty.' --value-kind int \
  --min-value 0 --max-value 1 --initial-value 0 --recovery-rule persistent
```

[Make energy public and start the Cell at zero](#energy).
The resource sets the limits. The state records this body's current value.

### 4. Teach the Cell to feed

Name the ability.

```sh
sk --workspace meal --no-target define_capability --bundle first_cell --id feed --actor-kind player \
  --display-name 'Feed Self' --description 'Gather ambient food for your own cell.'
```

Now [give it to the Cell and create a Self target](#self)
to finish the grant. The Cell provides its own target, so the Pool
needs no separate food objects.

On success, add one energy to the acting body. Run the
[feeding consequence](#meal-gain) and then define the rule below.
Both the actor and target must be the Cell. The reserve must be below one.

```sh
sk --workspace meal --no-target define_action --bundle first_cell --id feed \
  --display-name 'Feed Self' \
  --description 'Draw food from the water into your own cell. A full cell cannot feed again.' \
  --required-capability first_cell/feed --self-eligible --self-only \
  --resolution-predicate-source "actor.has_capability('first_cell/feed') && actor.stat('first_cell/energy') < 1" \
  --on-success first_cell/feed/success
```

Finally, [connect the outcome and the offer to feed](#feed-offer).
The offer checks hunger when the player looks. The action checks again
when the player eats. Why might those two checks see different values?
If the tool warns about a missing spatial attachment, keep Self on the
actor. The Cell supplies the target wherever it swims.

### 5. Save the first meal

Copy the scratch manifest so you can check later additions against it.

```sh
cp meal/manifest.toml first-cell.toml
sk validate first-cell.toml --bundle
```

Compare your 21 rows with the [first meal reference](https://github.com/b4mad-technologies/sk-content/blob/569d0c4db3c00c78c501612bdf26908a2ff5ab26/packages/spellkave-adventure-first-cell/fixtures/manifest.toml).
Keep your own prose. The tools fill defaults and omit the file's optional
applyset label. Check the starting energy and the one-point gain. If
validation passes, send this workspace once to your empty world.

```sh
sk --profile <author-profile> --workspace meal --live apply_manifest_delta
```

Wait for success. If delivery is uncertain, read back before retrying.
Reapplying the initial state later could empty a full reserve.

<a id="one-more-place-in-the-same-world"></a>

### 6. Add a neighbour

[Put Shaded Shallow one unit east of the Pool](#shallow).
Keep the new place in its own workspace. The **awk** command copies
the place without the scratch bundle header and its tag prefixes.

```sh
awk '/^\[\[/ {skip = /^\[\[bundles(\.|\])/} !skip' shaded-shallow/manifest.toml >shaded-shallow.toml
sk validate shaded-shallow.toml --bundle --dep first-cell.toml
sk delta inspect shaded-shallow.toml --against first-cell.toml
```

Compare the [Shallow reference](https://github.com/b4mad-technologies/sk-content/blob/569d0c4db3c00c78c501612bdf26908a2ff5ab26/packages/spellkave-adventure-first-cell/fixtures/shaded-shallow.toml).
Expect one new node and no edges. Apply just that addition.

```sh
sk --profile <author-profile> --workspace shaded-shallow --live apply_manifest_delta
```

The Shallow is close enough to draw on a map. You still cannot swim there.

<a id="player-claim-and-feed"></a>

## Play it

First [claim the Cell](#claim-the-cell) with your player profile.
You'll keep that seat for the rest of the series.

Use [pi with an authenticated model](https://sdk.docs.spellkave.com/docs/guides/run-and-test/pi-roles#start-with-sk-agent)
and the player profile that controls the Cell.

```sh
sk agent player <player-profile>
```

Give the player this request, or [feed by hand](#feed-once).

> Orient yourself. Describe the Pool and read your energy. Find Feed Self,
> use it on yourself once, then read energy again. Stop after that meal.

Look for your description of the Pool. The Cell should start at zero
energy and finish at one. Where did the meal come from?

## Try what must fail

The second meal should fail because Feed Self requires energy below one.
Look for a refusal from the world and an unchanged reserve. A connection
error leaves the result unknown.

> Try Feed Self on yourself once more, even if it is no longer offered.
> Read your latest action evaluation and energy. Did the world accept it?

<a id="what-the-checks-prove"></a>

## What you learned

A capability lets a cell attempt an action. The rule decides when it
can succeed. The same Cell still knows how to feed after its first meal.

<a id="observer-watch-first-life"></a>

You can also [build an observer role](#optional-observer) in a separate
scratch bundle. Leave your exercise world as it is.

<a id="change-something-that-exists"></a>

Keep both files and your full Cell. In [Currents](currents.md) you'll
give it a way to leave the Pool.

## Appendix: author commands

### Water

```sh
sk --workspace meal --no-target write_rows --bundle first_cell --kind bundles \
  --rows '[
  {
    "bundle_id": "first_cell",
    "author": "Spellkave contributors",
    "display_name": "First Cell",
    "version": "1.0.0",
    "description": "One cell gathers food from the water until its energy reserve is full.",
    "depends_on": [],
    "default_extent_shape_id": "first_cell/pool_extent",
    "default_extent_params_json": "{\"extent_m\": 1.0}",
    "tag_prefixes": [
      {
        "prefix": "srd.player_character"
      }
    ]
  }
]'
sk --workspace meal --no-target write_rows --bundle first_cell --kind coordinate_kind_definitions \
  --rows '[{"coordinate_kind_id":"first_cell/local","encoding":"GraphLocal"}]'
sk --workspace meal --no-target write_rows --bundle first_cell --kind substrate_definitions \
  --rows '[{"substrate_id":"first_cell/water","coordinate_kind_id":"first_cell/local"}]'
sk --workspace meal --no-target write_rows --bundle first_cell --kind area_shape_definitions \
  --rows '[
  {
    "shape_id": "first_cell/pool_extent",
    "geometry": "Cube",
    "parameter_schema_json": "{\"extent_m\":\"f32\"}"
  }
]'
```

### Pool

```sh
sk --workspace meal --no-target write_rows --bundle first_cell --kind place_graphs \
  --rows '[
  {
    "place_graph_id": "first_cell/pool_graph",
    "display_name": "Still Water",
    "substrate_id": "first_cell/water",
    "anchor_node_id": "first_cell/pool_graph/pool"
  }
]'
sk --workspace meal --no-target write_rows --bundle first_cell --kind place_nodes \
  --rows '[
  {
    "node_id": "first_cell/pool_graph/pool",
    "local_id": "pool",
    "place_graph_id": "first_cell/pool_graph",
    "display_name": "Pool",
    "description": "A quiet pool holds a single cell. Food is always available in the water.",
    "substrate_id": "first_cell/water",
    "pos_x": 0,
    "pos_y": 0
  }
]'
```

### Energy

```sh
sk --workspace meal --no-target write_rows --bundle first_cell --kind object_state_definitions \
  --rows '[
  {
    "state_id": "first_cell/energy",
    "display_name": "Energy",
    "target_kind": "player",
    "default_visibility": "Public"
  }
]'
sk --workspace meal --no-target write_rows --bundle first_cell --kind object_state \
  --rows '[
  {
    "entity_key": "first_cell/cell",
    "state_id": "first_cell/energy",
    "source_template_id": "",
    "value_int": 0
  }
]'
```

### Self

```sh
sk --workspace meal --no-target write_rows --bundle first_cell --kind actor_capabilities \
  --rows '[{"actor_entity_key":"first_cell/cell","capability_id":"first_cell/feed","source":"manifest"}]'
sk --workspace meal --no-target write_rows --bundle first_cell --kind niche_definitions \
  --rows '[
  {
    "niche_id": "first_cell/self",
    "display_name": "Self",
    "description": "The acting cell supplies its own feeding target.",
    "provider": "actor"
  }
]'
```

### Meal gain

```sh
sk --workspace meal --no-target define_consequence --bundle first_cell --id feed/success \
  --description 'The cell absorbs food and gains one energy.' \
  --frame-writes '[{"ModifyResource":{"actor":"Actor","resource":"first_cell/energy","delta_source":"1"}}]'
```

### Feed offer

```sh
sk --workspace meal --no-target write_rows --bundle first_cell --kind outcome_templates \
  --rows '[
  {
    "outcome_template_id": "first_cell/feed/outcome",
    "display_name": "Feed Self",
    "manipulation_action_id": "first_cell/feed",
    "outcome_expression_source": "1 == 1"
  }
]'
sk --workspace meal --no-target write_rows --bundle first_cell --kind affordance_templates \
  --rows '[
  {
    "template_id": "first_cell/feed/affordance",
    "display_name": "Feed Self",
    "capability_id": "first_cell/feed",
    "niche_id": "first_cell/self",
    "outcome_template_id": "first_cell/feed/outcome",
    "predicate_source": "actor.has_capability(\u0027first_cell/feed\u0027) && actor.stat(\u0027first_cell/energy\u0027) < 1",
    "range_m": 0.0
  }
]'
```

### Shallow

```sh
sk --workspace shaded-shallow --target meal write_rows --bundle first_cell --kind place_nodes \
  --rows '[
  {
    "node_id": "first_cell/pool_graph/shaded_shallow",
    "local_id": "shaded_shallow",
    "place_graph_id": "first_cell/pool_graph",
    "display_name": "Shaded Shallow",
    "description": "A flat stone casts a cool shadow over the shallow water beside the pool.",
    "substrate_id": "first_cell/water",
    "pos_x": 1,
    "pos_y": 0
  }
]'
```

### Optional observer

To explore the [visitor definition](https://github.com/b4mad-technologies/sk-content/blob/569d0c4db3c00c78c501612bdf26908a2ff5ab26/packages/spellkave-adventure-first-cell/fixtures/visitor.toml) offline,
build a separate bundle with a role that grants no gameplay capabilities.
It has its own extent and no dependency on the Cell. Leave it in scratch.
Publishing a public view requires separate authority.

```sh
sk --workspace visitor --no-target define_bundle --bundle-id first_cell_observation \
  --author 'Spellkave contributors' --display-name 'First Cell observation' --version 1.0.0 \
  --description 'Optional public reader role for First Cell.' --depends-on '[]' \
  --default-extent-shape-id first_cell_observation/extent \
  --default-extent-params-json '{"extent_m": 1.0}'
sk --workspace visitor --no-target write_rows --bundle first_cell_observation \
  --kind area_shape_definitions \
  --rows '[
  {
    "shape_id": "first_cell_observation/extent",
    "geometry": "Cube",
    "parameter_schema_json": "{\"extent_m\":\"f32\"}"
  }
]'
sk --workspace visitor --no-target write_rows --bundle first_cell_observation \
  --kind role_definitions \
  --rows '[
  {
    "role_id": "first_cell_observation/visitor",
    "display_name": "First Life",
    "description": "Public observer with no gameplay capabilities.",
    "capability_ids": []
  }
]'
```

## Appendix: player commands

### Claim the Cell

```sh
sk --profile <player-profile> seat held
sk --profile <player-profile> seat list
```

If you already hold the Cell, skip the claim. Otherwise use the unclaimed
Cell's seat actor number from the list. If the claim result is unclear,
read held seats again before retrying.

```sh
sk --profile <player-profile> seat claim <seat-actor-id>
sk --profile <player-profile> seat held
```

After claiming, check `seat held` for a primary seat with a nonzero
**bodyId**. **Stop if the list is empty.** Ask the operator to check
your access before you continue. Use the body number from the held
seat. The seat number itself can be different.

Use `sk config path` to locate the config root. In the
[player profile](../../cli/configure.md#select-an-authenticated-world)
at `profiles/<player-profile>.toml`, set **in_world_self** under
**[identity]** to the quoted body number. Add that section if missing.
Leave the login and credential settings alone. For manual commands you
can also insert `--actor <body-id>` after the profile to select it explicitly.

### Feed once

```sh
sk --profile <player-profile> orient
sk --profile <player-profile> self_states --kind state --state-prefix first_cell/energy
sk --profile <player-profile> manipulate --action-id first_cell/feed --target self
sk --profile <player-profile> self_states --kind state --state-prefix first_cell/energy
```

### Ask for seconds

Expect the second action to fail. Check for a new failed evaluation
and energy still at one.

```sh
sk --profile <player-profile> manipulate --action-id first_cell/feed --target self
sk --profile <player-profile> self_states --kind evaluation
sk --profile <player-profile> self_states --kind state --state-prefix first_cell/energy
```
