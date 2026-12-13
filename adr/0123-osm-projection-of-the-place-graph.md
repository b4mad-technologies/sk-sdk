---
title: "ADR-0123: OSM Projection of the Place Graph"
summary: "Project the place graph into shared OSM geometry for map consumers."
kind: decision
audience: [developer]
quality: unverified
tags: [architecture]
---

# ADR-0123: OSM Projection of the Place Graph

**Status:** Active
**Date:** 2026-08-22
**Author:** Marcel Hild + sk-maps lead session (epic sk-adr8, bead sk-adr8.12)
**Amends:** ADR-0029
**GitHub Issue:** tracked as bead `sk-adr8.12` (epic `sk-adr8`); PR #2432 branch `sk-maps`
**Moved from:** sk-server ADR-0123 on 2026-11-29

## Context

Spellkave's spatial substrate is a topological place graph with an optional
metric layer (ADR-0012, ADR-0017, ADR-0029): `place_graph_definition`,
`place_node`, `place_edge`, and `map_layer` rows. Every map renderer so far
(the companion-agent SVG engine, the `@spellkave/map-view` Svelte widget,
`spellkave_map`) re-implements "how do I draw this" from those rows.

The 2026-08-22 direction (Marcel, epic `sk-adr8`): the world map becomes its
own application on maps.spellkave.com with a Google-Maps feel, built on the
OpenStreetMap stack — MapLibre GL as renderer, OSM-compatible read endpoints
(OSM API 0.6 `map?bbox`, Overpass) as the API layer, MVT vector tiles, and
Simple Indoor Tagging for floors — so that every existing OSM tool (JOSM, iD,
QGIS, Overpass Turbo, MapLibre styles) can read a Spellkave world unchanged.

That requires **one** mapping from our rows onto OSM's three primitives
(node, way, relation) plus open `key=value` tags, with a coordinate rule that
turns graph-local positions into WGS84. This ADR records that mapping. It is
the specification the implementers of the spike (`sk-adr8.8`), the
`@spellkave/world-osm` package (`sk-adr8.10`), the endpoints (`sk-adr8.13`)
and the tiles (`sk-adr8.14`) code against.

Scope rulings inherited from the epic:

- **Full-world visibility only.** The OSM layer models the operator's
  catalog (ADR-0120 postscript 2026-08-22: the module publisher reads the
  full `visible_*` views). Per-identity fog-of-war on the OSM layer is
  `sk-adr8.15`, later; the `visible_*` views stay the substrate it will use.
- **Read-only.** No OSM write API (`changeset`, `upload`) — authoring stays
  the manifest/DSL path (ADR-0025).
- **No kernel change.** Nothing in this ADR adds a table, a column, or a
  reducer. The projection is a client/gateway concern over the existing
  rows, exactly as ADR-0029 D-1's postscript already splits the H3 half to
  the client.

## Decision

### D-1: Coordinates — one rule, three cases, no fake plane

