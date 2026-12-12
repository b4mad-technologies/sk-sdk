---
title: "Cross-party capability gate"
summary: "A condition on one creature must open or close based on a capability held by someone else in the same roll — the attacker has Darkvision, the attacker has See Invisibility, the ta…"
kind: pattern
tags: [patterns, cross, party, capability, gate]
audience: author
---

# Cross-party capability gate

## Name

`cross-party-capability-gate` — My condition gate must read the OTHER party's capability

## Problem

A condition on one creature must open or close based on a capability held by
someone else in the same roll — the attacker has Darkvision, the attacker has
See Invisibility, the target still has a counter-sense. A gate that only sees
the bearer's own facts silently fails closed (`has_capability` → false).

## Forces

- Condition `gate_predicate_source` evaluates against the roll-bias fact pool,
  not the affordance-selection pool.
- That pool once carried distance only; capability facts were
  absent, so every `actor.has_capability(...)` in a gate was always false.
- A second `capability` table scan is forbidden — the gate pool must
  reuse `subject_capability_facts`.
- Actor and Target subjects both matter: In Darkness gates on the actor;
  Invisible gates on the attacker while the condition sits on the target.
- **The two subjects do not see the same capabilities.** `actor.has_capability`
  folds identity-tag, equipped-item and condition grants (and suppression);
  `target.has_capability` reads only the target's raw `capability` rows
  (the world API). A gate on a *target's* granted sense (e.g. See
  Invisibility from the condition) is therefore false. Keep counter-capability
  reads on the actor, as the shipped gates below do.

The remove policy and stacking discipline used below are authored rows in this
bundle. `spellkave_define_condition` still defaults `stacking_rule` to
`core/stacking/single` and `remove_time_policy` to
`core/remove_policy/independent_lifetime` when neither an explicit id nor the
matching inline definition is supplied. These are legacy ids that no bundle preloads. A world
without those rows needs explicit ids for its own definitions, as below, or
rows defined with exactly the default ids.

## Solution

1. **Kernel (already shipped):**
   `manipulation_spatial_gate_facts` populates `capabilities` via
   `subject_capability_facts(ctx, Some(actor_ref), Some(target_entity_ref))`.
   Every roll-bias seam goes through `roll_bias::resolve`.
2. **Content:** author the condition with a gate that names the counter-capability:
   - In Darkness on the actor:
     `gate_predicate_source = "actor.has_capability('srd/capability/darkvision') == false"`
     + actor-side `srd/attack_roll` Disadvantage.
   - Invisible on the target:
     `gate_predicate_source = "actor.has_capability('srd/capability/see_invisibility') == false"`
     + target-side `ResolutionCheck` Disadvantage (and a twin actor-side
     Advantage on `srd/attack_roll`).
3. **Counter-capability grant:** See Invisibility is a timed condition with
   `grants_capability_while_active = ["srd/capability/see_invisibility"]`
   ([condition-grant-and-suppression](./condition-grant-and-suppression.md)).
4. **Dark node entry:** apply In Darkness via
   `spatial_niche_attachment.on_entry_action_id` (idiom:
   [authored-dark-cave](../examples/authored-dark-cave.md)) — do not invent a
   place-level env-state fact for the roll-bias pool.

## TOML example

A standalone example of the Invisible gate. Define the targets explicitly before
using them. The IDs are ordinary authored vocabulary: `roll_axis`, rather than
the spelling of an ID, selects rolls against or by the bearer. Shared targets
can instead live in a bundle in the authoring bundle’s transitive `depends_on`
closure; a definition in an unrelated world bundle does not count.

```toml
#:schema https://spellkave.dev/schema/world-manifest-1.0.0.json
schema_version = "1.0.0"

[[bundles]]
bundle_id = "srd"
display_name = "Perception example"
author = "example"
version = "1.0.0"
depends_on = []

[[modifier_target_definitions]]
bundle_id = "srd"
target_id = "ResolutionCheck"
display_name = "Roll against bearer"
shape = "Numeric"
roll_axis = "Target"

[[modifier_target_definitions]]
bundle_id = "srd"
target_id = "srd/attack_roll"
display_name = "Attack roll"
shape = "Numeric"
# No roll_axis: selected by an action's matching resolution_scope.

[[capability_definitions]]
bundle_id = "srd"
capability_id = "srd/capability/see_invisibility"
display_name = "See Invisibility"
actor_kind = "character"
description = "Can see invisible creatures."

[[stacking_discipline_definitions]]
bundle_id = "srd"
discipline_id = "srd/stacking/single"
display_name = "Single instance"
stack_count_outcome_source = "1"
expires_at_tick_outcome_source = "-1"

[[condition_remove_policy_definitions]]
bundle_id = "srd"
policy_id = "srd/remove_policy/never"
display_name = "Never remove by policy"
remove_predicate_source = "false"

[[condition_definitions]]
bundle_id = "srd"
condition_definition_id = "srd/condition/invisible"
display_name = "Invisible"
stacking_rule = "srd/stacking/single"
remove_time_policy = "srd/remove_policy/never"
gate_predicate_source = "actor.has_capability('srd/capability/see_invisibility') == false"
modifier_template_id = "srd/condition/invisible/attack_disadvantage"

[[modifier_templates]]
bundle_id = "srd"
modifier_template_id = "srd/condition/invisible/attack_disadvantage"
display_name = "Invisible target disadvantage"
applies_to = "ResolutionCheck"
predicate_source = ""
modifier_expression_source = "let bonus = 0; bonus"
delta_kind = "Disadvantage"
```

With tools, first call `spellkave_define_modifier_target` with
`{bundle: "srd", target_id: "ResolutionCheck", display_name: "Roll against bearer",
shape: "Numeric", roll_axis: "Target"}`, then call `spellkave_define_condition`
with its modifier and explicit `stacking_rule` and `remove_time_policy` ids.
Define the two vocabulary rows first with `spellkave_write_rows`, or include
`stacking` and `remove_policy` objects carrying those ids in the condition call. A missing target refuses
before writing and names the explicit definition tool; no target is silently created.

The definition tool refuses a visible target ID owned by another bundle and
names that owner: add it to `depends_on` and reuse its definition, or pick
another ID. Offline checks see the workspace and loaded dependency manifests;
unrelated bundles in a live world are not visible offline. Apply checks visible
ownership again. Live replacement of an existing target ID across bundles is
not verified here.

## Proof

- Kernel unit test: `gate_predicate_reads_injected_actor_and_target_capability_facts`.
- Design: `packages/spellkave-srd-cc/docs/substrate-verdicts/perception-kernel-design.md`.
- Offline fixture pins on the generated perception-conditions rows.

## Related

[condition-grant-and-suppression](./condition-grant-and-suppression.md),
[before-filing-a-kernel-gap](./before-filing-a-kernel-gap.md),
[offer-vs-resolution-roll](./offer-vs-resolution-roll.md).

## Known misuse / anti-pattern

- Filing a kernel gap for "gates can't see the other party" without checking
  the subject capability and spatial gate fact populators first.
- Baking a place env-state into the roll-bias pool instead of ApplyStatus on
  entry (violates the five binding conditions in the design note).
- A second raw `.capability().entity_id()` scan outside the one populator.

## SRD features that use this

- In Darkness / Darkvision (species traits + Darkvision spell grant).
- Invisible / See Invisibility / (later) Truesight.
