---
title: "Quest XP grant"
summary: "When a quest terminal fires I need to grant a fixed XP reward to the present party (not the killer)."
kind: pattern
tags: [patterns, quest, xp, grant]
audience: author
---

# Quest XP grant

## Problem

When a quest terminal fires I need to grant a fixed XP reward to the present party (not the killer).

## Solution

An award act adds the dispatch quantity to one recipient's XP and sets a durable marker in the same consequence. The predicate refuses a repeat award. This example defines XP, marker, hero seeds and the finite award action; `actor.dispatch_arg_quantity` is a kernel dispatch fact.

The host must observe successful recipient receipts before settling the giver. A retry skips recipients whose markers are already set. This sequence is not one multi-recipient transaction. Define a distinct marker per quest and seed it on future companion blueprints as well. Select recipients by the policy you actually implement: co-location alone is not party membership.

## TOML example

This example defines its own vocabulary and has no content-bundle dependencies.

```toml
#:schema https://spellkave.dev/schema/world-manifest-1.0.0.json
schema_version = "1.0.0"

[[bundles]]
bundle_id = "quest"
display_name = "Quest"
author = "Spellkave docs"
description = "Self-contained example."
version = "1.0.0"
depends_on = []
tag_prefixes = [{ prefix = "quest" }]

[[resource_definitions]]
bundle_id = "quest"
resource_definition_id = "quest/xp"
display_name = "Xp"
value_kind = "int"
min_value = 0
max_value = 10000
initial_value = 0
recovery_rule = ""

[[resource_definitions]]
bundle_id = "quest"
resource_definition_id = "quest/awarded"
display_name = "Awarded"
value_kind = "int"
min_value = 0
max_value = 1
initial_value = 0
recovery_rule = ""

[[entity_definitions]]
bundle_id = "quest"
entity_def_id = "quest/hero"
display_name = "Hero"

[[entity_definition_initial_state]]
bundle_id = "quest"
entity_def_id = "quest/hero"
state_id = "quest/xp"
value_int = 0
value_bool = true

[[entity_definition_initial_state]]
bundle_id = "quest"
entity_def_id = "quest/hero"
state_id = "quest/awarded"
value_int = 0
value_bool = true

[[capability_definitions]]
bundle_id = "quest"
capability_id = "quest/award"
display_name = "Award"
actor_kind = "entity"
default_visibility = "Public"
description = "Example capability."

[[action_definitions]]
bundle_id = "quest"
action_id = "quest/award"
display_name = "Award"
required_capability = "quest/award"
on_success = "quest/reward"
self_eligible = false
self_only = false
resolution_mode = "Deterministic"

[[niche_definitions]]
bundle_id = "quest"
niche_id = "quest/award/niche"
display_name = "Award"
provider = "entity"
predicate_source = ""
description = "Example targets."

[[outcome_templates]]
bundle_id = "quest"
outcome_template_id = "quest/award/outcome"
manipulation_action_id = "quest/award"
display_name = "Award"

[[affordance_templates]]
bundle_id = "quest"
template_id = "quest/award/offer"
display_name = "Award"
capability_id = "quest/award"
niche_id = "quest/award/niche"
outcome_template_id = "quest/award/outcome"
predicate_source = "actor.has_capability('quest/award') && target.stat('quest/awarded') == 0"

[[consequence_templates]]
bundle_id = "quest"
template_id = "quest/reward"

[[consequence_frame_writes]]
template_id = "quest/reward"
ordinal = 0
frame_write = { ModifyResource = { actor = "TargetActor", resource = "quest/xp", delta_source = "actor.dispatch_arg_quantity" } }

[[consequence_frame_writes]]
template_id = "quest/reward"
ordinal = 1
frame_write = { ModifyResource = { actor = "TargetActor", resource = "quest/awarded", delta_source = "1" } }
```

The docs checks validate this complete manifest with the pinned validator.

## Related

[party-extent-grant](./party-extent-grant.md), [kill-xp-grant](./kill-xp-grant.md).
