---
title: "Your first place with AUTHOR tools"
summary: "Build a playable clearing with AUTHOR tools in a runner-provided empty world and leave a mark as its player."
kind: tutorial
tags: [getting-started, authoring, first, place, empty, world, start, walk, movement, author-tools]
audience: author
tutorial_id: first-place
tutorial_requires: [sk, published-world]
tutorial_check: sk tutorial check first-place <author-profile>
---

# Your first place with AUTHOR tools

A freshly published world has zero bundles and no authored row kinds: no spatial vocabulary, abilities or actions. The world's built-in kernel rows provide remove policies, stacking disciplines and extent kinds only. Start here to make a clearing playable.

This page builds the place with AUTHOR tool calls. What each row means, and the same place as one manifest, is in the server's recipe [Your first place in an empty world](../../../docs/server/client/topics/first-place.md) (doc `topics/first-place`).

You need a published empty world and its author profile. To get both, follow steps 1 and 2 of [From an empty world to DM and player agents](../../../docs/guides/run-and-test/first-world.md). A local world is started and published with your world plugin; see its documentation.

Run these AUTHOR tool calls in order, all from the same directory, so they share one scratch workspace. With the CLI, pass each `params` object to the tool it names. Against a live world, every author call needs `--live --profile <author-profile>` before the tool name; without `--live` the call works only on the local scratch workspace. The first call looks like this:

```sh
sk --live --profile <author-profile> spellkave_define_bundle --json '{"bundle_id":"garden","depends_on":[]}'
```

Check `ok` after every call. No content bundle is preloaded.

Start a bundle with no dependencies.

```json
{"tool":"spellkave_define_bundle","params":{"bundle_id":"garden","depends_on":[]}}
```

Define a coordinate encoding, then a substrate that uses it.

```json
{"tool":"spellkave_write_rows","params":{"bundle":"garden","kind":"coordinate_kind_definitions","rows":[{"coordinate_kind_id":"garden/local","encoding":"GraphLocal","description":"Local graph coordinates."}]}}
```

```json
{"tool":"spellkave_write_rows","params":{"bundle":"garden","kind":"substrate_definitions","rows":[{"substrate_id":"garden/ground","coordinate_kind_id":"garden/local","description":"Walkable ground."}]}}
```

Define an area shape. `parameter_schema_json` is a JSON object mapping parameter names to types, not JSON Schema: here `{"ball_radius":"u32"}` requires an unsigned integer. The matching extent parameters are `{"ball_radius":0}`.

```json
{"tool":"spellkave_write_rows","params":{"bundle":"garden","kind":"area_shape_definitions","rows":[{"shape_id":"garden/node","geometry":"NodeBall","parameter_schema_json":"{\"ball_radius\":\"u32\"}","description":"One node at radius zero."}]}}
```

Define the exact pose component `elevation`: `author_place` writes inline elevations and names this component on its graph.

```json
{"tool":"spellkave_write_rows","params":{"bundle":"garden","kind":"pose_component_definitions","rows":[{"component_id":"elevation","unit":"level_index","description":"Height in levels."}]}}
```

Set the bundle extent, then create the graph with two nodes and an edge. `substrate` must name the row you just defined.

```json
{"tool":"spellkave_define_bundle","params":{"bundle_id":"garden","depends_on":[],"default_extent_shape_id":"garden/node","default_extent_params_json":"{\"ball_radius\":0}"}}
```

```json
{"tool":"spellkave_author_place","params":{"bundle":"garden","substrate":"garden/ground","nodes":[{"id":"garden/clearing/start","name":"Clearing","x":0,"y":0},{"id":"garden/clearing/path","name":"Path","x":1,"y":0}],"edges":[["garden/clearing/start","garden/clearing/path"],["garden/clearing/path","garden/clearing/start"]]}}
```

Geometry alone is not walking. Define a walk capability, an edge niche and a movement outcome, then connect them through an affordance and the bundle movement default.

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

Define the trace kind that the mark action writes. Do this before the action: the world refuses to write a trace of an undefined kind.

```json
{"tool":"spellkave_define_trace_kind","params":{"bundle":"garden","id":"mark","location_kinds":"place_node"}}
```

Attach the niche to the clearing for manipulation and to all edges (`place_edge_id: 0`) for traversal. A node attachment alone does not satisfy the edge predicate. Add one visible action at the clearing: leave a mark. This uses the existing path niche as a place focus. The action call warns `MF-VAL-328` (the niche has no attachment). That is expected; the attachment call after it clears the warning.

```json
{"tool":"spellkave_define_action_verb","params":{"bundle":"garden","id":"mark","niche_id":"garden/path","required_capability":"garden/walk","display_name":"Leave a mark","cost_time_ms":100,"consequence":{"frame_writes":[{"Inscribe":{"kind":"garden/mark","location_kind":"binding","location_ref":"TargetSpatialRef","payload_json":"{}"}}]}}}
```

```json
{"tool":"spellkave_write_rows","params":{"bundle":"garden","kind":"spatial_niche_attachments","rows":[{"place_node_id":"garden/clearing/start","niche_id":"garden/path","condition_bool":true,"visibility":"Public"},{"place_edge_id":0,"niche_id":"garden/path","condition_bool":true,"visibility":"Public"}]}}
```

Place a player body and grant it the authored walk capability. Binding `$sender` selects the applying identity; use the intended player identity for another person.

```json
{"tool":"spellkave_place","params":{"bundle":"garden","kind":"player","at":"garden/clearing/start","key_prefix":"hero","name":"Explorer","as":"actor"}}
```

```json
{"tool":"spellkave_bind_actor","params":{"bundle":"garden","entity_key":"garden/hero_1","capabilities":[{"capability_id":"garden/walk","source":"garden"}]}}
```

Apply the completed workspace. Missing declared dependencies are refused before dispatch.

```sh
sk --live --profile <author-profile> spellkave_apply_manifest_delta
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

## Next

Without `movement_defaults`, an edge with no per-edge affordance fails with `missing_traversal_affordance`. This small policy has no reach budget or long-running session: add those only when you need timed travel. Defaults apply to the owning bundle; dependencies do not inherit them.

The executable recipe test runs every authoring JSON call, checks that every trace kind an action writes is defined, and applies the complete manifest to a temporary local target. It also replays each call against an offline live-target simulation with the earlier calls installed and fresh scratch, using the pinned validator and authoring WASM. It does not run the shell commands: they need a running world, so CI makes no claim of a live player journey. For the next layer see [movement defaults](../../spellkave-world-manifest/docs/patterns/bundle-movement-default.md); query one row kind with `spellkave_query` and `schema: true` when extending the recipe.

Check the result with `sk tutorial check first-place <author-profile>`.
