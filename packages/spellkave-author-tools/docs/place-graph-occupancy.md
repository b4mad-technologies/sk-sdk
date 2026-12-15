---
title: "Intent — place graph + occupancy (who is where)"
summary: "Two-call playbook: map_graph for the picture, entities fields=preferred for names by place_node_id."
kind: guide
tags: [intent, place-graph, map, occupancy, who-is-where, entities, map_graph, spatial, actors]
audience: author
---

# Intent — place graph + occupancy (who is where)

**Pull this doc when you need more than the tool guidelines** — gotchas,
optional third call, fixture quirks. The default path is already on the tools:

| Goal | Call |
|---|---|
| Picture + density badges + scale | `spellkave_map_graph` (`source` if needed) |
| Who sits on which node (workspace or local rows) | `spellkave_query` `{ kind: "entities", fields: "preferred" }` |
| Who sits on which node (connected world) | `spellkave_get` `{ kind: "entities" }` |

Then **group** entities by `place_node_id` and match to map places. That is
usually **two calls**. Do **not** N× detail each entity.

A live author target does not map `entities` through `spellkave_query`. That
live list reports `reader_unavailable`, rather than proving entities empty.
Use `source: "workspace"` to list scratch entities alone. Stored actor
principals have a separate supported query below; they do not prove location.
`spellkave_get`
lists the world's authored entities with `name` and `place_node_id` by default;
it needs `frontier.read_hidden`, `frontier.read_internal` or a publisher.
Owner status does not supply these scoped read grants. Exploration reports
unavailable or incomplete coverage when its reader cannot establish the view;
a grant inventory without its completeness projection is unavailable, rather
than a successful empty inventory. None of these responses prove that a stored
actor is absent or that a scene has been populated.

## Stored actors before a scene exists

Read `actors` to inspect principals currently inhabiting admitted authored
bodies, even when the caller has no scene positions:

```bash
sk --live --format json query --kind actors --source live --fields preferred
sk --live --format json query --kind actors --id demo/hero --source live --refs none
```

The corresponding MCP calls are `spellkave_query` with
`{ "kind": "actors", "source": "live", "fields": "preferred" }` and
`{ "kind": "actors", "id": "demo/hero", "source": "live", "refs": "none" }`.
The package path is the live author target's `readRows("actors")`, using the
caller's hydrated snapshot. It uses the existing neutral instance projection
over public actor/entity rows and the admitted authored mapping; it never uses
the publisher-only principal tool or a privileged fallback.

Require `actors` in `read_coverage.readable_kinds`. Then
`read_coverage.row_counts.actors` is the live inventory count: zero is proven
empty within this read surface, while an absent count is unavailable. A summary
may still report other kinds unavailable. Its `row_kinds` and a list's `items`
merge scratch rows, so use the reader count for stored evidence. A found detail
proves a stored key only when its `source` is `"live"`; a scratch row wins on a
collision and reports `"workspace"`. Use a fresh scratch workspace when you
need a live detail that is shadowed there.

The read requires one complete version-1 mapping marker, all required table
handles, and a unique admitted authored body for every observed principal. An
incomplete mapping, unmapped current body, missing entity, ambiguous alias, or
two principals sharing one body reports unavailable. It never silently drops a
partial join or exposes an unadmitted key. The same conditions apply to owner,
publisher and player snapshots; owner status adds no read grants. This remains
caller-scoped evidence, not an unrestricted world inventory.

`actor_id` names the principal and `current_body` the body entity; both are
decimal strings and can differ. The authored key follows the current body,
including after a body change. Counts and key lookup establish stored
principals only: they establish neither actor spatial position, scene delivery,
seat availability, identity binding nor player control. The `entities` query,
scoped exploration and `spellkave_get` keep their existing limits.

## Optional third call

Human place labels (`Proof Cell` vs raw node ids):

```
spellkave_query { kind: "place_nodes", fields: "preferred" }
```

Skip if node ids / map inventory already suffice.

## Prerequisites

- Authored/local: `author.target` on the
  manifest or directory you care about; pass `source: "local"` when you must
  force that source.
- For `sk` local registry calls, configure `author.dependencies.<bundle-id>` with
  `sk config set --project author.dependencies.<bundle-id> <manifest-path>` when
  dependencies live in separate packages (this repository's tracked
  `.spellkave/defaults.toml` already maps `srd` and `dm`, as the lowest layer).
  `query`, `map_graph` and `explore`
  resolve these mappings through the transitive dependency closure. Project paths
  are relative to the project root; global dependency paths are relative to the
  global config directory. An explicit `--fixtures-root` overrides the mappings
  for that call with a stderr warning. The real-CLI configure-once regression is
  `packages/spellkave-cli/behaviour/exploration/configured-world.feature`.
