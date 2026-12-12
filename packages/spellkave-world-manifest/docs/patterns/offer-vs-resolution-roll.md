---
title: "Offer vs resolution roll (the d20 lives in act-time resolution)"
summary: "I need an attack or check that can miss: where does the d20 go so the verb is always offered when it is attemptable, and only the act decides hit or miss?"
kind: pattern
tags: [patterns, offer, vs, resolution, roll]
audience: author
---

# Offer vs resolution roll (the d20 lives in act-time resolution)

## Problem

I need an attack or check that can miss: where does the d20 go so the verb is always offered when it is attemptable, and only the act decides hit or miss?

## Solution

Keep the die in act-time resolution. A die in an affordance predicate can turn a legal miss into `predicate_rejected`, so the miss consequence never runs. The offer below checks the attacker's capability; the action rolls against a seeded target defense and selects a defined hit or miss consequence. The empty miss consequence is deliberate.

This miniature rule is simply d20 + 3 against defense: it defines no automatic hit, automatic miss or critical threshold. Add those rules explicitly if your game needs them. Capability-based disclosure does not evaluate the full template predicate; act-time admission still checks it. Do not make a target's defense a precondition for offering an attempt.

## TOML example

This example defines its own vocabulary and has no content-bundle dependencies.

```toml
#:schema https://spellkave.dev/schema/world-manifest-1.0.0.json
schema_version = "1.0.0"

[[bundles]]
bundle_id = "roll"
display_name = "Roll"
author = "Spellkave docs"
description = "Self-contained example."
version = "1.0.0"
depends_on = []
tag_prefixes = [{ prefix = "roll" }]

[[resource_definitions]]
bundle_id = "roll"
resource_definition_id = "roll/defense"
display_name = "Defense"
value_kind = "int"
min_value = 0
max_value = 100
initial_value = 12
recovery_rule = ""

[[resource_definitions]]
bundle_id = "roll"
resource_definition_id = "roll/hp"
display_name = "Hp"
value_kind = "int"
min_value = 0
max_value = 100
initial_value = 20
recovery_rule = ""

[[entity_definitions]]
bundle_id = "roll"
entity_def_id = "roll/target"
display_name = "Target"

[[entity_definition_initial_state]]
bundle_id = "roll"
entity_def_id = "roll/target"
state_id = "roll/defense"
value_int = 12
value_bool = true

[[entity_definition_initial_state]]
bundle_id = "roll"
entity_def_id = "roll/target"
state_id = "roll/hp"
value_int = 20
value_bool = true

[[capability_definitions]]
bundle_id = "roll"
capability_id = "roll/strike"
display_name = "Strike"
actor_kind = "entity"
default_visibility = "Public"
description = "Example capability."

[[action_definitions]]
bundle_id = "roll"
action_id = "roll/strike"
display_name = "Strike"
required_capability = "roll/strike"
on_success = "roll/hit"
self_eligible = false
self_only = false
resolution_mode = "Stochastic"
on_failure = "roll/miss"
resolution_predicate_source = "d20 + 3 >= target.effective('roll/defense')"

[[niche_definitions]]
bundle_id = "roll"
niche_id = "roll/strike/niche"
display_name = "Strike"
provider = "entity"
predicate_source = ""
description = "Example targets."

[[outcome_templates]]
bundle_id = "roll"
outcome_template_id = "roll/strike/outcome"
manipulation_action_id = "roll/strike"
display_name = "Strike"

[[affordance_templates]]
bundle_id = "roll"
template_id = "roll/strike/offer"
display_name = "Strike"
capability_id = "roll/strike"
niche_id = "roll/strike/niche"
outcome_template_id = "roll/strike/outcome"
predicate_source = "actor.has_capability('roll/strike')"

[[consequence_templates]]
bundle_id = "roll"
template_id = "roll/hit"

[[consequence_templates]]
bundle_id = "roll"
template_id = "roll/miss"

[[consequence_frame_writes]]
template_id = "roll/hit"
ordinal = 0
frame_write = { ModifyResource = { actor = "TargetActor", resource = "roll/hp", delta_source = "-4" } }
```

The docs checks validate this complete manifest with the pinned validator.

## Related

[derived-value-mechanism](./derived-value-mechanism.md), [item-sourced-damage](./item-sourced-damage.md).
