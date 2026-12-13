---
title: "Tool contract compatibility"
summary: "Check tool and world-event contract compatibility against the merge base."
kind: guide
audience: [maintainer]
quality: unverified
tags: [contracts]
---

# Tool contract compatibility

`@spellkave/tool-contracts` has a compatibility gate. CI compares the current
tool contracts with the committed contract snapshot at the pull request's merge
base. It also compares the shared `world-event` and `act-player-result`
schemas. Each breaking change needs an acknowledgement in
`packages/spellkave-tool-contracts/src/tool-contracts.breaking-acknowledged.json`.
The acknowledgement must match that exact change.

## What counts as breaking

These changes are breaking:

- a tool or shared-schema variant is removed, or a tool leaves a role roster;
- the `executionMode` changes;
- a parameter is removed or newly required;
- a type changes, or an enum or union value is removed;
- a union changes shape;
- one of these JSON Schema constraints changes: pattern, format, minimum,
  maximum, exclusiveMinimum, exclusiveMaximum, minLength, maxLength, minItems,
  maxItems, multipleOf, uniqueItems or additionalProperties.

Description text is not part of the contract; the
[tool-text gate](tool-descriptions.md) governs it. Inside the compared schema
values, every `description` string is ignored, at any depth. Two things are
compared verbatim: a property named `description`, and instance data under the
keywords const, enum, default and examples. Editing the wording therefore never needs an
acknowledgement and never invalidates one. Other annotations, such as `title`
and `x-source`, are still compared where they occur in a compared value.

## Acknowledgement entries

An entry names the tool, the field, and the value before and after the change.
It also gives a reason and the time of acknowledgement. Description text is
left out of the stored values. A value of at most 256 bytes is stored as it is,
in `from` or `to`. A longer value is stored as `fromDigest` or `toDigest`. The
digest holds the SHA-256 of the value's canonical JSON, with keys sorted and
descriptions removed. It also holds a short summary, and the variant labels
when the value is a union:

```json
{
	"tool": "spellkave_define_behavior",
	"field": "parameters.properties.effect.anyOf",
	"toDigest": {
		"sha256": "…",
		"summary": "9-item array, 4357 bytes",
		"variants": ["primitive: \"ModifyResource\"", "primitive: \"Spawn\"", "…"]
	},
	"reason": "…",
	"acknowledgedAt": "…"
}
```

A digest is exactly as strict as the full value. Every change other than
description text produces a different digest and needs a new acknowledgement.

## Workflow

Run these commands from the repository root with `direnv exec .`:

```sh
# Refresh the snapshot. This fails on a breaking change against HEAD that has
# no acknowledgement yet.
pnpm --filter @spellkave/tool-contracts run capture-contracts
# Accept the change deliberately; commit the snapshot and the entries together.
pnpm --filter @spellkave/tool-contracts run capture-contracts -- --acknowledge-breaking --reason "<why this is safe>"
# The authoritative check, as CI runs it.
pnpm --filter @spellkave/tool-contracts run check-compat --base-commit "$(git merge-base HEAD origin/main)"
# Drop the entries this branch added that no longer match anything.
pnpm --filter @spellkave/tool-contracts run check-compat --base-commit "$(git merge-base HEAD origin/main)" --prune-stale
pnpm docs:generate
```

`capture-contracts` compares with the index or HEAD. It reports changes that
already have an acknowledgement, but they do not make it fail. `check-compat`
compares with the merge base. It fails for a base that is not a known commit.
When the commit exists but has no snapshot yet, it passes and says so.

## Stale entries

`check-compat` fails on an entry that this branch added if the entry matches
no breaking change against the merge base. Such entries are drafts that a later
edit in the same branch made obsolete, or changes that the base already
contains. `--prune-stale` removes them.

Entries that already exist at the merge base never count as stale. Once a pull
request merges, its entries no longer match anything against the next merge
base. Failing on them would make every later pull request edit the file. These
entries remain as history: the generated
[migration reference](../reference/migration.md) is built from them.
