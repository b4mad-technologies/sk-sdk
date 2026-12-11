# Your first place in an empty world

A freshly published world has zero bundles and no authored row kinds: no spatial vocabulary, abilities or actions. The world's built-in kernel rows provide remove policies, stacking disciplines and extent kinds only. Start here to make a clearing playable.

Run these AUTHOR tool calls in order in one scratch workspace. With the CLI, pass each `params` object to the corresponding `sk` command with `--json`. Check `ok` after every call. No content bundle is preloaded.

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

Attach the niche to the clearing for manipulation and to all edges (`place_edge_id: 0`) for traversal. A node attachment alone does not satisfy the edge predicate. Add one visible action at the clearing: leave a mark. This uses the existing path niche as a place focus.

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

Apply the completed workspace with `spellkave_apply_manifest_delta` (CLI: `sk apply_manifest_delta`). Missing declared dependencies are refused before dispatch. As the bound player, inspect the scene, move to `garden/clearing/path`, and check the new location. At the clearing, choose **Leave a mark** from the offered manipulation context and inspect its trace.

Without `movement_defaults`, an edge with no per-edge affordance fails with `missing_traversal_affordance`. This small policy has no reach budget or long-running session: add those only when you need timed travel. Defaults apply to the owning bundle; dependencies do not inherit them.

The executable recipe test runs every JSON block and validates and applies the complete manifest to a temporary local target. It makes no claim of a live player journey. For the next layer see [movement defaults](patterns/bundle-movement-default.md); query one row kind with `spellkave_query` and `schema: true` when extending the recipe.
