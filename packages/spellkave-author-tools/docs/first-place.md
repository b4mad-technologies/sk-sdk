---
title: "Your first place with AUTHOR tools"
summary: "With AUTHOR tools, build a clearing in a published empty world, walk its path and leave one mark."
kind: tutorial
tags: [getting-started, authoring, first, place, empty, world, start, walk, movement, author-tools]
audience: author
tutorial_id: first-place
tutorial_requires: [sk, published-world]
tutorial_check: sk tutorial check first-place <author-profile>
---

# Your first place with AUTHOR tools

Start with [First Life](../../../docs/guides/run-and-test/first-life.md) for the tutorial series. This standalone recipe uses a separate clearing.

Have a published empty world and an author profile from [first-world](../../../docs/guides/run-and-test/first-world.md) steps 1–2.

If content exists but the player sees nothing, follow
[the empty scene diagnosis](empty-player-scene.md) before repeating authoring.

## Build it: all AUTHOR calls

Complete every call below; geometry alone does not provide walking.

Run the calls below in order from one directory (one scratch workspace). Pass each `params` object as `--json` to its named tool, prefixed with `sk --live --profile <author-profile>`. Check `ok` after each call. Declare the extent once; define its shape before use.

```json
{"tool":"spellkave_define_bundle","params":{"bundle_id":"garden","depends_on":[],"default_extent_shape_id":"garden/node","default_extent_params_json":"{\"ball_radius\":0}"}}
```

```json
{"tool":"spellkave_write_rows","params":{"bundle":"garden","kind":"coordinate_kind_definitions","rows":[{"coordinate_kind_id":"garden/local","encoding":"GraphLocal"}]}}
```

```json
{"tool":"spellkave_write_rows","params":{"bundle":"garden","kind":"substrate_definitions","rows":[{"substrate_id":"garden/ground","coordinate_kind_id":"garden/local"}]}}
```

```json
{"tool":"spellkave_write_rows","params":{"bundle":"garden","kind":"area_shape_definitions","rows":[{"shape_id":"garden/node","geometry":"NodeBall","parameter_schema_json":"{\"ball_radius\":\"u32\"}"}]}}
```

```json
{"tool":"spellkave_write_rows","params":{"bundle":"garden","kind":"pose_component_definitions","rows":[{"component_id":"elevation","unit":"level_index"}]}}
```

```json
{"tool":"spellkave_author_place","params":{"bundle":"garden","substrate":"garden/ground","nodes":[{"id":"garden/clearing/start","name":"Clearing","x":0,"y":0},{"id":"garden/clearing/path","name":"Path","x":1,"y":0}],"edges":[["garden/clearing/start","garden/clearing/path"],["garden/clearing/path","garden/clearing/start"]]}}
```

```json
{"tool":"spellkave_define_capability","params":{"bundle":"garden","id":"walk","actor_kind":"entity","description":"Walk along paths."}}
```

```json
{"tool":"spellkave_define_niche","params":{"bundle":"garden","id":"path","description":"A traversable path."}}
```

```json
{"tool":"spellkave_write_rows","params":{"bundle":"garden","kind":"outcome_templates","rows":[{"outcome_template_id":"garden/move","display_name":"Walk","movement_descriptor":"move","outcome_bool":true}]}}
```

```json
{"tool":"spellkave_write_rows","params":{"bundle":"garden","kind":"affordance_templates","rows":[{"template_id":"garden/step","display_name":"Walk a path","niche_id":"garden/path","capability_id":"garden/walk","predicate_source":"actor.has_capability('garden/walk')","outcome_template_id":"garden/move","range_m":0}]}}
```

```json
{"tool":"spellkave_set_movement_default","params":{"bundle":"garden","affordance_template_id":"garden/step"}}
```

```json
{"tool":"spellkave_define_trace_kind","params":{"bundle":"garden","id":"mark","location_kinds":"place_node"}}
```

```json
{"tool":"spellkave_define_action_verb","params":{"bundle":"garden","id":"mark","niche_id":"garden/path","required_capability":"garden/walk","display_name":"Leave a mark","cost_time_ms":100,"consequence":{"frame_writes":[{"Inscribe":{"kind":"garden/mark","location_kind":"binding","location_ref":"TargetSpatialRef","payload_json":"{}"}}]}}}
```

