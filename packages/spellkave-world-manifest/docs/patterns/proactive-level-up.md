---
title: "Proactive level-up watch"
summary: "When the hero crosses the next XP threshold, the DM should call them over and offer the level-up — the player should not have to poll their own sheet."
kind: pattern
tags: [patterns, proactive, level, up]
audience: author
---

# Proactive level-up watch

## Problem

When the hero crosses the next XP threshold, the DM should call them over and offer the level-up — the player should not have to poll their own sheet.

## Solution

A host watch can compare observed XP and level with an authored threshold and invite the hero to a level-up ceremony. The manifest below defines the party reach needed for that invitation; it does not implement a watch or grant levels. The host must explicitly read `watch.party.heroes` and dispatch the actions its world defines.

Author XP, level, draft homes, consent actions and a durable applied-level latch before running such a host. Open fixed drafting handles before offering consent; advance the latch only after successful sheet changes. A receipt proves an act, while process memory alone cannot prove completion across restarts. Co-locate the participants for consent and carry both through any ceremony movement.

## TOML example

This example defines its own vocabulary and has no content-bundle dependencies.

```toml
#:schema https://spellkave.dev/schema/world-manifest-1.0.0.json
schema_version = "1.0.0"

[[bundles]]
bundle_id = "watch"
display_name = "Watch"
author = "Spellkave docs"
description = "Self-contained example."
version = "1.0.0"
depends_on = []
tag_prefixes = [{ prefix = "watch" }]
default_extent_shape_id = "watch/area"
default_extent_params_json = "{\"ball_radius\":0}"

[[area_shape_definitions]]
bundle_id = "watch"
shape_id = "watch/area"
geometry = "NodeBall"
parameter_schema_json = "{\"ball_radius\":\"u32\"}"

[[coordinate_kind_definitions]]
bundle_id = "watch"
coordinate_kind_id = "watch/local"
encoding = "GraphLocal"

[[substrate_definitions]]
bundle_id = "watch"
substrate_id = "watch/floor"
coordinate_kind_id = "watch/local"

[[place_graphs]]
bundle_id = "watch"
place_graph_id = "watch/room"
display_name = "Room"
substrate_id = "watch/floor"

[[place_nodes]]
bundle_id = "watch"
node_id = "watch/room/center"
place_graph_id = "watch/room"
local_id = "center"
display_name = "Center"
substrate_id = "watch/floor"
pos_present = true
pos_x = 0
pos_y = 0

[[entity_definitions]]
bundle_id = "watch"
entity_def_id = "watch/guide"
display_name = "Guide"

[[entity_definitions]]
bundle_id = "watch"
entity_def_id = "watch/hero"
display_name = "Hero"

[[entities]]
bundle_id = "watch"
entity_key = "watch/guide-1"
entity_def_id = "watch/guide"
kind = "npc"
name = "Guide-1"
place_node_id = "watch/room/center"

[[actors]]
bundle_id = "watch"
entity_key = "watch/guide-1"
name = "Guide-1"

[[entities]]
bundle_id = "watch"
entity_key = "watch/hero-1"
entity_def_id = "watch/hero"
kind = "npc"
name = "Hero-1"
place_node_id = "watch/room/center"

[[actors]]
bundle_id = "watch"
entity_key = "watch/hero-1"
name = "Hero-1"

[[capability_definitions]]
bundle_id = "watch"
capability_id = "watch/telepathy"
display_name = "Telepathy"
actor_kind = "entity"
default_visibility = "Public"
description = "Example capability."

[[entity_definition_tag]]
bundle_id = "watch"
entity_def_id = "watch/hero"
tag = "watch.party.heroes"
source = "manifest"

[[actor_capabilities]]
bundle_id = "watch"
actor_entity_key = "watch/guide-1"
capability_id = "watch/telepathy"
extent_kind_ref = "party"
extent_ref = "watch.party.heroes"
source = "manifest"
```

The docs checks validate this complete manifest with the pinned validator.

## Related

[directed-speech-anchor](./directed-speech-anchor.md), [advancement-choice](./advancement-choice.md).
