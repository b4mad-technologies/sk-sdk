---
title: "Modding onramp"
summary: "Understand AUTHOR and PLAYER tools and how they relate to world bundles and TOML."
kind: overview
tags: [bundle, seed, validate, manifest, author, player, tools, onramp]
audience: author
---

# Modding Spellkave — onramp

Start with [your first world](../../../docs/guides/run-and-test/first-world.md)
for setup through DM and player sessions. This overview explains what a world
bundle *is*, how **AUTHOR tools** change it, how **PLAYER tools** exercise it,
and where TOML fits underneath. For failure symptoms, query
Troubleshooting repairs (`sk docs --query "<error or DSL name>"`) — do not hunt
gotchas on this page.

Without a checkout, start with `sk docs find-an-authoring-pattern` or
`sk docs --query "<task>"`. `sk docs cli/workflows` supplies the installed CLI
loop; `sk docs personas/access` maps task lenses and access routes, and
`sk docs player/workflows` supplies the PLAYER-owned loop. A connector offering `spellkave_docs` accepts the same stable IDs through
its `doc` argument; help grants no world authority. Explicit
`hosted-authoring-guidance` describes pending role-based execution prerequisites.

## Start in an empty world

Publishing creates zero bundles and no authored spatial vocabulary. Open
[your first place with AUTHOR tools](first-place.md) for the minimum coordinate kind, substrate, shape,
elevation component, graph, walk policy, action and player. New bundle scaffolds
have `depends_on = []`; list only dependencies you deliberately provide.
The world's built-in kernel rows provide remove policies, stacking disciplines
and extent kinds, not a content bundle.

## What you are looking at

Spellkave content ships as a **bundle**: a directory (in-repo under a
package's `fixtures/`, e.g. `packages/spellkave-srd-cc/fixtures/` or
`packages/spellkave-adventure-<slug>/fixtures/`, or any local target) with a
top-level `manifest.toml` plus includes.
The file format is **TOML**. Each include holds `[[row_kind]]` tables whose
shapes come from the typed schema (`sk query --schema --kind <row_kind>`).

**TOML is the underlying model**, not the preferred typing UX:

- AUTHOR verbs write the same rows a hand-authored bundle would;
- `sk validate` / admission check that TOML;
- you read TOML when debugging verb output or editing fixtures.

Deep row/field reference: corpus id `manifest-format`.
Predicate/outcome expressions inside rows: `dsl-grammar`.

## Three command groups (`sk`)

| Group | Job | Connection |
|---|---|---|
| **AUTHOR tools** | Edit content — places, placed entities/actors, behaviors, rows | Offline (except the delta apply flush and `export`) |
| **PLAYER tools** | Perceive and act *as* one in-world actor | Always connected (session daemon) |
| **File commands** | `validate`, `lint`, `inspect`, `render`, … on a path | Local files |

Browse tools with `sk help`. Machine callers use `--format json`.

## AUTHOR path (write content)

Search includes all pages for your audience except planned and historical pages.
Verified pages win score ties; other hits carry their quality word (also shown by
`--meta`). The default index lists verified pages and directory/quality counts
for the rest. Use `sk docs --doc-paths patterns/` to list group members,
or search with `sk docs --query door`. MCP and Pi use the same tool behavior.

1. **Discover** — `sk docs` (verified pages and group counts) or
   `sk docs --query "<intent>"`. Prefer a small hit over a long guide.
2. **Check it already exists** before inventing a twin id, and check the
   pattern catalog (`sk docs patterns`) for a known shape.
3. **Write** with verbs (`sk place`, `sk define_*`,
   `sk author_place`, …) or,
   for the multi-call fireball walkthrough, open `getting-started-with-verbs`.
4. **Validate** — `sk validate` (the admission validator; the server also
   checks against definitions already in the world, so pass `--dep` for each
   dependency).
5. **Apply** when connected — flush the workspace delta
   (`spellkave_apply_manifest_delta` / live AUTHOR apply).

Schema without prose: `sk query --schema --kind <row_kind>`.

## PLAYER path (prove it live)

Content that only validates is not finished. Connect a session, then:

1. Perceive — `sk scene` / self summary / inventory.
2. Act — `sk move` (and reactions when offered).
3. Observe — did the world change the way the author intended?

PLAYER tools always need a resolvable connection (see the `sk` skill Part 2).
They are how you catch silent-at-seed and semantic mistakes validate cannot see.

## Definition seeds (one pointer)

Reusable creature/item **definitions** can seed HP, innate capabilities, and
starting conditions onto every placed instance. Worked example:
`definition-seed-statblock`. Concept detail lives with that example and
`manifest-format`, not here.

## Bundle layout and seed order (short)

Choose and apply your content explicitly. No rules, spatial vocabulary or
abilities arrive with publish. Use the first-place recipe for an independent
bundle; when reusing another bundle, name it in `depends_on` and apply it first.

```bash
# examples of local authoring checks
sk validate path/to/bundle/manifest.toml --bundle
sk lint path/to/bundle/manifest.toml --bundle --strict
sk inspect path/to/bundle/manifest.toml --bundle
```

## Where to go next

| Need | Corpus id / command |
|---|---|
| First playable place from nothing | `first-place` |
| A known shape for a mechanic | `patterns` (problem → pattern catalog) |
| AUTHOR verb deep-dive (fireball flow) | `getting-started-with-verbs` |
| Full verb parameter reference | `tool-reference` |
| TOML row/field reference | `manifest-format` |
| DSL operators | `dsl-grammar` |
| Worked examples | `sk docs` → Worked examples, or `spatial-minimal-cell` |
| Something broke | `sk docs --query "<symptom>"` (Troubleshooting / `repair`) |
| Shared agent process | `authoring-process` |
| One section of a long doc | `sk docs --doc <id> --section "<heading>"` |
| AUTHOR verb index | `sk docs tool-reference` |
| One AUTHOR verb | `sk docs tool-reference spellkave_define_session` |
| Force full tool-reference | `sk docs --doc tool-reference --full` |

Open any id with `sk docs <id>` (same as `spellkave_docs` `--doc`).
