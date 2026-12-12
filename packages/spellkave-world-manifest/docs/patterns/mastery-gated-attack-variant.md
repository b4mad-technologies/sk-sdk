---
title: "Mastery-gated attack variant (stricter sibling of a shared attack)"
summary: "I need an on-hit rider (Weapon Mastery Sap/Vex, Sneak Attack dice, …) that cannot live inside the shared melee/ranged success consequence, because the shared write either (a) rebo…"
kind: pattern
tags: [patterns, mastery, gated, attack, variant]
audience: author
---

# Mastery-gated attack variant (stricter sibling of a shared attack)

## Problem

I need an on-hit rider (Weapon Mastery Sap/Vex, Sneak Attack dice, …) that
cannot live inside the shared melee/ranged success consequence, because the
shared write either (a) rebounds Actor away from the attacker inside
`ForEachActorInRadius`, or (b) already hosts a multi-type damage ladder that
another rider would have to be threaded through.

## Solution

Use a dedicated sibling attack when a rider cannot be composed safely into a shared consequence. This example's precise blade tag admits one attack whose shallow consequence writes weapon damage and then a separate one-point rider. The item, tag, slot, capability and writes are all authored here.

This deterministic example isolates the gate and rider. For a rolled variant, copy the base attack's stochastic resolution and define its miss consequence as shown in [offer vs resolution roll](./offer-vs-resolution-roll.md). Keep attacker-only equipment gates outside radius loops, which rebind Actor to each occupant. A once-per-turn variant also needs an authored spent condition and boundary reset; the tag alone supplies no such rule.

## TOML example

This example defines its own vocabulary and has no content-bundle dependencies.

```toml
#:schema https://spellkave.dev/schema/world-manifest-1.0.0.json
schema_version = "1.0.0"

[[bundles]]
bundle_id = "variant"
display_name = "Variant"
author = "Spellkave docs"
description = "Self-contained example."
version = "1.0.0"
depends_on = []
tag_prefixes = [{ prefix = "variant" }]

[[resource_definitions]]
bundle_id = "variant"
resource_definition_id = "variant/hp"
display_name = "Hp"
value_kind = "int"
min_value = 0
max_value = 100
initial_value = 20
recovery_rule = ""

[[entity_definitions]]
bundle_id = "variant"
entity_def_id = "variant/fighter"
display_name = "Fighter"

[[entity_definitions]]
bundle_id = "variant"
entity_def_id = "variant/blade"
display_name = "Blade"

[[entity_definition_tag]]
bundle_id = "variant"
entity_def_id = "variant/blade"
tag = "variant.weapon"
source = "manifest"

[[capability_definitions]]
bundle_id = "variant"
capability_id = "variant/attack"
display_name = "Attack"
actor_kind = "entity"
default_visibility = "Public"
description = "Example capability."

[[equipment_slot_definitions]]
bundle_id = "variant"
slot_id = "variant/hand"
label = "Main hand"

[[entity_definition_initial_equipment]]
bundle_id = "variant"
entity_def_id = "variant/fighter"
equipped_entity_def_id = "variant/blade"
slot_id = "variant/hand"

[[entity_definition_initial_capability]]
bundle_id = "variant"
entity_def_id = "variant/fighter"
capability_id = "variant/attack"

[[entity_definition_initial_state]]
bundle_id = "variant"
entity_def_id = "variant/fighter"
state_id = "variant/hp"
value_int = 20
value_bool = true

[[entity_definition_item_dsl_source]]
bundle_id = "variant"
entity_def_id = "variant/blade"
slot = "variant/damage"
source = "1d6 + 2"

[[entity_definition_tag]]
bundle_id = "variant"
entity_def_id = "variant/blade"
tag = "variant.mastery.precise"
source = "manifest"

[[action_definitions]]
bundle_id = "variant"
action_id = "variant/strike"
display_name = "Strike"
required_capability = "variant/attack"
on_success = "variant/hit"
self_eligible = false
self_only = false
resolution_mode = "Deterministic"

[[niche_definitions]]
bundle_id = "variant"
niche_id = "variant/strike/niche"
display_name = "Strike"
provider = "entity"
predicate_source = ""
description = "Example targets."

[[outcome_templates]]
bundle_id = "variant"
outcome_template_id = "variant/strike/outcome"
manipulation_action_id = "variant/strike"
display_name = "Strike"

[[affordance_templates]]
bundle_id = "variant"
template_id = "variant/strike/offer"
display_name = "Strike"
capability_id = "variant/attack"
niche_id = "variant/strike/niche"
outcome_template_id = "variant/strike/outcome"
predicate_source = "actor.has_capability('variant/attack') && actor.equipped_item('variant/hand').has_tag('variant.mastery.precise')"

[[consequence_templates]]
bundle_id = "variant"
template_id = "variant/hit"

[[consequence_frame_writes]]
template_id = "variant/hit"
ordinal = 0
frame_write = { ModifyResource = { actor = "TargetActor", resource = "variant/hp", delta_source = "0 - max(0, actor.equipped_item('variant/hand').source('variant/damage'))" } }

[[consequence_frame_writes]]
template_id = "variant/hit"
ordinal = 1
frame_write = { ModifyResource = { actor = "TargetActor", resource = "variant/hp", delta_source = "-1" } }
```

The docs checks validate this complete manifest with the pinned validator.

## Related

[offer-vs-resolution-roll](./offer-vs-resolution-roll.md), [damage-type-routing](./damage-type-routing.md).
