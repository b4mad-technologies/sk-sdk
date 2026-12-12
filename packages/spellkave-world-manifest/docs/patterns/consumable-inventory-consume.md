---
title: "Consumable inventory consume"
summary: "A stackable inventory item (potion, scroll dose) must apply its own effect to the carrier and remove one unit from the stack when used, and must fail cleanly when the carrier does…"
kind: pattern
tags: [patterns, consumable, inventory, consume]
audience: author
---

# Consumable inventory consume

## Problem

A stackable inventory item (potion, scroll dose) must apply its own effect to
the carrier and remove one unit from the stack when used, and must fail
cleanly when the carrier does not hold it. A creature should see ONE "use a
consumable" action, with exactly the consumables it carries as targets — not
one verb per item that every creature sees whether or not it holds the item.

## Solution

Use one consume action whose shared consequence removes one TargetItem, with a template and outcome graph per consumable. The action frame runs first; the selected template's outcome expression then runs its graph in the same binding context. This manifest defines one tonic, its tag, the drinker's HP and capability, the shared removal, and the healing graph.

The entity-provided niche requires both the consumable tag and `target.owned`. The template selects the item definition and rechecks capability. Merely setting `on_consume_consequence_id` would expose a niche fact without applying the effect. Removing the last unit deletes the item entity. If the drink should spend a channel, define it and put `spends_channel` on the affordance template; this small example has no action economy.

Place a drinker actor and a tonic stack and stow the stack on that actor before play. An action targeting something else must use an ActorInventoryItem source instead of TargetItem. A possession gate that keeps the item uses `actor.has_item(...)`, not RemoveItem.

## TOML example

This example defines its own vocabulary and has no content-bundle dependencies.

<!-- snippet: consumable-inventory-consume -->
```toml
#:schema https://spellkave.dev/schema/world-manifest-1.0.0.json
schema_version = "1.0.0"

[[bundles]]
bundle_id = "sip"
display_name = "Sip"
author = "Spellkave docs"
description = "Self-contained example."
version = "1.0.0"
depends_on = []
tag_prefixes = [{ prefix = "sip" }]

[[resource_definitions]]
bundle_id = "sip"
resource_definition_id = "sip/hp"
display_name = "Hp"
value_kind = "int"
min_value = 0
max_value = 20
initial_value = 10
recovery_rule = ""

[[entity_definitions]]
bundle_id = "sip"
entity_def_id = "sip/drinker"
display_name = "Drinker"

[[entity_definition_initial_state]]
bundle_id = "sip"
entity_def_id = "sip/drinker"
state_id = "sip/hp"
value_int = 10
value_bool = true

[[entity_definitions]]
bundle_id = "sip"
entity_def_id = "sip/tonic"
display_name = "Tonic"
stackable = true

[[entity_definition_tag]]
bundle_id = "sip"
entity_def_id = "sip/tonic"
tag = "sip.consumable"
source = "manifest"

[[capability_definitions]]
bundle_id = "sip"
capability_id = "sip/consume"
display_name = "Consume"
actor_kind = "entity"
default_visibility = "Public"
description = "Example capability."

[[entity_definition_initial_capability]]
bundle_id = "sip"
entity_def_id = "sip/drinker"
capability_id = "sip/consume"

[[action_definitions]]
bundle_id = "sip"
action_id = "sip/consume"
display_name = "Consume"
required_capability = "sip/consume"
on_success = "sip/remove"
self_eligible = false
self_only = false
resolution_mode = "Deterministic"

[[niche_definitions]]
bundle_id = "sip"
niche_id = "sip/consume/niche"
display_name = "Consume"
provider = "entity"
predicate_source = "target.has_niche('sip.consumable') && target.owned"
description = "Example targets."

[[outcome_templates]]
bundle_id = "sip"
outcome_template_id = "sip/consume/outcome"
manipulation_action_id = "sip/consume"
display_name = "Consume"
outcome_expression_source = "invoke_outcome_graph('sip/heal')"

[[affordance_templates]]
bundle_id = "sip"
template_id = "sip/consume/offer"
display_name = "Consume"
capability_id = "sip/consume"
niche_id = "sip/consume/niche"
outcome_template_id = "sip/consume/outcome"
predicate_source = "actor.has_capability('sip/consume') && target.has_niche('sip/tonic')"

[[consequence_templates]]
bundle_id = "sip"
template_id = "sip/remove"

[[consequence_frame_writes]]
template_id = "sip/remove"
ordinal = 0
frame_write = { RemoveItem = { source = { TargetItem = {  } }, count = 1 } }

[[consequence_templates]]
bundle_id = "sip"
template_id = "sip/heal"

[[consequence_frame_writes]]
template_id = "sip/heal"
ordinal = 0
frame_write = { ModifyResource = { actor = "Actor", resource = "sip/hp", delta_source = "2d4 + 2" } }

[[outcome_templates]]
bundle_id = "sip"
outcome_template_id = "sip/heal/effect"
consequence_template_id = "sip/heal"
display_name = "Heal"

[[outcome_graphs]]
bundle_id = "sip"
outcome_graph_id = "sip/heal"
display_name = "Heal"
root_node_id = "effect"
max_depth = 1
max_draws = 8
max_nodes = 1

[[outcome_graph_nodes]]
outcome_graph_id = "sip/heal"
outcome_graph_node_id = "sip/heal/node"
node_id = "effect"
outcome_template_id = "sip/heal/effect"
authored_order = 0
terminal = true
```

The docs checks validate this complete manifest with the pinned validator.

## Related

[container-with-loot](./container-with-loot.md), [identity-tag-capability-grant](./identity-tag-capability-grant.md).
