---
title: "Container with loot"
summary: "A room needs a container (chest, cache, shelf) that visibly holds items a player can take, with no bespoke \"search\" or \"open\" action authored per adventure — reusing the SRD's own…"
kind: pattern
tags: [patterns, container, with, loot]
audience: author
---

# Container with loot

## Problem

A room needs a container (chest, cache, shelf) that visibly holds items a
player can take, with no bespoke "search" or "open" action authored per
adventure — reusing the world's shared generic pickup verb instead.

## Solution

Place the loot as real entities, then put it inside a real container. These rows define the chest, coin, room and loose containment relation. Leave `slot_id` and `direction` empty for loose carriage; a chest is not a machine socket.

Containment alone does not provide a Pick Up action. Define that action and its capability in your own rules bundle, with an entity-provided niche admitting item targets that are grounded or contained. Use `target.grounded || target.contained` alongside your item-tag test. No search action is needed on each chest once your world has such a shared pickup verb.

Through authoring tools, place both entities and call `spellkave_stow_item` with their keys. To give an item directly to an actor, supply `actor_entity_key` instead of `container_entity_key`. Do not mint a new reward item each time a player inspects the same chest.

## TOML example

This example defines its own vocabulary and has no content-bundle dependencies.

```toml
#:schema https://spellkave.dev/schema/world-manifest-1.0.0.json
schema_version = "1.0.0"

[[bundles]]
bundle_id = "pack"
display_name = "Pack"
author = "Spellkave docs"
description = "Self-contained example."
version = "1.0.0"
depends_on = []
tag_prefixes = [{ prefix = "pack" }]
default_extent_shape_id = "pack/area"
default_extent_params_json = "{\"ball_radius\":0}"

[[area_shape_definitions]]
bundle_id = "pack"
shape_id = "pack/area"
geometry = "NodeBall"
parameter_schema_json = "{\"ball_radius\":\"u32\"}"

[[coordinate_kind_definitions]]
bundle_id = "pack"
coordinate_kind_id = "pack/local"
encoding = "GraphLocal"

[[substrate_definitions]]
bundle_id = "pack"
substrate_id = "pack/floor"
coordinate_kind_id = "pack/local"

[[place_graphs]]
bundle_id = "pack"
place_graph_id = "pack/room"
display_name = "Room"
substrate_id = "pack/floor"

[[place_nodes]]
bundle_id = "pack"
node_id = "pack/room/center"
place_graph_id = "pack/room"
local_id = "center"
display_name = "Center"
substrate_id = "pack/floor"
pos_present = true
pos_x = 0
pos_y = 0

[[entity_definitions]]
bundle_id = "pack"
entity_def_id = "pack/chest"
display_name = "Chest"

[[entity_definitions]]
bundle_id = "pack"
entity_def_id = "pack/coin"
display_name = "Coin"

[[entity_definition_tag]]
bundle_id = "pack"
entity_def_id = "pack/coin"
tag = "pack.item"
source = "manifest"

[[entities]]
bundle_id = "pack"
entity_key = "pack/chest-1"
entity_def_id = "pack/chest"
kind = "item"
name = "Chest-1"
place_node_id = "pack/room/center"

[[entities]]
bundle_id = "pack"
entity_key = "pack/coin-1"
entity_def_id = "pack/coin"
kind = "item"
name = "Coin-1"
place_node_id = "pack/room/center"

[[entity_containment]]
entity_key = "pack/coin-1"
container_entity_key = "pack/chest-1"
```

The docs checks validate this complete manifest with the pinned validator.

The shared pickup niche can use this predicate fragment:

<!-- snippet: container-pickup-predicate -->
```toml
predicate_source = "target.has_niche('pack.item') && target.grounded || target.has_niche('pack.item') && target.contained"
```

## Related

[consumable-inventory-consume](./consumable-inventory-consume.md), [loot-table-drop](./loot-table-drop.md).
