---
title: "Time: day and night, food that grows back"
summary: "Author a day and night cycle, food that grows back and other clock work with autonomy jobs, and read what the clock changed."
kind: guide
audience: [author]
quality: unverified
tags: [authoring, time, clock, tick, day, night, daylight, cycle, autonomy, autonomy_jobs, regrow, food, hunger]
---

# Time: day and night, food that grows back

A world has no built-in day, night or weather. Nothing changes over time
until a bundle says so. You make time pass with **autonomy jobs**: rows in
`[[autonomy_jobs]]` that the world clock fires on a schedule. Each firing runs
one effect or consequence template that you name in `dsl_function`.

The clock moves in ticks. One tick is 6,000 ms of fiction time. A job's
`frequency_ms` and `next_fire_at_ms` count fiction milliseconds, so
`frequency_ms = 12000` fires every two ticks. How many real seconds pass
between ticks is a setting of the world, not of the bundle.

The [Time file of First Life](https://github.com/b4mad-technologies/sk-content/blob/13b7153606b664b1d210aea7dcf29279d62342f9/packages/spellkave-adventure-first-cell/fixtures/time.toml)
is a complete example of everything on this page: daylight, hunger, algae
that grow back and a reward for basking.

## What the clock can and cannot do

The clock changes values. It never decides for an actor: it does not move a
body, eat for it or start or end an action. An actor that does nothing goes
hungry beside a full food source.

The validator checks the effect each job names:

- A job without a subject may only write world state, through
  `InscribeTraceCluster`. Use this for places, such as daylight.
- A job with a subject may also reach actors: `Damage`, `Heal`,
  `ApplyModifier`, and in a consequence template the frame writes
  `ModifyResource` and `ApplyStatus`, also inside `ForEachActorInRadius`.
- `Spawn`, `Despawn` and `PossessBody` are never allowed. The clock cannot
  create new food items or remove old ones. Food that grows back must be a
  resource of an item that stays, not a stream of new items.
- A recurring job that reaches actors must set `repeats_remaining` to a
  finite count (`MF-VAL-249`). Jobs that only change places may run forever.
  Pick a large count: one million firings every two ticks last many years
  of real time at the usual pace.

An effect that is not allowed is refused at validation (`MF-VAL-248`).

## Day and night

Declare a state, seed its value on each place, and author one job per phase.
Each phase job writes the new value with `InscribeTraceCluster`.

```toml
[[spatial_state_definitions]]
bundle_id = "my_world"
state_id = "my_world/daylight"
value_type = "Bool"
writer_policy = "world_interaction"
freshness_rule = ""
merge_rule = "replace"
lod_policy = "retain_latest"
description = "Sunlight reaches this place."

[[spatial_environment_state]]
bundle_id = "my_world"
place_node_id = "my_world/graph/meadow"
state_id = "my_world/daylight"
value_bool = true
visibility = "Public"

[[effect_definitions]]
bundle_id = "my_world"
effect_def_id = "my_world/daylight/dusk"
primitives_csv = "InscribeTraceCluster"
parameters_schema_json = '{"traces":[{"kind":"spatial_environment_state","location_kind":"place_node","location_ref":"my_world/graph/meadow","payload_json":"{\"state_id\":\"my_world/daylight\",\"value\":false,\"visibility\":\"Public\"}","expires_at_tick":null}]}'

[[autonomy_jobs]]
bundle_id = "my_world"
job_id = "my_world/daylight/dusk"
description = "The light leaves the meadow."
dsl_function = "my_world/daylight/dusk"
frequency_ms = 72000
next_fire_at_ms = 36000
priority = 0
```

A dawn effect and job mirror this with `"value":true` and
`next_fire_at_ms = 72000`. The two jobs share a period of 72,000 ms, so the
meadow has six ticks of day and six of night. A cycle with more phases uses
one job per phase and the same period for all of them.

A recurring job keeps to its own grid. If the clock passes several due times
at once, each job fires once, its next time is the first one on its grid
after the clock, and due jobs fire in the order of their due times. The state
then holds the phase of the latest due job.

When several jobs fall due on the same tick, lower `priority` fires first.
Give the cycle the lowest number so that later jobs in the same tick see the
new light.

## Jobs that reach actors need a subject

An actor-reaching job needs a responsible entity, its subject. A manifest
cannot know the numeric ID a new entity will get, so name it with
`subject_entity_key`.

**`subject_entity_key` must be the `entity_key` of an `[[entities]]` row in
the same apply.** It is resolved when that file is committed. A key from an
earlier apply, from another file applied separately or from another bundle is
refused (`MF-VAL-325`), even if the entity exists in the world. Setting both
`subject` and `subject_entity_key` is refused too.

For world work that belongs to no creature, add a quiet entity with no place
to the same file. It is never in a scene and cannot act:

```toml
[[entity_definitions]]
bundle_id = "my_world"
entity_def_id = "my_world/passing_time"
display_name = "Passing time"
description = "Time itself. It changes things and decides nothing."

[[entities]]
bundle_id = "my_world"
entity_key = "my_world/passing_time"
entity_def_id = "my_world/passing_time"
kind = "item"
name = "Passing time"
place_node_id = ""
quantity = 1
```

`anchor_place_node_id` gives the job its place. A consequence that uses
`ForEachActorInRadius` with `center_ref = "TargetSpatialRef"` then reaches the
actors at that place. A job names one place, so every place that should feel
hunger needs its own job.

The job fires a consequence template. `ForEachActorInRadius` needs an area
shape; `NodeBall` with `ball_radius` 0 covers exactly the anchor place.
`my_world/energy` stands for an energy resource your actors already have.

```toml
[[area_shape_definitions]]
bundle_id = "my_world"
shape_id = "my_world/here"
geometry = "NodeBall"
parameter_schema_json = '{"ball_radius":"u32"}'

[[consequence_templates]]
bundle_id = "my_world"
template_id = "my_world/hunger"
description = "Living costs energy."
effect_refs_csv = ""
traces_json = "[]"

[[consequence_frame_writes]]
template_id = "my_world/hunger"
ordinal = 0
[consequence_frame_writes.frame_write.ForEachActorInRadius]
center_ref = "TargetSpatialRef"
shape_id = "my_world/here"
shape_params_json = '{"ball_radius": 0}'
predicate_source = ""
[[consequence_frame_writes.frame_write.ForEachActorInRadius.body]]
[consequence_frame_writes.frame_write.ForEachActorInRadius.body.ModifyResource]
actor = "Actor"
resource = "my_world/energy"
delta_source = "-1"

[[autonomy_jobs]]
bundle_id = "my_world"
job_id = "my_world/hunger/meadow"
description = "Creatures here grow hungry."
dsl_function = "my_world/hunger"
subject_entity_key = "my_world/passing_time"
anchor_place_node_id = "my_world/graph/meadow"
frequency_ms = 24000
next_fire_at_ms = 24000
repeats_remaining = 1000000
priority = 1
```

## Food that grows back

Make the food an item that stays, with a bounded resource as its stock.
Eating lowers the stock; a job raises it again. The resource's
`max_value` caps the growth.

```toml
[[resource_definitions]]
bundle_id = "my_world"
resource_definition_id = "my_world/berry_stock"
display_name = "Berries"
description = "Ripe berries on the bush."
value_kind = "int"
min_value = 0
max_value = 3
initial_value = 1
recovery_rule = "persistent"

[[consequence_frame_writes]]
template_id = "my_world/berries/grow"
ordinal = 0
[consequence_frame_writes.frame_write.ModifyResource]
actor = "Actor"
resource = "my_world/berry_stock"
delta_source = "cond(target.state('my_world/daylight'), 1, 0)"

[[autonomy_jobs]]
bundle_id = "my_world"
job_id = "my_world/berries/grow"
description = "Berries ripen by day."
dsl_function = "my_world/berries/grow"
subject_entity_key = "my_world/berry_bush"
frequency_ms = 12000
next_fire_at_ms = 12000
repeats_remaining = 1000000
priority = 2
```

The bush itself is the subject here, so the job needs no anchor. The
`cond(...)` expression reads the daylight of the bush's place, so the berries
grow only by day. The consequence template `my_world/berries/grow`, the bush
entity and its object state are left out of this example.

## Read what the clock changed

The clock writes its own rows. For environment state it adds a row with an
empty `bundle_id` beside the row you seeded, and changes only that one. Rules
on the server use the clock's row. A raw read of the
`spatial_environment_state` table therefore shows two rows per place after the
first change, and the seeded row can look stale.

A live query shows only the value in force, one row per state and place:

```sh
sk --live query --kind spatial_environment_state --source live --fields '["value_bool","set_by"]'
sk --live query --kind spatial_environment_state --source live --id 'my_world/graph/meadow::my_world/daylight'
```

The id is `<place>::<state_id>`. `set_by` is `world` for a value the clock
wrote and `bundle` for a seeded value. List the jobs and their remaining
repeats with:

```sh
sk --live query --kind autonomy_jobs --source live --fields '["next_fire_at_ms","repeats_remaining"]'
```

The server shows autonomy jobs only to the world operator and the assigned
world owner. Any other caller gets an empty list, which does not mean the
world has no jobs.

Read resources such as stock or energy with `sk get object_state`.

## Applying a time file again

[`r_apply_world_manifest`](../server/client/reference/reducers/r_apply_world_manifest.md)
and [`r_apply_manifest_delta`](../server/client/reference/reducers/r_apply_manifest_delta.md)
refuse a manifest whose bytes the world has already applied, with
`MF-APPLY-012`. An edited copy has other bytes and is accepted. It replaces
the bundle's rows, which resets job times, repeat counts and stored stock.
[`r_apply_bundle`](../server/client/reference/reducers/r_apply_bundle.md) does
not make this check. Keep a time file unchanged once it is applied, and add
later changes in a new file.
