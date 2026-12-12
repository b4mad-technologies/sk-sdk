---
title: "Identity-tag capability grant"
summary: "Every creature should be able to walk, attack, dodge, rest and attempt checks — how do I grant that once instead of copying capability rows onto every definition, and when is a di…"
kind: pattern
tags: [patterns, identity, tag, capability, grant]
audience: author
---

# Identity-tag capability grant

## Problem

Every creature should be able to walk, attack, dodge, rest and attempt checks — how do I grant that once instead of copying capability rows onto every definition, and when is a direct grant still right?

## Solution

A stable identity tag can grant a stable set of attempts without copying capability rows onto every instance. Here `grant.creature` grants the two capabilities defined beside it. The tag is example vocabulary, with no built-in creature meaning.

A capability permits an attempt; predicates, resources, range and equipment still constrain the action. Keep proficiency and speech modality separate from membership. Reserve direct instance grants for a narrower source, and do not mirror tag-derived grants into initial-capability rows.

## TOML example

This example defines its own vocabulary and has no content-bundle dependencies.

```toml
#:schema https://spellkave.dev/schema/world-manifest-1.0.0.json
schema_version = "1.0.0"

[[bundles]]
bundle_id = "grant"
display_name = "Grant"
author = "Spellkave docs"
description = "Self-contained example."
version = "1.0.0"
depends_on = []
tag_prefixes = [{ prefix = "grant" }]

[[capability_definitions]]
bundle_id = "grant"
capability_id = "grant/walk"
display_name = "Walk"
actor_kind = "entity"
default_visibility = "Public"
description = "Example capability."

[[capability_definitions]]
bundle_id = "grant"
capability_id = "grant/dodge"
display_name = "Dodge"
actor_kind = "entity"
default_visibility = "Public"
description = "Example capability."

[[entity_definitions]]
bundle_id = "grant"
entity_def_id = "grant/creature"
display_name = "Creature"

[[entity_definition_tag]]
bundle_id = "grant"
entity_def_id = "grant/creature"
tag = "grant.creature"
source = "manifest"

[[tag_capability_grant]]
bundle_id = "grant"
tag = "grant.creature"
capability_id = "grant/walk"

[[tag_capability_grant]]
bundle_id = "grant"
tag = "grant.creature"
capability_id = "grant/dodge"
```

The docs checks validate this complete manifest with the pinned validator.

## Related

[blueprint-instance-override](./blueprint-instance-override.md), [tag-membership-menu](./tag-membership-menu.md).
