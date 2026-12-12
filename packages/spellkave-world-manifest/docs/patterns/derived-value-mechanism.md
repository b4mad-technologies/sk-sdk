---
title: "Derived value mechanism (macro vs baked stat vs effective vs literal)"
summary: "I have a number that is computed rather than stored (a proficiency bonus, an ability modifier, a DC) — which mechanism do I author it with, and where is each one illegal?"
kind: pattern
tags: [patterns, derived, value, mechanism]
audience: author
---

# Derived value mechanism (macro vs baked stat vs effective vs literal)

## Problem

I have a number that is computed rather than stored (a proficiency bonus, an ability modifier, a DC) — which mechanism do I author it with, and where is each one illegal?

## Solution

Choose the computation mechanism from the number's source. Use `effective(...)` over a seeded base for condition-adjusted values, a macro for live feeding facts, a baked stat for a per-entity constant, and a literal for a scene-owned difficulty. Item-owned reusable attacker math belongs in an item DSL source.

This manifest defines a strength resource, its fighter seed, a leaf macro and a blade source that calls it. Integer division truncates toward zero, so the modifier corrects negative odd remainders to floor. Macros cannot call other macros; compose at the call site. `stat` and `effective` fail closed when a fact is absent, while membership checks return false. Put membership before measurement in predicates over heterogeneous actors.

A reusable item source is not mutable derived state. Keep its positive magnitude and let the consuming damage write own the sign. `ModifyResource.delta_source` also accepts defined macros when the formula belongs to a non-item action.

## TOML example

This example defines its own vocabulary and has no content-bundle dependencies.

```toml
#:schema https://spellkave.dev/schema/world-manifest-1.0.0.json
schema_version = "1.0.0"

[[bundles]]
bundle_id = "stats"
display_name = "Stats"
author = "Spellkave docs"
description = "Self-contained example."
version = "1.0.0"
depends_on = []
tag_prefixes = [{ prefix = "stats" }]

[[resource_definitions]]
bundle_id = "stats"
resource_definition_id = "stats/strength"
display_name = "Strength"
value_kind = "int"
min_value = 0
max_value = 100
initial_value = 12
recovery_rule = ""

[[entity_definitions]]
bundle_id = "stats"
entity_def_id = "stats/fighter"
display_name = "Fighter"

[[entity_definition_initial_state]]
bundle_id = "stats"
entity_def_id = "stats/fighter"
state_id = "stats/strength"
value_int = 12
value_bool = true

[[entity_definitions]]
bundle_id = "stats"
entity_def_id = "stats/blade"
display_name = "Blade"

[[dsl_macro_definitions]]
bundle_id = "stats"
macro_id = "stats/modifier"
return_type = "Int"
parameters = [{ name = "score", value_type = "Int" }]
body_source = "(score - 10) / 2 + cond((score - 10) - ((score - 10) / 2) * 2 < 0, -1, 0)"

[[entity_definition_item_dsl_source]]
bundle_id = "stats"
entity_def_id = "stats/blade"
slot = "stats/damage"
source = "1d4 + macro('stats/modifier', actor.effective('stats/strength'))"
```

The docs checks validate this complete manifest with the pinned validator.

## Related

[item-sourced-damage](./item-sourced-damage.md), [computed-literal](./computed-literal.md).
