---
title: "First Life, chapter 3: Food is a thing"
summary: "Place food particles and absorb two nearby flecks. Test an out of range bite and a full cell."
kind: tutorial
audience: [author, player]
tags: [first-life, food, particles, absorb, resource-bound, claim, out-of-range]
tutorial_id: food-particles
tutorial_requires: [sk, currents]
tutorial_check: sk tutorial check food-particles <author-profile>
---

# First Life, chapter 3: Food is a thing

## What you build

The [currents](currents.md) have carried food into both neighbouring places.
Your Cell is back at the Pool with one energy. Give it room for two more
meals and make each bite consume a particular fleck of food.

<a id="author-let-food-settle"></a>

## Build it

### 1. Make room for two more meals

Merge the currents into your **local** copy of the map. This command
updates the earlier files in the prior directory and leaves the hosted
world alone. Use a fresh workspace for particles.

```sh
sk --workspace currents --target prior apply_manifest_delta
mkdir particles
```

[Raise this Cell’s maximum to three](#larger-reserve).
Leave its stored energy at one. Feed Self still stops at one, so you'll
need a new way to fill the extra space.

### 2. Let the water carry food

[Build the drift table](#drift). The west result has weight one,
the east result weight two. A draw picks the landing coordinate. The five
placements below use the results of earlier draws. Set each landing
place explicitly so every reader gets the same route.
Build the table so you can change the odds for a future draw without changing the five landings you're about to place.

Define one kind of food and place five separate items. Check each landing
as you go. Gold, Green, Silver and Amber land in the shallow. Rust lands
at the vent.

```sh
sk --workspace particles --target prior define_entity_type --bundle first_cell --id particle \
  --display-name 'Food particle' --description 'A fleck of food caught in the current.'
```

```sh
sk --workspace particles --target prior place --bundle first_cell --as entity --kind item \
  --entity-def first_cell/particle --at first_cell/pool_graph/shaded_shallow \
  --entity-key first_cell/fleck_0 --name 'Gold fleck'
sk --workspace particles --target prior place --bundle first_cell --as entity --kind item \
  --entity-def first_cell/particle --at first_cell/pool_graph/shaded_shallow \
  --entity-key first_cell/fleck_1 --name 'Green fleck'
sk --workspace particles --target prior place --bundle first_cell --as entity --kind item \
  --entity-def first_cell/particle --at first_cell/pool_graph/warm_vent \
  --entity-key first_cell/fleck_2 --name 'Rust fleck'
sk --workspace particles --target prior place --bundle first_cell --as entity --kind item \
  --entity-def first_cell/particle --at first_cell/pool_graph/shaded_shallow \
  --entity-key first_cell/fleck_3 --name 'Silver fleck'
sk --workspace particles --target prior place --bundle first_cell --as entity --kind item \
  --entity-def first_cell/particle --at first_cell/pool_graph/shaded_shallow \
  --entity-key first_cell/fleck_4 --name 'Amber fleck'
```

### 3. Give each bite one owner

[Set up a single claim and its removal policy](#claim).
The claim lets one cell take a particle during a bite. Once the particle
is gone, another cell cannot eat it.

### 4. Teach the Cell to absorb

Define a new ability for a body that can enclose nearby food.

```sh
sk --workspace particles --target prior define_capability --bundle first_cell --id absorb \
  --actor-kind player --description 'Enclose a food particle and take in its energy.'
```

[Grant Absorb and describe the Food target](#food-target).
The particle supplies this opportunity. Unlike Feed Self, Absorb needs
another entity within reach.

[Make the selected fleck disappear and add one energy](#one-bite).
Then define the action. Its hunger check uses the Cell's own maximum,
so it can eat at one or two energy.

```sh
sk --workspace particles --target prior define_action --bundle first_cell --id absorb \
  --description 'Absorb one nearby food particle for one energy.' \
  --required-capability first_cell/absorb \
  --resolution-predicate-source "actor.has_capability('first_cell/absorb') && actor.stat('first_cell/energy') < actor.resource_max('first_cell/energy') && target.has_niche('first_cell/particle')" \
  --on-success first_cell/absorb/success
```

[Connect the outcome and the offer](#absorb-offer).
Check that the offer uses the same limit as the action. A warning about
a missing spatial attachment can appear here. Keep Food on the particle
so a place alone can never supply a bite.

### 5. Check and apply

The **awk** command saves only the new rows, leaving out the temporary
bundle header and its tag prefixes. Validate against your earlier files.

```sh
awk '/^\[\[/ {skip = /^\[\[bundles(\.|\])/} !skip' particles/manifest.toml >particles.toml
sk validate particles.toml --bundle --dep first-cell.toml --dep shaded-shallow.toml --dep currents.toml
sk delta inspect particles.toml --against first-cell.toml --against shaded-shallow.toml --against currents.toml
```

Look for 22 new rows and no fatal diagnostics. Compare them with the
[particles reference](https://github.com/b4mad-technologies/sk-content/blob/569d0c4db3c00c78c501612bdf26908a2ff5ab26/packages/spellkave-adventure-first-cell/fixtures/particles.toml). Check the values you set.
The tools can add default fields and reorder rows. Apply only this workspace.

```sh
sk --profile <author-profile> --workspace particles --live apply_manifest_delta
```

Wait for a successful apply before playing. If the result is unclear,
check the world before sending another copy. Reapplying placements can
bring eaten food back.

<a id="player-swim-closer-then-absorb"></a>

## Play it

Use [pi with an authenticated model](https://sdk.docs.spellkave.com/docs/guides/run-and-test/pi-roles#start-with-sk-agent)
and the player profile that controls the Cell.

```sh
sk agent player <player-profile>
```

Give the player this request, or follow the [player commands](#appendix-player-commands).

> At the Pool, check your energy. Is Gold fleck within reach? Swim east
> to Shaded Shallow. Absorb Gold fleck, then Green fleck. After each bite
> read your energy and look for the fleck you just ate. Stop there.

Gold is out of range at the Pool. If the player can't find a nearby
target by name, it stops before sending the action. In the shallow, look for energy to
rise from one to two, then three. Each bite should use up its target.

## Try what must fail

Silver is close enough, but the Cell has no room left. The hunger rule
should refuse the bite and leave Silver in the water.

> Try to absorb Silver fleck once. Check the result and read your energy.
> Look for Silver and Amber, then swim west to the Pool.

<a id="what-the-checks-prove"></a>

## What you learned

Feed Self draws from the water. Absorb takes a particular object. You
made that distinction by choosing a target, checking the Cell's own
limit and removing the fleck on success.

<a id="observer-read-the-reserve"></a>

Energy is public. To find out which flecks remain, look through the
Cell's eyes. In [Sensing](sensing.md) you'll let it discover food
without leaving the Pool.

## Appendix: author commands

### Larger reserve

```sh
sk --workspace particles --target prior write_rows --bundle first_cell --kind entity_resource_bound \
  --rows '[
  {
    "entity_key": "first_cell/cell",
    "resource_definition_id": "first_cell/energy",
    "min_value": 0,
    "max_value": 3
  }
]'
```

### Drift

```sh
sk --workspace particles --target prior write_rows --bundle first_cell --kind roll_tables \
  --rows '[
  {
    "roll_table_id": "first_cell/drift",
    "display_name": "Where the water carries food",
    "description": "The current pushes twice as much food east as west. The result is the landing place\u0027s x coordinate.",
    "result_kind": "int"
  }
]'
sk --workspace particles --target prior write_rows --bundle first_cell --kind roll_table_entries \
  --rows '[
  {
    "roll_table_id": "first_cell/drift",
    "roll_table_entry_id": "first_cell/drift:west",
    "authored_order": 1,
    "weight": 1,
    "result_ref": "-1"
  },
  {
    "roll_table_id": "first_cell/drift",
    "roll_table_entry_id": "first_cell/drift:east",
    "authored_order": 2,
    "weight": 2,
    "result_ref": "1"
  }
]'
```

### Claim

```sh
sk --workspace particles --target prior write_rows --bundle first_cell \
  --kind stacking_discipline_definitions \
  --rows '[
  {
    "discipline_id": "first_cell/single",
    "display_name": "Single instance",
    "expires_at_tick_outcome_source": "-1",
    "stack_count_outcome_source": "1"
  }
]'
sk --workspace particles --target prior write_rows --bundle first_cell \
  --kind condition_remove_policy_definitions \
  --rows '[
  {
    "policy_id": "first_cell/independent",
    "display_name": "Independent removal",
    "remove_predicate_source": "1 == 1"
  }
]'
sk --workspace particles --target prior write_rows --bundle first_cell --kind condition_definitions \
  --rows '[
  {
    "condition_definition_id": "first_cell/claimed",
    "display_name": "Claimed",
    "description": "A cell has laid claim to this particle.",
    "gate_predicate_source": "1 == 1",
    "stacking_rule": "first_cell/single",
    "remove_time_policy": "first_cell/independent",
    "claim_lock": true
  }
]'
```

### Food target

```sh
sk --workspace particles --target prior write_rows --bundle first_cell --kind actor_capabilities \
  --rows '[{"actor_entity_key":"first_cell/cell","capability_id":"first_cell/absorb","source":"manifest"}]'
sk --workspace particles --target prior write_rows --bundle first_cell --kind niche_definitions \
  --rows '[
  {
    "niche_id": "first_cell/particle",
    "display_name": "Food",
    "description": "A floating particle within reach.",
    "provider": "entity",
    "predicate_source": "target.has_niche(\u0027first_cell/particle\u0027)"
  }
]'
```

### One bite

```sh
sk --workspace particles --target prior write_rows --bundle first_cell --kind effect_definitions \
  --rows '[
  {
    "effect_def_id": "first_cell/dissolve",
    "primitives_csv": "Despawn",
    "parameters_schema_json": "{\"target_ref\":{\"kind\":\"binding\",\"id\":\"TargetEntity\"}}"
  }
]'
sk --workspace particles --target prior define_consequence --bundle first_cell --id absorb/success \
  --description 'The particle dissolves inside the cell.' --effect-ref first_cell/dissolve \
  --frame-writes '[{"ModifyResource":{"actor":"Actor","resource":"first_cell/energy","delta_source":"1"}}]'
```

### Absorb offer

```sh
sk --workspace particles --target prior write_rows --bundle first_cell --kind outcome_templates \
  --rows '[
  {
    "outcome_template_id": "first_cell/absorb/outcome",
    "display_name": "Absorb",
    "manipulation_action_id": "first_cell/absorb",
    "outcome_expression_source": "1 == 1"
  }
]'
sk --workspace particles --target prior write_rows --bundle first_cell --kind affordance_templates \
  --rows '[
  {
    "template_id": "first_cell/absorb/affordance",
    "display_name": "Absorb",
    "capability_id": "first_cell/absorb",
    "niche_id": "first_cell/particle",
    "outcome_template_id": "first_cell/absorb/outcome",
    "predicate_source": "actor.has_capability(\u0027first_cell/absorb\u0027) && actor.stat(\u0027first_cell/energy\u0027) < actor.resource_max(\u0027first_cell/energy\u0027) && target.has_niche(\u0027first_cell/particle\u0027)",
    "range_m": 0.0
  }
]'
```

## Appendix: player commands

Check the Pool, then swim to the food.

```sh
sk --profile <player-profile> scene
sk --profile <player-profile> self_states --kind state --state-prefix first_cell/energy
sk --profile <player-profile> move --target east
sk --profile <player-profile> scene
```

Take two bites. Read the reserve and the scene between them.

```sh
sk --profile <player-profile> manipulate --action-id first_cell/absorb --target "Gold fleck"
sk --profile <player-profile> self_states --kind state --state-prefix first_cell/energy
sk --profile <player-profile> scene
sk --profile <player-profile> manipulate --action-id first_cell/absorb --target "Green fleck"
sk --profile <player-profile> self_states --kind state --state-prefix first_cell/energy
sk --profile <player-profile> scene
```

Expect a refusal for Silver at three energy. Check the result before
returning to the Pool.

```sh
sk --profile <player-profile> manipulate --action-id first_cell/absorb --target "Silver fleck"
sk --profile <player-profile> self_states --kind state --state-prefix first_cell/energy
sk --profile <player-profile> scene
sk --profile <player-profile> move --target west
sk --profile <player-profile> scene
```
