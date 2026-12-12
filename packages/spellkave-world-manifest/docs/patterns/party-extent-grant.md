---
title: "Party-extent grant (addressability across graphs as a privilege)"
summary: "My DM (or a bonded item) must address a party member who is on ANOTHER place graph — the inn hearth to the tomb crypt — and a bigger `range_m` does not work."
kind: pattern
tags: [patterns, party, extent, grant]
audience: author
---

# Party-extent grant (addressability across graphs as a privilege)

## Problem

My DM (or a bonded item) must address a party member who is on ANOTHER place graph — the inn hearth to the tomb crypt — and a bigger `range_m` does not work.

## Solution

A range number cannot bridge incomparable place graphs. An explicit capability extent can admit party members independently of metric distance: `extent_kind_ref = "party"`, with `extent_ref` equal to the membership tag they carry. This example defines its guide, hero, communicate capability and membership tag.

The grant supplies addressability; author the communicate action and trace behavior separately. Directed speech remains anchored at the addressee's place. An actor body still needs a resolvable spatial location. Ordinary range-only telepaths keep same-graph range checks.

## TOML example

This example defines its own vocabulary and has no content-bundle dependencies.

```toml
#:schema https://spellkave.dev/schema/world-manifest-1.0.0.json
schema_version = "1.0.0"

[[bundles]]
bundle_id = "party"
display_name = "Party"
author = "Spellkave docs"
description = "Self-contained example."
version = "1.0.0"
depends_on = []
tag_prefixes = [{ prefix = "party" }]
default_extent_shape_id = "party/area"
default_extent_params_json = "{\"ball_radius\":0}"

[[area_shape_definitions]]
bundle_id = "party"
shape_id = "party/area"
geometry = "NodeBall"
parameter_schema_json = "{\"ball_radius\":\"u32\"}"

[[coordinate_kind_definitions]]
bundle_id = "party"
coordinate_kind_id = "party/local"
encoding = "GraphLocal"

[[substrate_definitions]]
bundle_id = "party"
substrate_id = "party/floor"
coordinate_kind_id = "party/local"

[[place_graphs]]
bundle_id = "party"
place_graph_id = "party/room"
display_name = "Room"
substrate_id = "party/floor"

[[place_nodes]]
bundle_id = "party"
node_id = "party/room/center"
place_graph_id = "party/room"
local_id = "center"
display_name = "Center"
substrate_id = "party/floor"
pos_present = true
pos_x = 0
pos_y = 0

[[entity_definitions]]
bundle_id = "party"
entity_def_id = "party/guide"
display_name = "Guide"

[[entity_definitions]]
bundle_id = "party"
entity_def_id = "party/hero"
display_name = "Hero"

[[entities]]
bundle_id = "party"
entity_key = "party/guide-1"
entity_def_id = "party/guide"
kind = "npc"
name = "Guide-1"
place_node_id = "party/room/center"

[[actors]]
bundle_id = "party"
entity_key = "party/guide-1"
name = "Guide-1"

[[entities]]
bundle_id = "party"
entity_key = "party/hero-1"
entity_def_id = "party/hero"
kind = "npc"
name = "Hero-1"
place_node_id = "party/room/center"

[[actors]]
bundle_id = "party"
entity_key = "party/hero-1"
name = "Hero-1"

[[capability_definitions]]
bundle_id = "party"
capability_id = "party/telepathy"
display_name = "Telepathy"
actor_kind = "entity"
default_visibility = "Public"
description = "Example capability."

[[entity_definition_tag]]
bundle_id = "party"
entity_def_id = "party/hero"
tag = "party.party.heroes"
source = "manifest"

[[actor_capabilities]]
bundle_id = "party"
actor_entity_key = "party/guide-1"
capability_id = "party/telepathy"
extent_kind_ref = "party"
extent_ref = "party.party.heroes"
source = "manifest"
```

The docs checks validate this complete manifest with the pinned validator.

## Related

[directed-speech-anchor](./directed-speech-anchor.md), [proactive-level-up](./proactive-level-up.md).
