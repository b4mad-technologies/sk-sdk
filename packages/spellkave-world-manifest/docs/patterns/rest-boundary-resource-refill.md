---
title: "Rest-boundary resource refill"
summary: "Class features and spell slots declare `recovery_rule` (`long_rest`, `short_rest_partial_long_rest_full`, …) but that field is **documentary** — the kernel never scans it. Complet…"
kind: pattern
tags: [patterns, rest, boundary, resource, refill]
audience: author
---

# Rest-boundary resource refill

## Problem

Class features and spell slots declare `recovery_rule` (`long_rest`,
`short_rest_partial_long_rest_full`, …) but that field is **documentary** —
the kernel never scans it. Completing a rest must actually restore HP, slots,
and feature uses.

## Solution

A `recovery_rule` label is documentary. `FireBoundary` refreshes the economy channels and affordance clocks wired to that boundary; it does not scan resource definitions. Append an explicit refill write for every recoverable pool.

The traveler below is born with HP and focus state. A local `camp.rests` tag grants its rest capability, and the action fires its authored boundary before refilling both pools. No player-seat tag is needed for this rule. For heterogeneous creatures, gate optional pools with capabilities before reading their state. A level-dependent maximum needs a defined macro or bound; the resource's safety ceiling may be too high.

## TOML example

This example defines its own vocabulary and has no content-bundle dependencies.

```toml
#:schema https://spellkave.dev/schema/world-manifest-1.0.0.json
schema_version = "1.0.0"

[[bundles]]
bundle_id = "camp"
display_name = "Camp"
author = "Spellkave docs"
description = "Self-contained example."
version = "1.0.0"
depends_on = []
tag_prefixes = [{ prefix = "camp" }]

[[resource_definitions]]
bundle_id = "camp"
resource_definition_id = "camp/hp"
display_name = "Hp"
value_kind = "int"
min_value = 0
max_value = 20
initial_value = 10
recovery_rule = ""

[[resource_definitions]]
bundle_id = "camp"
resource_definition_id = "camp/focus"
display_name = "Focus"
value_kind = "int"
min_value = 0
max_value = 3
initial_value = 1
recovery_rule = ""

[[entity_definitions]]
bundle_id = "camp"
entity_def_id = "camp/traveler"
display_name = "Traveler"

[[entity_definition_initial_state]]
bundle_id = "camp"
entity_def_id = "camp/traveler"
state_id = "camp/hp"
value_int = 10
value_bool = true

[[entity_definition_initial_state]]
bundle_id = "camp"
entity_def_id = "camp/traveler"
state_id = "camp/focus"
value_int = 1
value_bool = true

[[entity_definition_tag]]
bundle_id = "camp"
entity_def_id = "camp/traveler"
tag = "camp.rests"
source = "manifest"

[[capability_definitions]]
bundle_id = "camp"
capability_id = "camp/rest"
display_name = "Rest"
actor_kind = "entity"
default_visibility = "Public"
description = "Example capability."

[[tag_capability_grant]]
bundle_id = "camp"
tag = "camp.rests"
capability_id = "camp/rest"

[[boundary_definitions]]
bundle_id = "camp"
id = "camp/rest-end"
description = "Rest end"

[[action_definitions]]
bundle_id = "camp"
action_id = "camp/rest"
display_name = "Rest"
required_capability = "camp/rest"
on_success = "camp/refill"
self_eligible = true
self_only = true
resolution_mode = "Deterministic"

[[niche_definitions]]
bundle_id = "camp"
niche_id = "camp/rest/niche"
display_name = "Rest"
provider = "actor"
predicate_source = ""
description = "Example targets."

[[outcome_templates]]
bundle_id = "camp"
outcome_template_id = "camp/rest/outcome"
manipulation_action_id = "camp/rest"
display_name = "Rest"

[[affordance_templates]]
bundle_id = "camp"
template_id = "camp/rest/offer"
display_name = "Rest"
capability_id = "camp/rest"
niche_id = "camp/rest/niche"
outcome_template_id = "camp/rest/outcome"
predicate_source = "actor.has_capability('camp/rest')"

[[consequence_templates]]
bundle_id = "camp"
template_id = "camp/refill"

[[consequence_frame_writes]]
template_id = "camp/refill"
ordinal = 0
frame_write = { FireBoundary = { boundary_id = "camp/rest-end", scope = "Actor" } }

[[consequence_frame_writes]]
template_id = "camp/refill"
ordinal = 1
frame_write = { ModifyResource = { actor = "Actor", resource = "camp/hp", delta_source = "actor.resource_max('camp/hp') - actor.stat('camp/hp')" } }

[[consequence_frame_writes]]
template_id = "camp/refill"
ordinal = 2
frame_write = { ModifyResource = { actor = "Actor", resource = "camp/focus", delta_source = "actor.resource_max('camp/focus') - actor.stat('camp/focus')" } }
```

The docs checks validate this complete manifest with the pinned validator.

## Related

[actor-carried-feature-verb](./actor-carried-feature-verb.md), [derived-value-mechanism](./derived-value-mechanism.md).
