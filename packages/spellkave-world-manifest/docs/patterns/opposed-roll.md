---
title: "Opposed roll (both sides roll, a tie goes to the defender)"
summary: "I need a contest where the actor and the target each roll and add their own value, and the higher total wins: how do I write both rolls in one resolution?"
kind: pattern
tags: [patterns, opposed, roll, contest, dice, tie]
audience: author
---

# Opposed roll (both sides roll, a tie goes to the defender)

## Problem

I need a contest where the actor and the target each roll and add their own value, and the higher total wins: how do I write both rolls in one resolution?

## Solution

Write both rolls in the action's `resolution_predicate_source`, with `resolution_mode = "Stochastic"`. Each dice term rolls on its own, left to right, so `1d20 + actor.effective('contest/might') > 1d20 + target.effective('contest/might')` gives the actor one die and the target another. The comparison decides ties: `>` gives a tie to the target, the defender; `>=` gives it to the actor. Say which one your rule means.

Keep the rolls out of the affordance predicate, as in [offer-vs-resolution-roll](./offer-vs-resolution-roll.md): the offer checks only that the attempt is possible, and the act decides who wins. Both outcomes are defined consequences, so the loser always feels the result.

First Life chapter 8 uses this for jostling between two cells: `1d6 + actor.stat('first_cell/energy') > 1d6 + target.stat('first_cell/energy')` ([scarcity.toml at d658633](https://github.com/b4mad-technologies/sk-content/blob/d658633bc2d5cf56ee64d8c94d2cb157a977569d/packages/spellkave-adventure-first-cell/fixtures/scarcity.toml#L60-L69)). With energy 3 against 1, the actor wins 26 of the 36 die pairs.

## TOML example

This example defines its own vocabulary and has no content-bundle dependencies.

```toml
#:schema https://spellkave.dev/schema/world-manifest-1.0.0.json
schema_version = "1.0.0"

[[bundles]]
bundle_id = "contest"
display_name = "Contest"
author = "Spellkave docs"
description = "Self-contained example."
version = "1.0.0"
depends_on = []
tag_prefixes = [{ prefix = "contest" }]

[[resource_definitions]]
bundle_id = "contest"
resource_definition_id = "contest/might"
display_name = "Might"
value_kind = "int"
min_value = 0
max_value = 10
initial_value = 2
recovery_rule = ""

[[resource_definitions]]
bundle_id = "contest"
resource_definition_id = "contest/footing"
display_name = "Footing"
value_kind = "int"
min_value = 0
max_value = 10
initial_value = 5
recovery_rule = ""

[[entity_definitions]]
bundle_id = "contest"
entity_def_id = "contest/rival"
display_name = "Rival"

[[entity_definition_initial_state]]
bundle_id = "contest"
entity_def_id = "contest/rival"
state_id = "contest/might"
value_int = 2
value_bool = true

[[entity_definition_initial_state]]
bundle_id = "contest"
entity_def_id = "contest/rival"
state_id = "contest/footing"
value_int = 5
value_bool = true

[[capability_definitions]]
bundle_id = "contest"
capability_id = "contest/shove"
display_name = "Shove"
actor_kind = "entity"
default_visibility = "Public"
description = "Example capability."

[[action_definitions]]
bundle_id = "contest"
action_id = "contest/shove"
display_name = "Shove"
required_capability = "contest/shove"
on_success = "contest/won"
on_failure = "contest/lost"
self_eligible = false
self_only = false
resolution_mode = "Stochastic"
resolution_predicate_source = "1d20 + actor.effective('contest/might') > 1d20 + target.effective('contest/might')"

[[niche_definitions]]
bundle_id = "contest"
niche_id = "contest/shove/niche"
display_name = "Shove"
provider = "entity"
predicate_source = ""
description = "Example targets."

[[outcome_templates]]
bundle_id = "contest"
outcome_template_id = "contest/shove/outcome"
manipulation_action_id = "contest/shove"
display_name = "Shove"

[[affordance_templates]]
bundle_id = "contest"
template_id = "contest/shove/offer"
display_name = "Shove"
capability_id = "contest/shove"
niche_id = "contest/shove/niche"
outcome_template_id = "contest/shove/outcome"
predicate_source = "actor.has_capability('contest/shove')"

[[consequence_templates]]
bundle_id = "contest"
template_id = "contest/won"

[[consequence_templates]]
bundle_id = "contest"
template_id = "contest/lost"

[[consequence_frame_writes]]
template_id = "contest/won"
ordinal = 0
frame_write = { ModifyResource = { actor = "TargetActor", resource = "contest/footing", delta_source = "-1" } }

[[consequence_frame_writes]]
template_id = "contest/lost"
ordinal = 0
frame_write = { ModifyResource = { actor = "Actor", resource = "contest/footing", delta_source = "-1" } }
```

The docs checks validate this complete manifest with the pinned validator.

## Proof

Choose the two dice with `sk eval`; the first face goes to the left die, the
actor's, the second to the target's:

```sh
sk eval "1d20 + actor.effective('contest/might') > 1d20 + target.effective('contest/might')" \
  --kind predicate --facts '{"actor":{"effective":{"contest/might":2}},"target":{"effective":{"contest/might":2}}}' \
  --dice 12,5
```

`--dice 12,5` gives `true` with two draws, `--dice 5,12` gives `false`, and
the tie `--dice 7,7` gives `false`: the target keeps its ground. A test of
this page evaluates all 400 die pairs.

## Related

[offer-vs-resolution-roll](./offer-vs-resolution-roll.md) (one roll against a fixed defense), [derived-value-mechanism](./derived-value-mechanism.md).
