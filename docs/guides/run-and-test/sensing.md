---
title: "First Life, chapter 4: Sensing"
summary: "Smell food one current away, follow a chemical trail and distinguish sensing memory from the current scene."
kind: tutorial
audience: [author, player]
tags: [first-life, smell, sensing, trail, memory, food]
tutorial_id: sensing
tutorial_requires: [sk, food-particles]
tutorial_check: sk tutorial check sensing <author-profile>
---

# First Life, chapter 4: Sensing

## What you build

A fleck moves under the flat stone. Can the Cell detect food there
without swimming over to look?

Continue [Food is a thing](food-particles.md) at the Pool with three
energy. You'll add a sense that reaches one current away, a trail left
by a swimmer and a new fleck for the Cell to discover.

## Build it

### 1. Give the Cell a sense

Add the particles to your local map so the author tools know their type.
This updates the prior directory only. Start two empty workspaces to
keep the new sense and the new food separate.

```sh
sk --workspace particles --target prior apply_manifest_delta
mkdir sensing violet-fleck
```

Define Smell. It lets the Cell sample the surrounding water.

```sh
sk --workspace sensing --target prior define_capability --bundle first_cell --id smell \
  --actor-kind player --description 'Sample the water for food in this place or one current away.'
```

[Give Smell to the Cell](#smell-grant). A capability on its own
doesn't tell the Cell what it can sense.

### 2. Put scent in the water

[Attach Scent to all three places](#scent). Use Local visibility for each
attachment. From the Pool, both neighbours are one current away.
From Warm Vent, the shallow lies beyond that reach.

[Define the smell outcome and its rule](#smell-rule).
The outcome asks for information. It leaves the swimmer in place.

### 3. Leave a trail

[Register a departure trace](#trail). When the Cell leaves a place,
it leaves a chemical trail there. A trail laid at tick zero can be newly
discovered at ticks zero and one. That window closes at tick two. These
chapters keep the clock still, so swimming back and forth won't age it.

### 4. Check the rules

The **awk** command saves only the new rows, leaving out the temporary
bundle header and its tag prefixes. Validate against your earlier files.

```sh
awk '/^\[\[/ {skip = /^\[\[bundles(\.|\])/} !skip' sensing/manifest.toml >sensing.toml
sk validate sensing.toml --bundle --dep first-cell.toml --dep shaded-shallow.toml --dep currents.toml --dep particles.toml
sk delta inspect sensing.toml --against first-cell.toml --against shaded-shallow.toml --against currents.toml --against particles.toml
```

Look for 9 new rows and no fatal diagnostics. Compare them with the
[sensing reference](https://github.com/b4mad-technologies/sk-content/blob/f790bd47942d428e37a820d0dbe68a94cc1ada67/packages/spellkave-adventure-first-cell/fixtures/sensing.toml). Compare the values you set, since
the tools can add default fields and reorder rows. Apply only this workspace.

```sh
sk --profile <author-profile> --workspace sensing --live apply_manifest_delta
```

Wait for success before adding the fleck. If the result is uncertain,
check which rules arrived before retrying.

### 5. Give the Cell something new to find

Place one Violet fleck in the shallow. The Cell visited that place before
this fleck existed, so its earlier memories cannot include it.

```sh
sk --workspace violet-fleck --target prior place --bundle first_cell --as entity --kind item \
  --entity-def first_cell/particle --at first_cell/pool_graph/shaded_shallow \
  --entity-key first_cell/violet_fleck --name 'Violet fleck' \
  --description 'A violet speck turns slowly in the eddy under the stone.'
```

The **awk** command saves only the new rows, leaving out the temporary
bundle header and its tag prefixes. Validate against your earlier files.

```sh
awk '/^\[\[/ {skip = /^\[\[bundles(\.|\])/} !skip' violet-fleck/manifest.toml >violet-fleck.toml
sk validate violet-fleck.toml --bundle --dep first-cell.toml --dep shaded-shallow.toml --dep currents.toml --dep particles.toml --dep sensing.toml
sk delta inspect violet-fleck.toml --against first-cell.toml --against shaded-shallow.toml --against currents.toml --against particles.toml --against sensing.toml
```

Look for one new row and no fatal diagnostics. Compare them with the
[violet-fleck reference](https://github.com/b4mad-technologies/sk-content/blob/f790bd47942d428e37a820d0dbe68a94cc1ada67/packages/spellkave-adventure-first-cell/fixtures/violet-fleck.toml). Compare the values you set, since
the tools can add default fields and reorder rows. Apply only this workspace.

```sh
sk --profile <author-profile> --workspace violet-fleck --live apply_manifest_delta
```

Check that the addition succeeded. Keep both new files.

## Play it

Use [pi with an authenticated model](https://sdk.docs.spellkave.com/docs/guides/run-and-test/pi-roles#start-with-sk-agent)
and the player profile that controls the Cell.

```sh
sk agent player <player-profile>
```

Give the player this request, or follow the [player commands](#appendix-player-commands).

> At the Pool, check what you can smell. Smell Shaded Shallow with
> Local visibility. Look for Violet fleck in what you learned. Check
> your position, then swim west to Warm Vent.

The Cell can learn about Violet while it stays at the Pool. Compare
what it remembers with what it sees at the vent. Smelling again may
give no new information once it knows about the food.

## Try what must fail

From the vent the shallow is two currents away. You should have no
local target called Shaded Shallow. Remembering a place doesn't extend
your reach.

> Try to smell Shaded Shallow from Warm Vent. Check where you are.
> Swim east to the Pool. Look for the trail you left when you swam west.

Back at the Pool, the name is in reach again. The scent rule allows
Local visibility only. Expect the world to refuse a hidden query.

> Smell Shaded Shallow with Hidden visibility. Check the refusal, then
> repeat with Local visibility. Stay at the Pool.

## What you learned

A scene describes the Cell's surroundings. A memory can outlast the
visit. A trail belongs to the place the swimmer left, where another
swimmer might discover it before the discovery window closes.

Keep your three energy for [Harm and shelter](harm-and-shelter.md).

## Appendix: author commands

### Smell grant

```sh
sk --workspace sensing --target prior write_rows --bundle first_cell --kind actor_capabilities \
  --rows '[{"actor_entity_key":"first_cell/cell","capability_id":"first_cell/smell","source":"manifest"}]'
```

### Scent

```sh
sk --workspace sensing --target prior define_niche --bundle first_cell --id scent \
  --display-name Scent --description 'Dissolved molecules carried through the water.' \
  --attachments '[
  {
    "node": "first_cell/pool_graph/pool",
    "visibility": "Local"
  },
  {
    "node": "first_cell/pool_graph/shaded_shallow",
    "visibility": "Local"
  },
  {
    "node": "first_cell/pool_graph/warm_vent",
    "visibility": "Local"
  }
]'
```

### Smell rule

```sh
sk --workspace sensing --target prior write_rows --bundle first_cell --kind outcome_templates \
  --rows '[
  {
    "outcome_template_id": "first_cell/smell/outcome",
    "display_name": "Smell",
    "sense_query_kind": "smell",
    "sense_visibility": "local",
    "discovery_validated": true,
    "outcome_bool": true
  }
]'
sk --workspace sensing --target prior write_rows --bundle first_cell --kind affordance_templates \
  --rows '[
  {
    "template_id": "first_cell/smell/affordance",
    "display_name": "Smell",
    "capability_id": "first_cell/smell",
    "niche_id": "first_cell/scent",
    "outcome_template_id": "first_cell/smell/outcome",
    "predicate_source": "actor.has_capability(\u0027first_cell/smell\u0027)",
    "range_m": 0.0
  }
]'
```

### Trail

```sh
sk --workspace sensing --target prior write_rows --bundle first_cell --kind trace_kind_definitions \
  --rows '[
  {
    "kind_id": "first_cell/trail",
    "description": "As the cell swims away, a ribbon of dissolved chemicals hangs in the water.",
    "kernel_role": "Departure",
    "location_kinds": "place_node",
    "perceptible_for_ticks": 2
  }
]'
```

## Appendix: player commands

Compare the scene with your new knowledge before leaving the Pool.

```sh
sk --profile <player-profile> sense_context
sk --profile <player-profile> sense --query-kind smell --visibility Local --target "Shaded Shallow"
sk --profile <player-profile> orient
sk --profile <player-profile> scene
sk --profile <player-profile> move --target west
sk --profile <player-profile> scene
```

At the vent expect no matching nearby target. Swim back and check for
your departure trail.

```sh
sk --profile <player-profile> sense --query-kind smell --visibility Local --target "Shaded Shallow"
sk --profile <player-profile> scene
sk --profile <player-profile> move --target east
sk --profile <player-profile> traces --kind first_cell/trail
```

At the Pool, try Hidden and expect a refusal. Repeat with Local.

```sh
sk --profile <player-profile> sense --query-kind smell --visibility Hidden --target "Shaded Shallow"
sk --profile <player-profile> sense --query-kind smell --visibility Local --target "Shaded Shallow"
sk --profile <player-profile> orient
sk --profile <player-profile> self_states --kind state --state-prefix first_cell/energy
```
