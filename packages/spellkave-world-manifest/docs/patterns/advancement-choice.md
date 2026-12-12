---
title: "Advancement choice menus (choose-N metadata)"
summary: "I need a choose-N menu (fighting style, subclass, ASI-or-feat, expertise) that a DM dialogue can render without hardcoding the member list in TypeScript."
kind: pattern
tags: [patterns, advancement, choice]
audience: author
---

# Advancement choice menus (choose-N metadata)

## Problem

I need a choose-N menu (fighting style, subclass, ASI-or-feat, expertise) that a DM dialogue can render without hardcoding the member list in TypeScript.

## Solution

Define one metadata attachment per option member. A client regroups them by `choice_group` and renders a choose-N menu. The namespace, option wrappers and granted identities below are all defined in the same manifest.

Metadata is presentation only: selecting a member does not grant anything. Use authored actions for draft and confirmation. Attachments upsert on `(target_kind, target_ref, namespace, bundle_id)`, so give each menu its own option wrappers when it reuses a grant identity. A reader must resolve `grants_ref` as well as `target_ref`.

## TOML example

This example defines its own vocabulary and has no content-bundle dependencies.

```toml
#:schema https://spellkave.dev/schema/world-manifest-1.0.0.json
schema_version = "1.0.0"

[[bundles]]
bundle_id = "choice"
display_name = "Choice"
author = "Spellkave docs"
description = "Self-contained example."
version = "1.0.0"
depends_on = []
tag_prefixes = [{ prefix = "choice" }]

[[metadata_namespaces]]
bundle_id = "choice"
namespace = "choice.advancement"
audience = "public"

[[entity_definitions]]
bundle_id = "choice"
entity_def_id = "choice/archery"
display_name = "Archery"

[[entity_definitions]]
bundle_id = "choice"
entity_def_id = "choice/guard"
display_name = "Guard"

[[entity_definitions]]
bundle_id = "choice"
entity_def_id = "choice/option-archery"
display_name = "Option-Archery"

[[entity_definitions]]
bundle_id = "choice"
entity_def_id = "choice/option-guard"
display_name = "Option-Guard"

[[metadata_attachments]]
bundle_id = "choice"
namespace = "choice.advancement"
target_kind = "entity_definition"
target_ref = "choice/option-archery"
payload_json = "{\"choice_group\": \"choice/training\", \"choose_n\": 1, \"grants_ref\": \"choice/archery\", \"recommended\": \"choice/option-guard\"}"
source = "manifest"

[[metadata_attachments]]
bundle_id = "choice"
namespace = "choice.advancement"
target_kind = "entity_definition"
target_ref = "choice/option-guard"
payload_json = "{\"choice_group\": \"choice/training\", \"choose_n\": 1, \"grants_ref\": \"choice/guard\", \"recommended\": \"choice/option-guard\"}"
source = "manifest"
```

The docs checks validate this complete manifest with the pinned validator.

## Related

[tag-membership-menu](./tag-membership-menu.md), [dialog-choice-slots](./dialog-choice-slots.md), [draft-then-confirm-wizard](./draft-then-confirm-wizard.md).
