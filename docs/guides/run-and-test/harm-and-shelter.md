---
title: "First Life, chapter 5: Harm and shelter"
summary: "Bask at Warm Vent, recover from being stunned and form a membrane to protect the Cell from harm."
kind: tutorial
audience: [author, player]
tags: [first-life, harm, shelter, bask, stunned, rest, membrane, integrity, protection]
tutorial_id: harm-and-shelter
tutorial_requires: [sk, sensing]
tutorial_check: sk tutorial check harm-and-shelter <author-profile>
---

# First Life, chapter 5: Harm and shelter

## What you build

The bubbles at Warm Vent mark a choice. The Cell can swim through
safely or stay to bask in the heat. Give that choice a cost, a way to
recover and a way to soften the next blow.

Continue [Sensing](sensing.md) at the Pool with three energy. Keep the
same Cell and its memories.

## Build it

### 1. Give the Cell a surface

Update your local copy with both parts of the last chapter. Start a
fresh workspace for the new rules.

```sh
sk --workspace sensing --target prior apply_manifest_delta
sk --workspace violet-fleck --target prior apply_manifest_delta
mkdir shelter
```

Define Integrity. A healthy cell starts at four and can fall to zero.

```sh
sk --workspace shelter --target prior define_resource --bundle first_cell --id integrity \
  --display-name Integrity --description 'Rest restores the surface of the cell.' --value-kind int \
  --min-value 0 --max-value 4 --initial-value 4 --recovery-rule persistent
```