- Live world: connect first; `map_graph` with `source: "live"` when available,
  and `spellkave_get` for the entities.
- Empty map: configure a source — map_graph guidance text says how.

### Terminal font (UTF-8 / braille maps)

`spellkave_map_graph` emits **code points + optional ANSI color**. Glyph shape
is entirely the **terminal emulator font** (Ghostty / Pi host) — not something
the tool can embed.

**Operator prerequisite** for clean box-drawing and braille maps:

| Role | Font |
|---|---|
| Recommended (often already installed) | **JetBrainsMono Nerd Font Mono** |
| Strong alternative | **Cascadia Mono NF** / CaskaydiaCove Nerd Font |
| Coverage needed | Box Drawing `U+2500–U+257F`, Braille `U+2800–U+28FF`, block elements |

Ghostty example:

```ini
font-family = "JetBrainsMono Nerd Font Mono"
# optional fallback:
font-family = "Cascadia Mono NF"
```

Install (macOS):

```bash
brew install --cask font-jetbrains-mono-nerd-font
# and/or
brew install --cask font-caskaydia-cove-nerd-font
```

Check locally:

```bash
just map-font-check
```

Override the chrome hint string (does not change rendering):

```bash
export SPELLKAVE_MAP_FONT_HINT="JetBrainsMono Nerd Font Mono"
```

Without a Nerd Mono font, maps still print but junctions/braille may look
gappy or fall back to tofu. CI does not require a font.

## Spatial toolbox verbs (prep for content)

Beyond `author_place` + `map_graph`:

| Tool | Purpose |
|---|---|
| `spellkave_link_places` | Portal between two existing nodes (cross-graph OK; auto `substrate_crossing`) |
| `spellkave_attach_map_layer` | `[[map_layers]]` pointer + provenance; image stays under `SPELLKAVE_MAP_ASSETS_ROOT` / `FVTT_DATA_ROOT` |

`map_graph` overlays resolved `map_layers` when the asset file is on disk.
An existing absolute `asset_path` is used as is. Otherwise the file is looked
for in these folders, in order, each also with `asset_path` under `maps/`:

1. `SPELLKAVE_MAP_ASSETS_ROOT/<asset_module>/`
2. `SPELLKAVE_MAP_ASSETS_ROOT/`
3. a folder named `<asset_module>` at the top of the main git checkout of the
   current directory
4. `FVTT_DATA_ROOT/`, or without it a `foundry-data` folder in the same place
5. `<asset_module>/` inside the folder of step 4

`spellkave_attach_map_layer` reads a PNG's size from the same file. Missing
assets are skipped (CI-safe). details.backdrops_resolved / backdrops_skipped report counts.

An [operable-door pattern](../../spellkave-world-manifest/docs/patterns/operable-door.md) composes open/closed
and locked traversal with authored spatial states and edge gates; its live
player proof covers both endpoints. The `door` flag alone remains map
metadata. Secret-door discovery, real H3 encode, walls/LOS and JPG auto-trace
remain separate gaps.

## What each surface means

| Surface | Meaning |
|---|---|
| Map badge (blue number) | Count of `actor_spatial_locations` at that outdoor node |
| `entities` + `fields: preferred` | `name`, `place_node_id`, `kind`, `entity_def_id` per instance |
| Scale bar / chrome | Metric legend on the SVG (graph `metres_per_unit` → metres) |

Default `spellkave_query` lists stay **ids-only** (token bound). Always pass
`fields: "preferred"` (or an explicit column list) when you need columns.

## Do not

- Use `actors` for location — they have names, not `place_node_id`.
- Query `actor_spatial_locations` via `spellkave_query` — not a query kind today
  (map_graph still reads ASL internally for counts).
- Open SQL / `just sql` for occupancy on authored manifests.
- N× `kind=entities` + `id` when a preferred list would do.

## Fixture honesty

Some fixtures put **props** on the actor path so mechanics can target them
(e.g. a pressure plate as `kind: "npc"` + `actors` row so a save can read
`TargetActor` DC). Query and map will show them. When summarizing “people”,
filter by role/`kind`/entity_def if the user wants creatures only; the data is
not wrong — the fixture is mechanical.

## Related

- Spatial minimal cell: `spatial-minimal-cell`
- Tool parameters: `tool-reference` (`spellkave_map_graph`, `spellkave_query`)
- Metric embedding concept: package docs (graph `metres_per_unit`, not H3)
