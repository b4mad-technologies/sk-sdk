---
title: "Blueprint instance with overrides (scenario spawn from a catalog definition)"
summary: "My scenario needs an NPC or encounter that \"is a Commoner\" / \"is a Goblin\" / \"is three wolves at the bridge\" — how do I place it without re-typing the stat block, and how do I cha…"
kind: pattern
tags: [patterns, blueprint, instance, override]
audience: author
---

# Blueprint instance with overrides (scenario spawn from a catalog definition)

## Problem

My scenario needs an NPC or encounter that "is a Commoner" / "is a Goblin" / "is three wolves at the bridge" — how do I place it without re-typing the stat block, and how do I change one number or give one body a role?

## Solution

An instance points to a reusable definition and overrides only its changed facts. This example seeds the wolf definition with 22 HP, places one actor, overrides that instance to 3 HP and gives it an instance role tag. All referenced rows belong to `scout`.

Definition seed rows are birth-time defaults, not definition inheritance. A scenario using another bundle's blueprint must declare that dependency. Instance tags select scenario roles without changing every copy of the definition. Do not copy tag-derived capabilities onto each placement.

## TOML example

This example defines its own vocabulary and has no content-bundle dependencies.

```toml
#:schema https://spellkave.dev/schema/world-manifest-1.0.0.json
schema_version = "1.0.0"

[[bundles]]
bundle_id = "scout"
display_name = "Scout"
author = "Spellkave docs"
description = "Self-contained example."
version = "1.0.0"
depends_on = []
tag_prefixes = [{ prefix = "scout", target_kind = "tag_value_definitions", natural_key_field = "tag" }]
default_extent_shape_id = "scout/area"
default_extent_params_json = "{\"ball_radius\":0}"

[[area_shape_definitions]]
bundle_id = "scout"
shape_id = "scout/area"
geometry = "NodeBall"
parameter_schema_json = "{\"ball_radius\":\"u32\"}"

[[coordinate_kind_definitions]]
bundle_id = "scout"
coordinate_kind_id = "scout/local"
encoding = "GraphLocal"

[[substrate_definitions]]
bundle_id = "scout"
substrate_id = "scout/floor"
coordinate_kind_id = "scout/local"

[[place_graphs]]
bundle_id = "scout"
place_graph_id = "scout/room"
display_name = "Room"
substrate_id = "scout/floor"

[[place_nodes]]
bundle_id = "scout"
node_id = "scout/room/center"
place_graph_id = "scout/room"
local_id = "center"
display_name = "Center"
substrate_id = "scout/floor"
pos_present = true
pos_x = 0
pos_y = 0

[[resource_definitions]]
bundle_id = "scout"
resource_definition_id = "scout/hp"
display_name = "Hp"
value_kind = "int"
min_value = 0
max_value = 100
initial_value = 22
recovery_rule = ""

[[entity_definitions]]
bundle_id = "scout"
entity_def_id = "scout/wolf"
display_name = "Wolf"

[[entity_definition_initial_state]]
bundle_id = "scout"
entity_def_id = "scout/wolf"
state_id = "scout/hp"
value_int = 22
value_bool = true

[[entities]]
bundle_id = "scout"
entity_key = "scout/wolf-1"
entity_def_id = "scout/wolf"
kind = "npc"
name = "Wolf-1"
place_node_id = "scout/room/center"

[[actors]]
bundle_id = "scout"
entity_key = "scout/wolf-1"
name = "Wolf-1"

[[entity_tag]]
bundle_id = "scout"
entity_key = "scout/wolf-1"
tag = "scout.role.skirmisher"
source = "manifest"

[[tag_value_definitions]]
bundle_id = "scout"
prefix = "scout"
tag = "scout.role.skirmisher"
description = "A host brain selector for mobile combat behavior."

[[object_state]]
bundle_id = "scout"
entity_key = "scout/wolf-1"
state_id = "scout/hp"
value_int = 3
value_bool = true
source_template_id = "manifest"
```

The docs checks validate this complete manifest with the pinned validator.

## Related

[identity-tag-capability-grant](./identity-tag-capability-grant.md), [role-driven-brain](./role-driven-brain.md).