A position is always derived, never stored (ADR-0029 Alternative B still
rejected). The exporter computes WGS84 for every node by the following rule.
Cases 1, 2 and 4 are the math already implemented for **outdoor** nodes in
`packages/spellkave-companion-agent/src/spatial-graph/{projection,h3-layout}.ts`
(`projectLocalPosition`, `composeProjection`, `layoutOutdoorWorldByComposition`
— port it into `@spellkave/world-osm`, do not reinvent — bead `sk-adr8.10`).
Case 3 applied to **indoor** children is new, unproven math: `h3-layout.ts`
deliberately omits indoor nodes (its header: "Indoor graphs are not drawn as
floorplans — only outdoor portal nodes remain"), and `compose.ts` composes a
session grid into a parent-local frame, not onto WGS84. The falsifying
fixture for the indoor case is named in case 3 and is an acceptance test of
the `.8` spike and a unit test of `.10`; until it passes, indoor lat/lon is a
claim, not a fact.

**Read source and identity.** The exporter reads the per-caller views
`visible_place_graph_definition`, `visible_place_node`, `visible_place_edge`,
`visible_map_layer` (ADR-0120 postscript 2026-08-22; the base tables are
private and absent from client bindings) plus the public
`substrate_definition` table, connected as the **module publisher**
(`SPELLKAVE_CLI_AS_OWNER=1` locally, the gateway's owner token in deployment)
or as a seat holding `place_graph` extent grants over every root graph (the
operator seat, sk-adr8.5) — that is what "full world" means concretely.
Every "`place_node` column" below is the same-named column of the view row.

1. **Local frame.** A metric node (`pos_present = true`) has graph-local
   coordinates `(pos_x, pos_y)` in *sheet* units — the backdrop grid the
   positions were authored against: `+x` east, `+y` **south** (image rows
   grow downward). One unit is `place_graph_definition.metres_per_unit`
   metres. ADR-0029's local `+y` is north; the sheet→local flip is
   `ly = anchor_y − pos_y` (`h3-layout.ts` `sheetToLocal`). Bearing is
   clockwise degrees (`projection.ts` `projectLocalPosition`).
2. **Root graph with an origin cell** (`parent_graph_id = ""`,
   `origin_cell_res10 ≠ 0`): the graph's **anchor node** (`anchor_node_id`)
   sits on the centroid of `origin_cell_res10` (`h3-js cellToLatLng`). Every
   other node of the graph is `rotate(bearing) · scale(metres_per_unit)` of
   its offset from the anchor node, in metres east/north, then
   `east/north → lat/lon` at the origin latitude (`projection.ts`
   `METRES_PER_DEG_LAT = 111 320`, `cos(lat0)` for longitude).
3. **Nested graph** (`parent_graph_id ≠ ""`): the child frame is attached at
   the **nest link** — the portal `place_edge` whose endpoints lie in the
   parent and the child graph (`h3-layout.ts` `findNestLink`; fallback:
   child `anchor_node_id` against the parent's anchor node). The child's
   nest node coincides with the parent's nest node world position; child
   offsets compose as `parent_world + rotate(bearing_child) ·
   scale(metres_per_unit_child)` (ADR-0029 D-3 chain, `composeProjection`).
   Bearings compose additively along the chain. **Decision, not yet
   evidence:** the same rule applies to indoor-class children (inn, tomb
   under hamlet/region) so that floorplans get real lat/lon. No shipped code
   does this today (see the preamble). Falsifying fixture (K-5 bar, ADR-0029
   D-1): elven-mini `elven_mini/inn/foyer` must project to within 2 m of
   `elven_mini/hamlet/inn_front` (they are the two ends of the portal edge
   `elven_mini/hamlet/inn_front->elven_mini/inn/foyer`), and every inn node
   must round-trip through `h3-js latLngToCell(…, 10)` into the hamlet's
   `cell_res10` `622215095455449087` or one of its neighbours. A run that
   places the inn elsewhere fails the fixture; the fixture cannot pass by
   any authored row alone.
4. **Non-metric node** (`pos_present = false`) in an outdoor substrate with
   `cell_res10 ≠ 0`: position = centroid of `cell_res10`. `cell_res10` is
   ALWAYS exported as a tag (D-2) even when the metric rule applies, so a
   consumer can cross-check H3 membership (doctor `h3_ancestor_consistency`
   parity).
5. **Orphan graph** — no H3 cell anywhere on its ancestor chain and no
   `cell_res10` on its nodes (elven-mini: `creation_limbo`,
   `advancement_limbo`): the graph is **not placed**. There is no fake plane
   and no null island. The authorable fix is the column that already exists:
   `origin_cell_res10` on the root graph. Unplaced graphs are listed in the
   export manifest (`unplaced_graphs[]`, D-2's sidecar) with the reason, so
   the author sees the gap instead of a map hole. A doctor/lint row for
   "root graph without origin cell" is a follow-up, not part of this ADR.

Precedence: rule 2/3 (metric chain) wins over rule 4 (cell centroid) when
both apply; rule 5 only when neither does.

Elevation: `pose_elevation` (metres, `pose_elevation_present`) is NOT a third
coordinate in OSM. It maps to the SIT `level` index (D-2) and is exported raw
as `spellkave:elevation_m`.

### D-2: Primitives and tags — the row-by-row contract

**Indoor-class vs outdoor-class.** Wherever this ADR says "indoor" or
"outdoor" it means the node's/graph's substrate **coordinate kind**, read
through `substrate_definition.coordinate_kind_id` (FK from `substrate_id`):
`graph_local` = indoor-class (gets `indoor=*`, `level=*`, `type=building`,
`highway=corridor`), `h3_cell` = outdoor-class (`type=site`, `highway=path`,
no `level`), `tactical_grid` = ephemeral session grids (dropped). `substrate_id`
itself is an open vocabulary (ADR-0018 D-1; `vocabulary.rs`: "outdoor |
indoor | aerial | aquatic | …") and is exported verbatim as
`spellkave:substrate` but is **never** matched as a string literal — a
modder-authored `cave` substrate on `graph_local` is indoor-class. The
literal `substrateId === "outdoor"` match in `h3-layout.ts` is the fossil
this rule retires for the exporter.

Tag namespace: every Spellkave-specific key is `spellkave:<key>` (OSM
convention for private namespaces; lowercase, underscores). Standard OSM keys
are used wherever OSM has one with the same meaning. Only **open**
vocabularies are introduced (ADR-0018): every `spellkave:*` value is the raw
authored string.

**Primitive map**

| Spellkave row | OSM primitive | Notes |
|---|---|---|
| `place_node` | `node` (point) | always |
| `place_node` extent (`extent_shape_id`/`extent_params_json`, or bundle default via `resolve_extent`) | closed `way` (area) + its untagged corner nodes | only for `cube`/`sphere` footprints; `cone`/`line`/`node_ball` produce no area |
| `place_edge` | `way` with exactly 2 node refs | one way per row; reciprocal pairs stay two ways (`oneway=yes` each) |
| `place_graph_definition` | `relation` | `type=building` (indoor substrate) or `type=site` (otherwise) |
| `map_layer` | **not** an OSM primitive | georeferenced image-source descriptor in the sidecar `backdrops.json` (bead `sk-adr8.14`) |

**`place_node` → OSM `node`**

| Column | OSM |
|---|---|
| `node_id` | `spellkave:node_id` (also the id hash source, D-3) |
| `bundle_id` | `spellkave:bundle` |
| `place_graph_id` | `spellkave:graph` + membership in the graph relation |
| `local_id` | `ref` |
| `substrate_id` | `spellkave:substrate`; class via `coordinate_kind_id` (preamble) |
| `display_name` | `name` |
| `description` | `description` (OSM key) |
| `cell_res10`, `cell_res7`, `cell_res4` | `spellkave:cell_res10` / `cell_res7` / `cell_res4` (decimal strings); coordinates per D-1 |
| `pose_elevation` (+`_present`) | `level=<index>` when present and substrate is indoor (index = `round(pose_elevation / 3.0)`, 3.0 m = default storey height, constant `LEVEL_HEIGHT_M` in the exporter; override is a later bundle-metadata attachment, not a column); `spellkave:elevation_m=<raw>`; absent → no `level` tag |
| `pos_x`, `pos_y`, `pos_present` | consumed by D-1; also `spellkave:pos_x` / `spellkave:pos_y` when present (lets JOSM users see the sheet coordinate) |
| `extent_shape_id`, `extent_params_json` | area way (below); point node carries `spellkave:extent_shape` |
| `is_ephemeral` | `spellkave:ephemeral=yes` when true; exporters MAY drop ephemeral rows (session grids) — the default export **does** drop them |
| — | `indoor=room` on the point ONLY when no area way was produced (so indoor renderers still see something); otherwise `indoor=*` lives on the area |
| — | `entrance=yes` when the node is the graph's `anchor_node_id` and the graph is indoor; `spellkave:anchor=yes` for every anchor node |

**Extent → closed `way` (area)**

| Shape | Footprint |
|---|---|
| `core/area/cube` | axis-aligned rectangle `extent_x_m × extent_y_m` centred on the node, rotated by the node's composed bearing; 4 corner nodes + closing ref |
| `core/area/sphere` | 16-gon ellipse `radius_x_m × radius_y_m` centred on the node; 16 corner nodes + closing ref |
| anything else / missing params | no area; point-only node (`indoor=room` on the point) |

Area tags: `indoor=room` (indoor substrate) or `spellkave:extent=yes` only
(outdoor — SIT has no outdoor room concept; outdoor footprints are
Spellkave-private), `level=<same index as the point>`, `name` (copy, so the
indoor plugin labels rooms), `spellkave:node_id`, `spellkave:extent_shape`,
`spellkave:extent_params=<raw json>`. Corner nodes carry **no tags**.

**`place_edge` → `way`**

| Column | OSM |
|---|---|
| `edge_id` | `spellkave:edge_id` |
| `edge_key` | `spellkave:edge_key` (id hash source, D-3; empty → `edge:<edge_id>`) |
| `bundle_id` | `spellkave:bundle` |
| `place_graph_id` | `spellkave:graph` when non-empty; empty = cross-graph (portal) → `spellkave:portal=yes`, member of BOTH graph relations |
| `from_node_id`, `to_node_id` | the two `nd` refs in that order; `oneway=yes` (edges are directed) |
| `pose_dt_elevation` (+`_present`) | when present and ≠ 0 — OR when the two endpoints' `level` indices differ (authored stairs commonly omit the delta; elven-mini inn): `highway=steps`, `incline=up` (positive) / `down`, `level=<from>;<to>`; `spellkave:elevation_delta_m=<raw>` when present |
| `substrate_crossing` | `door=yes` + `spellkave:substrate_crossing=yes` when true (a building entrance in SIT terms) |
| `cell_anchor`, `cell_anchor_u`, `cell_anchor_v` (+`_present`) | `spellkave:cell_anchor`, `spellkave:cell_anchor_u`, `spellkave:cell_anchor_v` when present |
| `from_anchor_side`, `from_anchor_offset`, `to_anchor_side`, `to_anchor_offset` | `spellkave:from_side` / `spellkave:from_offset` / `spellkave:to_side` / `spellkave:to_offset` when the side is non-empty |
| `description` | `description` |
| `inherit_movement_default` | `spellkave:inherit_movement_default=yes|no` |
| — | base `highway=*`: `corridor` when both endpoints are indoor, `path` otherwise; overridden by `steps` above |

**`place_graph_definition` → `relation`**

| Column | OSM |
|---|---|
| `place_graph_id` | `spellkave:graph_id` (id hash source, D-3) |
| `bundle_id` | `spellkave:bundle` |
| `substrate_id` | `spellkave:substrate`; `type=building` + `building=yes` when indoor-class, else `type=site` + `site=spellkave_graph` |
| `display_name` | `name` |
| `description` | `description` |
| `origin_cell_res10/7/4` | `spellkave:origin_cell_res10/7/4` when non-zero |
| `bearing` | `spellkave:bearing` |
| `metres_per_unit` | `spellkave:metres_per_unit` |
| `blueprint_id` | `spellkave:blueprint` when non-empty |
| `parent_graph_id` | `spellkave:parent_graph` when non-empty; the child relation is a member (role `child`) of the parent relation |
| `anchor_node_id` | `spellkave:anchor_node`; member role `anchor` on that node |
| `is_ephemeral_instance` | `spellkave:ephemeral=yes`; dropped by the default export (see node rule) |
| — | indoor: `min_level` / `max_level` = min/max of member `level` indices; `building:levels = max_level − min(min_level, 0) + 1` |

Members: every node of the graph (role `node`, anchor node role `anchor`),
every area way (role `extent`), every edge way with `place_graph_id` equal
to this graph (role `edge`), portal ways touching this graph (role
`portal`), child graph relations (role `child`). Roles are free-form in OSM;
these names are the contract.

**`map_layer` → `backdrops.json` entry (sidecar, not OSM)**

| Column | Sidecar field |
|---|---|
| `map_layer_id` | `id` |
| `place_graph_id` | `graph` (and `relation_id`, D-3) |
| `display_name` | `name` (the `description` seen in fixture TOML is a manifest-only annotation; `map_layer` persists no such column — see G-4) |
| `asset_module`, `asset_path` | `url` (resolved by the serving layer, `sk-adr8.14`; the raw pair is kept as `asset`) |
| `source_kind`, `posture`, `state` | `source`, `license` (attribution is mandatory for CC-BY art), `state` |
| `image_width_px`, `image_height_px` | `size_px` |
| `grid_size_px`, `local_width_cells`, `local_height_cells`, `image_origin_x`, `image_origin_y`, `rotation_deg` | consumed to compute `coordinates`: the four image corners (top-left, top-right, bottom-right, bottom-left — MapLibre `image` source order) in lon/lat. Pixel `(px, py)` → sheet cell `(px / grid_size_px − image_origin_x, py / grid_size_px − image_origin_y)` → metres via the owning graph's **`metres_per_unit`** (the sheet unit node positions are authored in — the art must lock to the nodes) → D-1 chain with the extra `rotation_deg` |
| `grid_distance_m` | `grid_distance_m` (metadata only; NOT used for placement — see G-5) |
| `min_zoom`, `max_zoom` | `minzoom`, `maxzoom` (0 = unset → omitted) |

### D-3: Stable 63-bit ids, hashed, collision = export failure

OSM ids are signed 64-bit integers; negative ids mean "not yet created" to
every editor, so they are never emitted. For each primitive type the id is
`FNV-1a-64(key) & 0x7FFF_FFFF_FFFF_FFFF`, `0` remapped to `1`, where

| Primitive | key |
|---|---|
| node (place node) | `node_id` |
| node (extent corner) | `extent:<node_id>:<i>` |
| way (edge) | `edge_key`, or `edge:<edge_id>` when `edge_key` is empty |
| way (extent area) | `extent:<node_id>` |
| relation (graph) | `place_graph_id` |

OSM keeps separate id spaces per primitive type, so only same-type
collisions matter. The exporter detects a collision within a type and
**fails the export** (exit 1 / HTTP 500 with the two keys) — never silently
renumbers. No sequence/registry table is added: an id registry would be a
kernel table for a presentation concern (§17 K-rule discipline) and would
make ids depend on insertion order, i.e. unstable across `just wipe`.

### D-4: Read-only version and changeset semantics

Every exported element carries `version=1`, `changeset=1`, `uid=1`,
`user=spellkave`, `visible=true`, and `timestamp` = the export instant from
`world_time.last_tick_at` (ISO-8601 UTC). The world tick is additionally
exported as `spellkave:tick` on the `<osm>` root (`generator="spellkave
world-osm <pkg version>"`), which therefore declares
`xmlns:spellkave="https://spellkave.com/osm"` — browser `DOMParser` rejects an
undeclared prefix attribute (spike finding). Consumers that diff exports by `version` will see
no edits — that is the documented behaviour of a read-only mirror; a change
is observed by re-reading, not by version bumps.

### D-5: Simple Indoor Tagging conformance

An indoor graph exports as a SIT building: this checklist is the acceptance
bar of the `.8` spike and a test in `.10`.

- [ ] The graph relation has `type=building`, `building=yes`, `name`,
      `min_level`, `max_level`, `building:levels`.
- [ ] Every room area way has `indoor=room` and a single `level=<int>`.
- [ ] Every indoor point node with a `level` also has `level` on its area.
- [ ] Corridors are `highway=corridor` ways with `level` copied from their
      endpoints when both endpoints share a level; when they differ the way
      is `highway=steps` with `level=<from>;<to>` (SIT multi-level notation)
      and `incline`.
- [ ] Building entrances (`substrate_crossing`) are ways tagged `door=yes`;
      the indoor endpoint carries `entrance=yes` when it is the anchor node.
- [ ] No `repeat_on`: Spellkave floors are authored explicitly per node.
- [ ] No outdoor element carries `indoor=*` or `level=*`.
- [ ] The export opens in JOSM and iD without validation errors other than
      "unconnected way" warnings for portal ways (expected: a portal joins
      two frames).

### D-6: Deliberately not mapped

Out of the OSM layer, by decision:

- **Actors, bodies, items, niches** — live state, not geography. When the
  live layer lands (`sk-adr8.9` "my seat", later `.15`) an actor is an OSM
  `node` with `spellkave:actor=<actor_id>` at its body's place-node
  position, delivered over a separate live source, never in the static
  export.
- **Affordances, capabilities, movement modes** (`place_edge_affordance`,
  `movement_default`) — gating is the kernel's; only the
  `inherit_movement_default` flag travels as a tag.
- **Knowledge / visibility** — full world only in this goal; the `.15` bead
  reintroduces per-identity filtering on the SAME mapping by feeding the
  caller's `visible_*` rows instead of the operator's.
- **`area_shape_definition`, `substrate_definition`, coordinate kinds** —
  referenced by id in tags, not exported as elements.
- **Session tactical grids** (`is_ephemeral`) — dropped by default.

## Rationale

- **OSM primitives are a superset of the place graph.** Node/way/relation +
  open tags cover points, links, footprints and containment; the only
  concept OSM lacks (per-graph metric frames) is resolved at export by D-1,
  exactly as ADR-0029 intended: positions are derived, the chain is the
  single source of truth.
- **Reusing the implemented math** (`h3-layout.ts` already places
  elven-mini's *outdoor* graphs — region, hamlet — on real WGS84) keeps one
  projection instead of a third one; the indoor extension is the single new
  computation and carries its own falsifying fixture. The sheet y-down rule
  is written down here because it was only implicit in code.
- **Hashed ids, not a table**: stability across wipes and worlds matters
  more to external tools than contiguity; a registry table would leak a
  presentation concern into the kernel.
- **Full world first**: the operator's catalog read is already the
  `visible_*` views' behaviour; starting there means the fog-of-war bead is
  a row-source swap, not a second mapping.
- **SIT, not a private floor model**: MapLibre's indoor plugins, JOSM's
  indoor helper and iD all understand `indoor=*`/`level=*`; a private tag
  would make our floors invisible to them.

## Consequences

### Positive
- One mapping for every consumer: tiles, endpoints, JOSM/iD/QGIS, MapLibre.
- Authors fix map gaps with existing columns (`origin_cell_res10`,
  `pos_present`, `pose_elevation`, extents) — no new authoring vocabulary.
- Every column of the four spatial tables is accounted for (mapped or
  explicitly dropped), so a reviewer can diff a future column against this
  table and see the gap.

### Negative
- Reciprocal edge pairs render as two overlapping ways; renderers that want a
  single bidirectional corridor must merge (a style concern, `sk-adr8.14`).
- The 3.0 m storey constant is a convention, not authored data; a bundle
  with 4 m floors gets the wrong `level` until the metadata override lands.
- Orphan graphs are invisible on the map until an author gives them an
  origin cell; that is the intended pressure, but it is a visible gap in
  elven-mini today (two limbo graphs).

### Known Gaps
- **G-1 level height override** — a bundle metadata attachment
  (`metadata-attachments` doc) naming `level_height_m`; not in this ADR.
- **G-2 root-without-origin lint** — a validator/doctor row flagging root
  graphs with `origin_cell_res10 = 0`; not in this ADR.
- **G-4 backdrop description** — `MapLayerRow`/`map_layer` carry no
  `description`; the sidecar has none until a column is added (not here).
- **G-5 outdoor sheet scale vs backdrop grid** — elven-mini's outdoor graphs
  author `metres_per_unit = 12` while their `[[map_layers]]` carry
  `grid_distance_m = 1.524`; placing art by `grid_distance_m` mis-scales it
  8× against the nodes (spike `sandbox/maps-osm`, README "ADR-0123 gaps"),
  hence the `metres_per_unit` rule above. Same family as the companion-agent
  sk-j1a notes. The related dual-coordinate disagreement — hamlet nodes all
  author `cell_res10 = 622215095455449087` but the metric chain lands them
  1–3 cells away — is a content fix (region scale / positions), not an
  exporter snap: snapping the nest to the cell centroid would break portal
  continuity.
- **G-3 longitude at high latitude** — the equirectangular metre→degree step
  is the same approximation the SVG engine uses; fine for graphs under a few
  km, documented as such.

## Alternatives Considered

### Alternative A: A registry table for OSM ids
Sequence-allocated ids persisted in a kernel table. **Pro:** contiguous,
short ids; no collision policy needed. **Why rejected:** a presentation
concern in the kernel (§17), ids tied to insertion order (unstable across
wipes, different per world), and a reducer just to mint them.

### Alternative B: Private floor tags instead of SIT
`spellkave:floor=<n>` only. **Pro:** no storey-height convention. **Why
rejected:** invisible to every indoor-aware OSM tool; the entire point of
going OSM-native is that external tools read the world unchanged.

### Alternative C: A fake planar CRS ("the world is a flat sheet")
Export graph-local metres as if they were degrees. **Pro:** no H3 needed.
**Why rejected (Marcel, 2026-08-22)**: outdoor nodes already carry real
WGS84 via `cell_res10` (ADR-0017); a fake plane would throw that away and
break every OSM tool's assumption that coordinates are geographic.

### Alternative D: Export map layers as OSM elements
A closed way tagged `spellkave:backdrop=<url>`. **Pro:** one file. **Why
rejected:** OSM has no raster-overlay primitive; editors would render a
meaningless polygon, and MapLibre needs the four-corner `image` source
descriptor anyway.

## References
- [ADR-0029](https://github.com/b4mad-technologies/sk-server/blob/main/adr/0029-place-graph-projection-kernel.md) — projection chain (amended: this ADR fixes the sheet-frame and nest-link conventions as canon).
- [ADR-0017](https://github.com/b4mad-technologies/sk-server/blob/main/adr/0017-spatial-world-model-as-first-d1-consumer.md) — `cell_res10` is a real H3 cell (WGS84).
- [ADR-0018](https://github.com/b4mad-technologies/sk-server/blob/main/adr/0018-no-closed-string-enum-columns.md) — open vocabularies; `spellkave:*` values are raw strings.
- [ADR-0120](https://github.com/b4mad-technologies/sk-server/blob/main/adr/0120-wire-level-visibility-scoping.md) — `visible_*` views; operator = full catalog.
- `packages/spellkave-world-manifest/docs/osm-mapping.md` — the authorable side of this contract.
- `packages/spellkave-companion-agent/src/spatial-graph/{projection,h3-layout}.ts` — the outdoor math to port (indoor nodes are omitted there by design).
- `server/src/spatial/vocabulary.rs` — `substrate_definition.coordinate_kind_id`, the indoor/outdoor-class discriminator.
- Simple Indoor Tagging: https://wiki.openstreetmap.org/wiki/Simple_Indoor_Tagging
- OSM API 0.6: https://wiki.openstreetmap.org/wiki/API_v0.6

## Postscript — 2026-08-22 — Package name: `@spellkave/world-map`

The implementing package shipped as `@spellkave/world-map`
(`packages/spellkave-world-map`), not `@spellkave/world-osm` as the text above
says: bead sk-adr8.16 (Marcel's ruling) folded the three map outputs into one
package — root = this ADR's geometry + OSM export, `./tiles` = MVT/TileJSON/
MapLibre style builders, `./svg` + `./node` = the SVG/PNG/ASCII engine formerly
in `companion-agent/src/spatial-graph`. The gateway keeps only HTTP. The OSM
`generator` string stays `spellkave world-osm …` for golden stability. D-1..D-6
are unchanged by the rename.

## Postscript 2026-08-26

The seat-based read-identity route named above is no longer reachable: the World Operator body was removed from the playable seat catalog. It never carried operator authority; it was an observation-only watcher, and the archived website admin map panel was its only consumer. Full-world OSM export still uses the remaining route, the module publisher connection. A real observer surface is tracked as bead sk-jay0.5.1.11.2.

## Postscript — 2026-09-30 — Private tables enter the TypeScript bindings (ADR-0150)

This is not an amendment. D-1 stands. The parenthetical at `:64-65`
("absent from client bindings") no longer holds after `--include-private`
on the TypeScript world bindings. The gateway's read through the views is
kept by the source pin that forbids `ownerTables` outside `sk` and the SDK
definition, not by the absence of the tables from the bindings.

## Postscript — 2026-12-01 — SDK package layout

The SDK map geometry and rendering surfaces are in
[`@spellkave/world-map`](../docs/reference/world-map.md). The earlier
package names describe the layout at the time of this decision.
