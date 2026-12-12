---
title: "Tag-membership menu (derive lists from tags, tables from tag metadata)"
summary: "I need a list (all fighting styles, all wizard spells of level 1, every skill) for a menu or a filter, or a finite reference table (ability-score meaning bands, DC bands) for auth…"
kind: pattern
tags: [patterns, tag, membership, menu]
audience: author
---

# Tag-membership menu (derive lists from tags, tables from tag metadata)

## Problem

I need a list (all fighting styles, all wizard spells of level 1, every skill) for a menu or a filter, or a finite reference table (ability-score meaning bands, DC bands) for authors and DMs to read — without a hand-maintained list that chases the catalog.

## Solution

Derive a menu from authored tags rather than a second hand-maintained member list. A client filters `entity_definition_tag` for `menu.style`, resolves the matching definitions and uses their display names. This manifest defines both members and the tag description.

The tag is a classification read by the menu client; it grants no capability. Register every family in `tag_prefixes`. For a typed reference family, declare the target kind as well. A reference table with no executable consumer can live in the tag value's description; runtime gates still belong in predicates and world facts.

## TOML example

This example defines its own vocabulary and has no content-bundle dependencies.

```toml
#:schema https://spellkave.dev/schema/world-manifest-1.0.0.json
schema_version = "1.0.0"

[[bundles]]
bundle_id = "menu"
display_name = "Menu"
author = "Spellkave docs"
description = "Self-contained example."
version = "1.0.0"
depends_on = []
tag_prefixes = [{ prefix = "menu", target_kind = "tag_value_definitions", natural_key_field = "tag" }]

[[entity_definitions]]
bundle_id = "menu"
entity_def_id = "menu/archery"
display_name = "Archery"

[[entity_definitions]]
bundle_id = "menu"
entity_def_id = "menu/guard"
display_name = "Guard"

[[entity_definition_tag]]
bundle_id = "menu"
entity_def_id = "menu/archery"
tag = "menu.style"
source = "manifest"

[[entity_definition_tag]]
bundle_id = "menu"
entity_def_id = "menu/guard"
tag = "menu.style"
source = "manifest"

[[tag_value_definitions]]
bundle_id = "menu"
prefix = "menu"
tag = "menu.style"
description = "Options in the training menu; the client filters entity definitions by this tag."
```

The docs checks validate this complete manifest with the pinned validator.

## Related

[advancement-choice](./advancement-choice.md), [identity-tag-capability-grant](./identity-tag-capability-grant.md).