[Make integrity and protection public](#surface).
Start integrity at four and base protection at zero. Keep energy unchanged.

### 2. Model a membrane and a stun

Make protection a number that a condition can modify.

```sh
sk --workspace shelter --target prior define_modifier_target --bundle first_cell \
  --target-id first_cell/protection --display-name Protection --shape Numeric
```

[Define the Membrane condition](#insulation). Its modifier adds one to
effective protection while the stored value stays zero. Use the same
single-instance and removal rules you made for a food claim.

Define Stunned. It temporarily takes away Feed and Absorb. Rest must
remain available even when integrity falls to zero.

```sh
sk --workspace shelter --target prior define_condition --bundle first_cell --id stunned \
  --display-name Stunned --gate-predicate-source '1 == 1' --stacking-rule first_cell/single \
  --remove-time-policy first_cell/independent \
  --suppresses-capability-while-active '["first_cell/feed","first_cell/absorb"]'
```

### 3. Choose where heat can reach

[Attach Exposure to Warm Vent and Shaded Shallow](#exposure).
Leave the Pool out. Swimming alone never triggers damage. The player
must choose Bask in exposed water.

Define the three abilities.

```sh
sk --workspace shelter --target prior define_capability --bundle first_cell --id bask \
  --actor-kind player \
  --description 'Drift into the heat at the vent or the light in the shallow. Exposure damages the cell and stuns it until it rests.'
sk --workspace shelter --target prior define_capability --bundle first_cell --id coat \
  --actor-kind player --display-name 'Form membrane' \
  --description 'Build a single insulating layer that prevents one point of damage per exposure.'
sk --workspace shelter --target prior define_capability --bundle first_cell --id rest \
  --actor-kind player --description 'Fold inward, repair the cell surface and recover from stun.'
```

Now [grant them to the Cell](#new-abilities).

### 4. Make each choice matter

Bask starts an exposure. Leave its success consequence empty because
the pulse handles both damage and stun. The pulse rolls one or two
points of damage, subtracts effective protection and stops at zero
damage. Even a fully absorbed pulse stuns the Cell.

```sh
sk --workspace shelter --target prior define_consequence --bundle first_cell --id bask/success \
  --description 'Drift into the heat at the vent or the light in the shallow. Exposure damages the cell and stuns it until it rests.'
```

[Write the pulse, coating and recovery consequences](#recovery).
Check the order of the recovery writes. Rest fills the gap between
current and maximum integrity, then removes Stunned. It leaves a
membrane in place.

Now define the actions. Bask targets a place. Form membrane and Rest
target the Cell. The coating rule requires zero effective protection.

```sh
sk --workspace shelter --target prior define_action --bundle first_cell --id bask \
  --description 'Drift into the heat at the vent or the light in the shallow. Exposure damages the cell and stuns it until it rests.' \
  --required-capability first_cell/bask \
  --resolution-predicate-source "actor.has_capability('first_cell/bask')" \
  --on-success first_cell/bask/success
sk --workspace shelter --target prior define_action --bundle first_cell --id coat \
  --display-name 'Form membrane' \
  --description 'Build a single insulating layer that prevents one point of damage per exposure.' \
  --required-capability first_cell/coat --self-eligible --self-only \
  --resolution-predicate-source "actor.has_capability('first_cell/coat') && actor.effective('first_cell/protection') == 0" \
  --on-success first_cell/coat/success
sk --workspace shelter --target prior define_action --bundle first_cell --id rest \
  --description 'Fold inward, repair the cell surface and recover from stun.' \
  --required-capability first_cell/rest --self-eligible --self-only \
  --resolution-predicate-source "actor.has_capability('first_cell/rest')" \
  --on-success first_cell/rest/success
```

[Connect all three offers to their outcomes](#action-outcomes).
Bask also calls a graph with one node, the pulse. The graph names its
root and the root names the graph, so [render both together](#pulse-graph)
before checking the whole addition.

### 5. Check and apply

The **awk** command saves the new rules without the temporary bundle
header. The **sed** command appends the two graph rows without a second
file header. Run the full validation before sending anything.

```sh
awk '/^\[\[/ {skip = /^\[\[bundles(\.|\])/} !skip' shelter/manifest.toml >shelter.toml
sed -n '/^\[\[/,$p' pulse.toml >>shelter.toml
sk validate shelter.toml --bundle --dep first-cell.toml --dep shaded-shallow.toml --dep currents.toml --dep particles.toml --dep sensing.toml --dep violet-fleck.toml
sk delta inspect shelter.toml --against first-cell.toml --against shaded-shallow.toml --against currents.toml --against particles.toml --against sensing.toml --against violet-fleck.toml
```

Expect 39 additions with no fatal diagnostics. Compare them with the
[shelter reference](https://github.com/b4mad-technologies/sk-content/blob/569d0c4db3c00c78c501612bdf26908a2ff5ab26/packages/spellkave-adventure-first-cell/fixtures/shelter.toml). Check for two initial state
values, three action grants and just one pulse. The workspace lacks
the graph you rendered separately. Use `--toml` to send the combined
file once so the graph arrives with the rules that use it.

```sh
sk --profile <author-profile> --live apply_manifest_delta --toml "$(cat shelter.toml)"
```

Wait for success. If delivery is uncertain, read back before retrying.
Sending the initial integrity again could undo an injury.

## Play it

Use [pi with an authenticated model](https://sdk.docs.spellkave.com/docs/guides/run-and-test/pi-roles#start-with-sk-agent)
and the player profile that controls the Cell.

```sh
sk agent player <player-profile>
```

Give the player this request, or follow the [player commands](#appendix-player-commands).

> Read energy, integrity, protection and conditions. Swim west to Warm
> Vent. Check integrity before you bask. Bask at Warm Vent once and
> tell me how much damage you took and what condition appeared. Stop.

Swimming should leave integrity at four. After basking, expect two or
three integrity and one Stunned condition. Energy should still be three.

## Try what must fail

Stunned suppresses Feed. The reserve is also full, so look for a
missing capability to tell which rule stopped the action.

> Try Feed Self once while stunned. Check the reason, integrity and
> energy. Rest, check your conditions and integrity, then form a membrane.

Rest should clear Stunned and restore four integrity. One membrane
raises effective protection to one. That should prevent a second coat
even though base protection still reads zero.

> Try to form another membrane. Check the refusal and count the
> membranes. Swim east to the Pool and read your final state.

## What you learned

Rest repairs damage. A membrane reduces future damage. Your Cell can
now feed, swim, find food and protect itself. It should finish at the
Pool with three energy, four integrity and one membrane.

What would change if you gave the Pool an Exposure attachment too?
Predict where the Cell could bask before you change the map.

## Appendix: author commands

### Surface

```sh
sk --workspace shelter --target prior write_rows --bundle first_cell --kind object_state_definitions \
  --rows '[
  {
    "state_id": "first_cell/integrity",
    "display_name": "Integrity",
    "target_kind": "player",
    "default_visibility": "Public"
  },
  {
    "state_id": "first_cell/protection",
    "display_name": "Protection",
    "target_kind": "player",
    "default_visibility": "Public"
  }
]'
sk --workspace shelter --target prior write_rows --bundle first_cell --kind object_state \
  --rows '[
  {
    "entity_key": "first_cell/cell",
    "state_id": "first_cell/integrity",
    "source_template_id": "",
    "value_int": 4
  },
  {
    "entity_key": "first_cell/cell",
    "state_id": "first_cell/protection",
    "source_template_id": "",
    "value_int": 0
  }
]'
```

### Insulation

```sh
sk --workspace shelter --target prior define_condition --bundle first_cell --id membrane \
  --display-name Membrane --gate-predicate-source '1 == 1' --stacking-rule first_cell/single \
  --remove-time-policy first_cell/independent --modifier-template-id first_cell/membrane/bonus \
  --modifiers '[
  {
    "id": "membrane/bonus",
    "display_name": "Insulation",
    "applies_to": "first_cell/protection",
    "delta_kind": "Plus",
    "modifier_expression_source": "let bonus = 1; bonus",
    "predicate_source": "1 == 1"
  }
]'
```

### Exposure

```sh
sk --workspace shelter --target prior define_niche --bundle first_cell --id exposure \
  --display-name 'Exposed water' \
  --description 'Heat wells up from the vent. Bands of light cross the shallow as the shadow shifts.' \
  --attachments '[{"node":"first_cell/pool_graph/warm_vent"},{"node":"first_cell/pool_graph/shaded_shallow"}]'
```

### New abilities

```sh
sk --workspace shelter --target prior write_rows --bundle first_cell --kind actor_capabilities \
  --rows '[
  {
    "actor_entity_key": "first_cell/cell",
    "capability_id": "first_cell/bask",
    "source": "manifest"
  },
  {
    "actor_entity_key": "first_cell/cell",
    "capability_id": "first_cell/coat",
    "source": "manifest"
  },
  {
    "actor_entity_key": "first_cell/cell",
    "capability_id": "first_cell/rest",
    "source": "manifest"
  }
]'
```

### Recovery

```sh
sk --workspace shelter --target prior define_consequence --bundle first_cell --id bask/harm \
  --description 'A pulse jolts the cell.' \
  --frame-writes '[
  {
    "ModifyResource": {
      "actor": "Actor",
      "resource": "first_cell/integrity",
      "delta_source": "-max(0, 1d2 - actor.effective(\u0027first_cell/protection\u0027))"
    }
  },
  {
    "ApplyStatus": {
      "condition_definition_id": "first_cell/stunned",
      "target_kind": "entity",
      "target_ref": "Actor"
    }
  }
]'
sk --workspace shelter --target prior define_consequence --bundle first_cell --id coat/success \
  --description 'Build a single insulating layer that prevents one point of damage per exposure.' \
  --frame-writes '[
  {
    "ApplyStatus": {
      "condition_definition_id": "first_cell/membrane",
      "target_kind": "entity",
      "target_ref": "Actor"
    }
  }
]'
sk --workspace shelter --target prior define_consequence --bundle first_cell --id rest/success \
  --description 'Fold inward, repair the cell surface and recover from stun.' \
  --frame-writes '[
  {
    "ModifyResource": {
      "actor": "Actor",
      "resource": "first_cell/integrity",
      "delta_source": "actor.resource_max(\u0027first_cell/integrity\u0027) - actor.stat(\u0027first_cell/integrity\u0027)"
    }
  },
  {
    "RemoveCondition": {
      "condition_definition_id": "first_cell/stunned",
      "target_kind": "entity",
      "target_ref": "Actor",
      "source_match": "Any"
    }
  }
]'
```

### Action outcomes

```sh
sk --workspace shelter --target prior write_rows --bundle first_cell --kind outcome_templates \
  --rows '[
  {
    "outcome_template_id": "first_cell/bask/outcome",
    "display_name": "Bask",
    "manipulation_action_id": "first_cell/bask",
    "outcome_expression_source": "invoke_outcome_graph(\u0027first_cell/bask/graph\u0027)"
  },
  {
    "outcome_template_id": "first_cell/coat/outcome",
    "display_name": "Form membrane",
    "manipulation_action_id": "first_cell/coat",
    "outcome_expression_source": "1 == 1"
  },
  {
    "outcome_template_id": "first_cell/rest/outcome",
    "display_name": "Rest",
    "manipulation_action_id": "first_cell/rest",
    "outcome_expression_source": "1 == 1"
  },
  {
    "outcome_template_id": "first_cell/bask/pulse",
    "display_name": "A pulse of heat or light",
    "outcome_bool": true,
    "consequence_template_id": "first_cell/bask/harm"
  }
]'
sk --workspace shelter --target prior write_rows --bundle first_cell --kind affordance_templates \
  --rows '[
  {
    "template_id": "first_cell/bask/affordance",
    "display_name": "Bask",
    "capability_id": "first_cell/bask",
    "niche_id": "first_cell/exposure",
    "outcome_template_id": "first_cell/bask/outcome",
    "predicate_source": "actor.has_capability(\u0027first_cell/bask\u0027)",
    "range_m": 0.0
  },
  {
    "template_id": "first_cell/coat/affordance",
    "display_name": "Form membrane",
    "capability_id": "first_cell/coat",
    "niche_id": "first_cell/self",
    "outcome_template_id": "first_cell/coat/outcome",
    "predicate_source": "actor.has_capability(\u0027first_cell/coat\u0027) && actor.effective(\u0027first_cell/protection\u0027) == 0",
    "range_m": 0.0
  },
  {
    "template_id": "first_cell/rest/affordance",
    "display_name": "Rest",
    "capability_id": "first_cell/rest",
    "niche_id": "first_cell/self",
    "outcome_template_id": "first_cell/rest/outcome",
    "predicate_source": "actor.has_capability(\u0027first_cell/rest\u0027)",
    "range_m": 0.0
  }
]'
```

### Pulse graph

The first command saves the graph and its only node as one input.
Render this fragment without its own validation because it refers to
the pulse outcome in the other file. Return to step 5 for validation.

```sh
cat >pulse.json <<'JSON'
{
  "schema_version": "1.0.0",
  "outcome_graphs": [
    {
      "bundle_id": "first_cell",
      "outcome_graph_id": "first_cell/bask/graph",
      "display_name": "Exposure",
      "root_node_id": "pulse",
      "max_depth": 1,
      "max_draws": 1,
      "max_nodes": 1
    }
  ],
  "outcome_graph_nodes": [
    {
      "outcome_graph_node_id": "first_cell/bask/graph/pulse",
      "outcome_graph_id": "first_cell/bask/graph",
      "node_id": "pulse",
      "terminal": true,
      "outcome_template_id": "first_cell/bask/pulse"
    }
  ]
}
JSON
sk render --input pulse.json --output pulse.toml --no-validate
```

## Appendix: player commands

Compare the state before and after basking. Look for base protection
under `first_cell/protection` in the state list.

```sh
sk --profile <player-profile> self_summary
sk --profile <player-profile> self_states --kind state
sk --profile <player-profile> move --target west
sk --profile <player-profile> self_states --kind state
sk --profile <player-profile> manipulate --action-id first_cell/bask --target "Warm Vent"
sk --profile <player-profile> self_summary
sk --profile <player-profile> self_states --kind state
```

Look for **capability_not_held** while stunned. Rest and check recovery
before forming the first membrane.

```sh
sk --profile <player-profile> manipulate --action-id first_cell/feed --target self
sk --profile <player-profile> self_summary
sk --profile <player-profile> self_states --kind state
sk --profile <player-profile> manipulate --action-id first_cell/rest --target self
sk --profile <player-profile> self_summary
sk --profile <player-profile> self_states --kind state
sk --profile <player-profile> manipulate --action-id first_cell/coat --target self
sk --profile <player-profile> self_summary
```

Look for **predicate_rejected** on the repeat and one membrane left.

```sh
sk --profile <player-profile> manipulate --action-id first_cell/coat --target self
sk --profile <player-profile> self_summary
sk --profile <player-profile> self_states --kind state
sk --profile <player-profile> move --target east
sk --profile <player-profile> scene
sk --profile <player-profile> self_summary
sk --profile <player-profile> self_states --kind state
```
