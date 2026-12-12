---
title: "Multiattack as baked ordinals"
summary: "I need a creature to make several attacks in one action (Multiattack), or an action whose numbers the shared attack archetype cannot host (flat damage, ability math that does not …"
kind: pattern
tags: [patterns, multiattack, ordinals]
audience: author
---

# Multiattack as baked ordinals

## Problem

I need a creature to make several attacks in one action (Multiattack), or an action whose numbers the shared attack archetype cannot host (flat damage, ability math that does not match the creature's facts).

## Solution

One action can carry several ordered writes, each with its own attack and damage draw. The bear alone receives this example's multiattack capability from its definition. Both ordinals target the same actor; ordinal k+1 observes the result of ordinal k.

These baked rolls compare totals directly. They do not implement critical hits, natural-1 misses, resistance, immunity or vulnerability. Author those branches if required. If a trailing radius loop checks lethality, define its area and condition, test membership before reading HP, and remember that the loop's selected subject is Actor. Prefer a shared item-sourced attack when it already reproduces the intended numbers.

## TOML example

This example defines its own vocabulary and has no content-bundle dependencies.

```toml
#:schema https://spellkave.dev/schema/world-manifest-1.0.0.json
schema_version = "1.0.0"

[[bundles]]
bundle_id = "turns"
display_name = "Turns"
author = "Spellkave docs"
description = "Self-contained example."
version = "1.0.0"
depends_on = []
tag_prefixes = [{ prefix = "turns" }]

[[resource_definitions]]
bundle_id = "turns"
resource_definition_id = "turns/defense"
display_name = "Defense"
value_kind = "int"
min_value = 0
max_value = 100
initial_value = 12
recovery_rule = ""

[[resource_definitions]]
bundle_id = "turns"
resource_definition_id = "turns/hp"
display_name = "Hp"
value_kind = "int"
min_value = 0
max_value = 100
initial_value = 20
recovery_rule = ""

[[entity_definitions]]
bundle_id = "turns"
entity_def_id = "turns/bear"
display_name = "Bear"

[[entity_definition_initial_state]]
bundle_id = "turns"
entity_def_id = "turns/bear"
state_id = "turns/defense"
value_int = 12
value_bool = true

[[entity_definition_initial_state]]
bundle_id = "turns"
entity_def_id = "turns/bear"
state_id = "turns/hp"
value_int = 20
value_bool = true

[[capability_definitions]]
bundle_id = "turns"
capability_id = "turns/multiattack"
display_name = "Multiattack"
actor_kind = "entity"
default_visibility = "Public"
description = "Example capability."

[[entity_definition_initial_capability]]
bundle_id = "turns"
entity_def_id = "turns/bear"
capability_id = "turns/multiattack"

[[action_definitions]]
bundle_id = "turns"
action_id = "turns/multiattack"
display_name = "Multiattack"
required_capability = "turns/multiattack"
on_success = "turns/hit"
self_eligible = false
self_only = false
resolution_mode = "Deterministic"

[[niche_definitions]]
bundle_id = "turns"
niche_id = "turns/multiattack/niche"
display_name = "Multiattack"
provider = "entity"
predicate_source = ""
description = "Example targets."

[[outcome_templates]]
bundle_id = "turns"
outcome_template_id = "turns/multiattack/outcome"
manipulation_action_id = "turns/multiattack"
display_name = "Multiattack"

[[affordance_templates]]
bundle_id = "turns"
template_id = "turns/multiattack/offer"
display_name = "Multiattack"
capability_id = "turns/multiattack"
niche_id = "turns/multiattack/niche"
outcome_template_id = "turns/multiattack/outcome"
predicate_source = "actor.has_capability('turns/multiattack')"

[[consequence_templates]]
bundle_id = "turns"
template_id = "turns/hit"

[[consequence_frame_writes]]
template_id = "turns/hit"
ordinal = 0
frame_write = { ModifyResource = { actor = "TargetActor", resource = "turns/hp", delta_source = "let roll = d20; cond(roll + 4 >= target.effective('turns/defense'), 0 - max(0, 1d6 + 2), 0)" } }

[[consequence_frame_writes]]
template_id = "turns/hit"
ordinal = 1
frame_write = { ModifyResource = { actor = "TargetActor", resource = "turns/hp", delta_source = "let roll = d20; cond(roll + 4 >= target.effective('turns/defense'), 0 - max(0, 1d6 + 2), 0)" } }
```

The docs checks validate this complete manifest with the pinned validator.

## Related

[item-sourced-damage](./item-sourced-damage.md), [offer-vs-resolution-roll](./offer-vs-resolution-roll.md).
