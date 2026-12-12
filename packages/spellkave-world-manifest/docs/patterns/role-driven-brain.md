---
title: "Role-driven brain (fight behavior selected by an instance tag)"
summary: "I have many enemies in many encounters and need each to fight sensibly (archers keep range, brutes charge, leaders hang back) without writing a bespoke seat per creature."
kind: pattern
tags: [patterns, role, driven, brain]
audience: author
---

# Role-driven brain (fight behavior selected by an instance tag)

## Problem

I have many enemies in many encounters and need each to fight sensibly (archers keep range, brutes charge, leaders hang back) without writing a bespoke seat per creature.

## Solution

A host selects an NPC brain from an authored instance tag. Here the host reads `roles.role.skirmisher` on the placed wolf and chooses mobile combat behavior. The manifest defines the tag, definition, state seed and placement; it does not install a brain.

The server contains no NPC decision loop. Supply a driver that reads this vocabulary explicitly. A custom role name will not select an existing application's brain unless that host is configured to understand it. Keep speech and parley as app-owned parameters and use instance tags for per-scene overrides.

## TOML example

This example defines its own vocabulary and has no content-bundle dependencies.

```toml
#:schema https://spellkave.dev/schema/world-manifest-1.0.0.json
schema_version = "1.0.0"

[[bundles]]
bundle_id = "roles"
display_name = "Roles"
author = "Spellkave docs"
description = "Self-contained example."
version = "1.0.0"
depends_on = []
tag_prefixes = [{ prefix = "roles", target_kind = "tag_value_definitions", natural_key_field = "tag" }]
default_extent_shape_id = "roles/area"
default_extent_params_json = "{\"ball_radius\":0}"

[[area_shape_definitions]]
bundle_id = "roles"
shape_id = "roles/area"
geometry = "NodeBall"
parameter_schema_json = "{\"ball_radius\":\"u32\"}"

[[coordinate_kind_definitions]]
bundle_id = "roles"
coordinate_kind_id = "roles/local"
encoding = "GraphLocal"

[[substrate_definitions]]
bundle_id = "roles"
substrate_id = "roles/floor"
coordinate_kind_id = "roles/local"

[[place_graphs]]
bundle_id = "roles"
place_graph_id = "roles/room"
display_name = "Room"
substrate_id = "roles/floor"

[[place_nodes]]
bundle_id = "roles"
node_id = "roles/room/center"
place_graph_id = "roles/room"
local_id = "center"
display_name = "Center"
substrate_id = "roles/floor"
pos_present = true
pos_x = 0
pos_y = 0

[[resource_definitions]]
bundle_id = "roles"
resource_definition_id = "roles/hp"
display_name = "Hp"
value_kind = "int"
min_value = 0
max_value = 100
initial_value = 22
recovery_rule = ""

[[entity_definitions]]
bundle_id = "roles"
entity_def_id = "roles/wolf"
display_name = "Wolf"

[[entity_definition_initial_state]]
bundle_id = "roles"
entity_def_id = "roles/wolf"
state_id = "roles/hp"
value_int = 22
value_bool = true

[[entities]]
bundle_id = "roles"
entity_key = "roles/wolf-1"
entity_def_id = "roles/wolf"
kind = "npc"
name = "Wolf-1"
place_node_id = "roles/room/center"

[[actors]]
bundle_id = "roles"
entity_key = "roles/wolf-1"
name = "Wolf-1"

[[entity_tag]]
bundle_id = "roles"
entity_key = "roles/wolf-1"
tag = "roles.role.skirmisher"
source = "manifest"

[[tag_value_definitions]]
bundle_id = "roles"
prefix = "roles"
tag = "roles.role.skirmisher"
description = "A host brain selector for mobile combat behavior."
```

The docs checks validate this complete manifest with the pinned validator.

## Related

[identity-tag-capability-grant](./identity-tag-capability-grant.md), [blueprint-instance-override](./blueprint-instance-override.md).