```json
{"tool":"spellkave_write_rows","params":{"bundle":"garden","kind":"spatial_niche_attachments","rows":[{"place_node_id":"garden/clearing/start","niche_id":"garden/path","condition_bool":true,"visibility":"Public"},{"place_edge_id":0,"niche_id":"garden/path","condition_bool":true,"visibility":"Public"}]}}
```

```json
{"tool":"spellkave_place","params":{"bundle":"garden","kind":"player","at":"garden/clearing/start","key_prefix":"hero","name":"Explorer","as":"actor"}}
```

```json
{"tool":"spellkave_write_rows","params":{"bundle":"garden","kind":"actor_capabilities","rows":[{"actor_entity_key":"garden/hero_1","capability_id":"garden/walk","source":"garden"}]}}
```

Apply, then follow [Play it](#play-it). Stop after one mark and the tutorial check; further authoring is optional.

```sh
sk --live --profile <author-profile> spellkave_apply_manifest_delta
sk tutorial check first-place <author-profile>
```

## Play it

Create a player profile named `hero` for the body you placed:

```sh
sk config create-player hero --body garden/hero_1 --operator-profile <author-profile>
```

Use `--profile hero` for every player call, not the author profile. Look around:

```sh
sk --profile hero spellkave_scene
```

Walk to the path. Copy the `edge_id` from the exit in the scene:

```sh
sk --profile hero spellkave_move --edge-id <edge_id>
sk --profile hero spellkave_scene
```

The scene now shows the Path. Walk back to the clearing, with the `edge_id` of this scene's exit:

```sh
sk --profile hero spellkave_move --edge-id <edge_id>
```

Leave a mark. The target is the clearing itself, written as `place_node:` plus its node id:

```sh
sk --profile hero spellkave_manipulate --action-id garden/mark --target-ref place_node:garden/clearing/start
sk --profile hero spellkave_traces
```

The traces list shows one `garden/mark` trace. When you are done, close the player session:

```sh
sk --profile hero session stop
```

## Tutorial complete

You have walked to the path and back, left one `garden/mark` trace and stopped the player session. The tutorial ends here. Do not add more walking rules or content unless requested.

## Background and optional next steps

A freshly published world has no content bundles or authored row kinds. The calls define the spatial vocabulary, walk capability, movement default, mark action and player body used here. The exact pose component `elevation` is required because `spellkave_author_place` writes inline elevations and names it on the graph.

`parameter_schema_json` maps parameter names to types, not JSON Schema: `{"ball_radius":"u32"}` requires an unsigned integer; the extent supplies `{"ball_radius":0}`. The bundle's forward shape reference is accepted during authoring; the completed manifest must contain that shape before apply.

The mark action can warn `MF-VAL-328` until the following attachment call supplies its niche. A node attachment enables manipulation; `place_edge_id: 0` attaches the niche to all edges for traversal. Geometry alone does not provide walking. Without `movement_defaults`, an edge without its own affordance fails with `missing_traversal_affordance`. Defaults apply to the owning bundle; dependencies do not inherit them.

The `actor_capabilities` row grants walking without binding a login. `spellkave_bind_actor` can grant it too, but also binds an identity (default `$sender`); player creation handles that separately here. Missing declared bundle dependencies are refused before dispatch.

For row-by-row explanation and the place as one manifest, see [the manifest recipe](../../../docs/server/client/topics/first-place.md) (`topics/first-place`). For optional timed travel, see [movement defaults](../../spellkave-world-manifest/docs/patterns/bundle-movement-default.md); query one row kind with `spellkave_query` and `schema: true` when extending the recipe.

The executable recipe test runs every authoring JSON call, checks that every trace kind an action writes is defined, and applies the complete manifest to a temporary local target. It also replays each call against an offline live-target simulation with the earlier calls installed and fresh scratch, using the pinned validator and authoring WASM. It does not run the shell commands: they need a running world, so CI makes no claim of a live player journey. For the next layer see [movement defaults](../../spellkave-world-manifest/docs/patterns/bundle-movement-default.md); query one row kind with `spellkave_query` and `schema: true` when extending the recipe.
