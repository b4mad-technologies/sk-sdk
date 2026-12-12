---
title: "Item-sourced damage (weapon slot read by a shared attack)"
summary: "I need to give a weapon — manufactured or a monster's Bite/Slam — its own damage so ONE shared attack verb deals the right amount, without a bespoke action per weapon or per creat…"
kind: pattern
tags: [patterns, item, sourced, damage]
audience: author
---

# Item-sourced damage (weapon slot read by a shared attack)

## Problem

I need to give a weapon — manufactured or a monster's Bite/Slam — its own damage so ONE shared attack verb deals the right amount, without a bespoke action per weapon or per creature.

## Solution

An equipped item owns a positive damage magnitude in `entity_definition_item_dsl_source`. The shared attack reads that source through the same authored equipment slot as its offer gate and negates it once. Here the fighter definition seeds the blade, capability and HP; the strike action and consequence are defined beside them.

A natural weapon can use the same structure as a manufactured one. Keep to-hit and damage ability selection consistent. Missing, dangling or ambiguous slot occupancy produces no item facts; it does not fall back to carried items. A missing source fails closed with `MissingItemDslSource`. Route typed damage through an authored defense ladder when the rules require it; this small example has no resistance or critical-hit rules.

## TOML example

This example defines its own vocabulary and has no content-bundle dependencies.

```toml
#:schema https://spellkave.dev/schema/world-manifest-1.0.0.json
schema_version = "1.0.0"

[[bundles]]
bundle_id = "forge"
display_name = "Forge"
author = "Spellkave docs"
description = "Self-contained example."
version = "1.0.0"
depends_on = []
tag_prefixes = [{ prefix = "forge" }]

[[resource_definitions]]
bundle_id = "forge"
resource_definition_id = "forge/hp"
display_name = "Hp"
value_kind = "int"
min_value = 0
max_value = 100
initial_value = 20
recovery_rule = ""

[[entity_definitions]]
bundle_id = "forge"
entity_def_id = "forge/fighter"
display_name = "Fighter"

[[entity_definitions]]
bundle_id = "forge"
entity_def_id = "forge/blade"
display_name = "Blade"

[[entity_definition_tag]]
bundle_id = "forge"
entity_def_id = "forge/blade"
tag = "forge.weapon"
source = "manifest"

[[capability_definitions]]
bundle_id = "forge"
capability_id = "forge/attack"
display_name = "Attack"
actor_kind = "entity"
default_visibility = "Public"
description = "Example capability."

[[equipment_slot_definitions]]
bundle_id = "forge"
slot_id = "forge/hand"
label = "Main hand"

[[entity_definition_initial_equipment]]
bundle_id = "forge"
entity_def_id = "forge/fighter"
equipped_entity_def_id = "forge/blade"
slot_id = "forge/hand"

[[entity_definition_initial_capability]]
bundle_id = "forge"
entity_def_id = "forge/fighter"
capability_id = "forge/attack"

[[entity_definition_initial_state]]
bundle_id = "forge"
entity_def_id = "forge/fighter"
state_id = "forge/hp"
value_int = 20
value_bool = true

[[entity_definition_item_dsl_source]]
bundle_id = "forge"
entity_def_id = "forge/blade"
slot = "forge/damage"
source = "1d6 + 2"

[[action_definitions]]
bundle_id = "forge"
action_id = "forge/strike"
display_name = "Strike"
required_capability = "forge/attack"
on_success = "forge/hit"
self_eligible = false
self_only = false
resolution_mode = "Deterministic"

[[niche_definitions]]
bundle_id = "forge"
niche_id = "forge/strike/niche"
display_name = "Strike"
provider = "entity"
predicate_source = ""
description = "Example targets."

[[outcome_templates]]
bundle_id = "forge"
outcome_template_id = "forge/strike/outcome"
manipulation_action_id = "forge/strike"
display_name = "Strike"

[[affordance_templates]]
bundle_id = "forge"
template_id = "forge/strike/offer"
display_name = "Strike"
capability_id = "forge/attack"
niche_id = "forge/strike/niche"
outcome_template_id = "forge/strike/outcome"
predicate_source = "actor.has_capability('forge/attack') && actor.equipped_item('forge/hand').has_tag('forge.weapon')"

[[consequence_templates]]
bundle_id = "forge"
template_id = "forge/hit"

[[consequence_frame_writes]]
template_id = "forge/hit"
ordinal = 0
frame_write = { ModifyResource = { actor = "TargetActor", resource = "forge/hp", delta_source = "0 - max(0, actor.equipped_item('forge/hand').source('forge/damage'))" } }
```

The docs checks validate this complete manifest with the pinned validator.

## Related

[offer-vs-resolution-roll](./offer-vs-resolution-roll.md), [damage-type-routing](./damage-type-routing.md).
