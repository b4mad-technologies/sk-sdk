---
title: "NPC dialog choice slots"
summary: "I need an NPC conversation with a small fixed set of answers (a menu, a quest accept/decline, a wizard step) without free text silently committing world state and without one affo…"
kind: pattern
tags: [patterns, dialog, choice, slots]
audience: author
---

# NPC dialog choice slots

## Problem

I need an NPC conversation with a small fixed set of answers (a menu, a quest accept/decline, a wizard step) without free text silently committing world state and without one affordance per option.

## Solution

A small fixed Answer 1..N palette keeps dialog choices out of action labels. The NPC speaks the options; the host consumes the acted slot id. A slot can carry an optional spoken comment. Free text proposes a choice; confirmation belongs to an explicit admitted action.

This example defines one answer slot, a speaker definition with an open-count seed, a local talker tag and its own speech trace kind. A host must grant the answer capability to participants and attach its own prompt/occurrence admission before treating the slot as a closed-menu response. The generic slot shown here only inscribes speech; it does not commit a draft.

For a real wizard, author the fixed prompt and response handles, close them on confirm/discard, and rebuild any restart-sensitive draft from admitted history or durable state. The tag itself installs neither a dialog host nor a parser.

## TOML example

This example defines its own vocabulary and has no content-bundle dependencies.

```toml
#:schema https://spellkave.dev/schema/world-manifest-1.0.0.json
schema_version = "1.0.0"

[[bundles]]
bundle_id = "talk"
display_name = "Talk"
author = "Spellkave docs"
description = "Self-contained example."
version = "1.0.0"
depends_on = []
tag_prefixes = [{ prefix = "talk" }]

[[resource_definitions]]
bundle_id = "talk"
resource_definition_id = "talk/open"
display_name = "Open"
value_kind = "int"
min_value = 0
max_value = 1
initial_value = 1
recovery_rule = ""

[[entity_definitions]]
bundle_id = "talk"
entity_def_id = "talk/speaker"
display_name = "Speaker"

[[entity_definition_initial_state]]
bundle_id = "talk"
entity_def_id = "talk/speaker"
state_id = "talk/open"
value_int = 1
value_bool = true

[[entity_definition_tag]]
bundle_id = "talk"
entity_def_id = "talk/speaker"
tag = "talk.talker"
source = "manifest"

[[capability_definitions]]
bundle_id = "talk"
capability_id = "talk/answer"
display_name = "Answer"
actor_kind = "entity"
default_visibility = "Public"
description = "Example capability."

[[trace_kind_definitions]]
bundle_id = "talk"
kind_id = "talk/speech"
location_kinds = "place_node"
perceptible_for_ticks = 0
schema_json = "{\"text\":\"string\"}"

[[action_definitions]]
bundle_id = "talk"
action_id = "talk/answer"
display_name = "Answer"
required_capability = "talk/answer"
on_success = "talk/say"
self_eligible = false
self_only = false
resolution_mode = "Deterministic"

[[niche_definitions]]
bundle_id = "talk"
niche_id = "talk/answer/niche"
display_name = "Answer"
provider = "entity"
predicate_source = ""
description = "Example targets."

[[outcome_templates]]
bundle_id = "talk"
outcome_template_id = "talk/answer/outcome"
manipulation_action_id = "talk/answer"
display_name = "Answer"

[[affordance_templates]]
bundle_id = "talk"
template_id = "talk/answer/offer"
display_name = "Answer"
capability_id = "talk/answer"
niche_id = "talk/answer/niche"
outcome_template_id = "talk/answer/outcome"
predicate_source = "actor.has_capability('talk/answer') && target.has_tag('talk.talker') && target.stat('talk/open') >= 1"

[[consequence_templates]]
bundle_id = "talk"
template_id = "talk/say"

[[consequence_frame_writes]]
template_id = "talk/say"
ordinal = 0
frame_write = { Inscribe = { kind = "talk/speech", location_kind = "binding", location_ref = "ActorSpatialRef", carry_addressee = true, carry_dispatch_text = true, carry_occurrence = true, payload_json = "{\"text\":\"\",\"action_id\":\"talk/answer\"}" } }
```

The docs checks validate this complete manifest with the pinned validator.

## Related

[advancement-choice](./advancement-choice.md), [draft-then-confirm-wizard](./draft-then-confirm-wizard.md).
