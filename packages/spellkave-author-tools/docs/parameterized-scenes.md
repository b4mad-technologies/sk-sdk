---
title: "Parameterized scene setup"
summary: "Preview a data package, explicitly stage separate graph and population phases, and inspect partial receipts and cleanup limits."
kind: guide
tags: [scene, blueprint, setup, figures, cleanup, author]
audience: author
---

# Parameterized scenes

Use a scene package to start a named run from an existing empty place blueprint
and existing figure definitions. Each run gets its own graph, node IDs and
figure keys; the rules and catalog definitions remain shared. This prepares
starting state. Play can change it permanently.

## Before you start

Use a fresh published local world and its **local publisher AUTHOR profile**
from [first-world steps 1–2](../../../docs/guides/run-and-test/first-world.md#2-get-a-world-and-an-operatorauthor-profile).
Keep the same project directory, plugin configuration and world root. Replace
`<author-profile>` below with the profile name reported by publish. This recipe
uses the publisher as the caller throughout; recording an AUTHOR profile alone
does not grant a different identity these rights.

In one new scratch directory, run each call below in order: pass its `params`
object as `--json` to its named `tool`, prefixed with
`sk --live --profile <author-profile> --workspace scene-seed`. Check `ok`
after each call. These are staged authoring writes; the apply command below
installs them together.
The spatial vocabulary follows [first-place](first-place.md#build-it-all-author-calls),
without walking rules or a player: the source must stay empty.
The recipe is complete when both stage phases commit. The optional
[Exercise and cleanup](#exercise-and-cleanup) require additional live player
and action setup; this seed creates neither a controlled actor nor an action.

```json
{"tool":"spellkave_define_bundle","params":{"bundle_id":"catalog","depends_on":[],"default_extent_shape_id":"catalog/node","default_extent_params_json":"{\"ball_radius\":0}"}}
```

```json
{"tool":"spellkave_write_rows","params":{"bundle":"catalog","kind":"coordinate_kind_definitions","rows":[{"coordinate_kind_id":"catalog/local","encoding":"GraphLocal"}]}}
```

```json
{"tool":"spellkave_write_rows","params":{"bundle":"catalog","kind":"substrate_definitions","rows":[{"substrate_id":"catalog/ground","coordinate_kind_id":"catalog/local"}]}}
```

```json
{"tool":"spellkave_write_rows","params":{"bundle":"catalog","kind":"area_shape_definitions","rows":[{"shape_id":"catalog/node","geometry":"NodeBall","parameter_schema_json":"{\"ball_radius\":\"u32\"}"}]}}
```

```json
{"tool":"spellkave_write_rows","params":{"bundle":"catalog","kind":"pose_component_definitions","rows":[{"component_id":"elevation","unit":"level_index"}]}}
```

```json
{"tool":"spellkave_write_rows","params":{"bundle":"catalog","kind":"anchor_kind_definitions","rows":[{"kind_id":"place_node","resolution_shape":"PlaceNode","description":"Anchor at an existing place node."}]}}
```

```json
{"tool":"spellkave_author_place","params":{"bundle":"catalog","substrate":"catalog/ground","nodes":[{"id":"catalog/room/entry","name":"Entry","x":0,"y":0}],"edges":[]}}
```

```json
{"tool":"spellkave_define_entity_type","params":{"bundle":"catalog","id":"target","display_name":"Target"}}
```

The `place_node` anchor kind is authored vocabulary, not preloaded world state;
the scene renderer uses it when attaching the generated graph.
`spellkave_author_place` creates `catalog/room` with just node `entry`;
`spellkave_define_entity_type` defines a type without placing an inhabitant.
Do not call `spellkave_place` on this source. Before adding the destination,
preserve the complete authored catalog payload:

```sh
cp scene-seed/manifest.toml catalog.toml
```

This is the resolved dependency TOML, including the bundle header, spatial
vocabulary, empty graph and target definition. The catalog is self-contained:
it has no content-bundle dependencies. Preserve this authored file rather than
using live export for the closure: live export does not reconstruct all spatial
vocabulary. A different catalog needs its complete dependency closure too.

Now run this final authoring call with the **same prefix and workspace**:

```json
{"tool":"spellkave_define_bundle","params":{"bundle_id":"trials","display_name":"target-room","author":"scene","version":"1.0.0","depends_on":["catalog"],"default_extent_shape_id":"catalog/node","default_extent_params_json":"{\"ball_radius\":0}"}}
```

The trials header deliberately matches the scene renderer: display name
`target-room`, author `scene`, version `1.0.0`, dependency `catalog`, and the
source bundle's default extent. A caller without header-edit authority must
keep that header unchanged; changing it is an independently admitted bundle
write. Apply both bundles together:

```sh
sk --live --profile <author-profile> --workspace scene-seed spellkave_apply_manifest_delta
```

Do not include trials in the scene dependency payloads: it is the destination
owner, not a dependency.

For this local publisher path, publisher admission supplies Internal source
read, destination apply/header writes and placement authority; no role binding
or author presence is needed. A delegated caller instead needs complete Internal
read coverage of the source and its related rows, admitted writes on destination
rows and its Bundle claim, plus placement coverage of the anchor and generated
descendant (graph ownership or an admitted PlaceGraph binding). A Bundle claim
alone does not establish placement coverage. See [roles](../../spellkave-world-manifest/docs/roles.md)
and [grants](grants.md) before using a different caller. The live preview below
checks source admission and emptiness; the stage receipt checks both mutation
phases. Offline validation alone proves neither authority check.

## Inspect, render, then explicitly stage

Save this package as `scene.json` in the same directory. It is JSON data, not a
template program:

```json
{
  "format": "spellkave-scene/v1",
  "id": "target-room",
  "version": "1.0.0",
  "bundle_id": "trials",
  "blueprint_id": "catalog/room",
  "dependencies": ["catalog"],
  "figures": [{
    "key": "targets", "entity_def_id": "catalog/target",
    "node_local_id": "entry", "kind": "npc", "name": "Target",
    "default_count": 1, "max_count": 4
  }]
}
```

Supply `values` such as `{"anchor_id":"catalog/room/entry","counts":{"targets":2},"bearing_deg":90}`,
`setup_name` such as `trial-b`, and `dependencies` containing resolved TOML
payloads. Include the dependency closure required by the existing manifest
validator, including dependent bundle headers. Setup names use 1–64 lowercase
letters, digits, dot, underscore or hyphen. Count groups are declared by the
package, with at most 128 figures in total. Unknown package/value fields,
unresolved references and dependency collisions refuse before mutation.

With jq available, assemble the payload using the saved catalog TOML, then
render offline and preview live **in this order**. `dependencies` contains TOML
strings, not paths; `--json` avoids shell list parsing:

```sh
jq -n --slurpfile package scene.json --rawfile catalog catalog.toml \
  '{package: $package[0], setup_name: "trial-b",
    values: {anchor_id: "catalog/room/entry", counts: {targets: 2}, bearing_deg: 90},
    dependencies: [$catalog]}' > render-input.json
sk --format json render_scene --json "$(cat render-input.json)" > offline-plan.json
sk --live --profile <author-profile> --format json render_scene \
  --json "$(cat render-input.json)" > preview.json
```

Require `ok: true` in both results. The returned `details.plan` includes package
and dependency digests, normalized values, generated references, ordinary TOML
phases and validation closure. The live plan also has `source_review` pinning
the caller, endpoint, world-instance identity and exact empty-source snapshot.
Inspect that review and the generated graph `trials/trial-b`, node
`trials/trial-b/entry` and two figure keys before proceeding. A successful live
preview proves admitted complete source reading and an empty source at that
snapshot. Offline validation cannot authorize staging.

After reviewing the live plan, build the stage request from that **unmodified**
plan and its reviewed world instance, then explicitly stage it:

```sh
jq '{plan: .details.plan,
     expected_world_instance_id: .details.plan.source_review.world_instance_id}' \
  preview.json > stage-input.json
sk --live --profile <author-profile> --format json stage_scene \
  --json "$(cat stage-input.json)" > receipt.json
```

Require `details.ok: true` and both phase outcomes `committed`; read the
receipt as described below before any retry. Do not stage the offline plan.
The same AUTHOR payloads are `spellkave_render_scene` and
`spellkave_stage_scene` over a supporting MCP caller connection. Supply
payloads directly; these tools do not accept gateway filesystem paths. CLI
`--json` avoids shell list parsing for TOML dependency arrays. The server must
support source projection protocol 1; unavailable or incomplete source reads
refuse without a publisher credential fallback. `MF-APPLY-052` is the allocated
scene-source precondition refusal: the source is unavailable, incomplete,
changed or inhabited; the instance name is used; or the graph-only envelope is
unsupported. Inspect current state and preview again before deciding to retry.
Earlier authority, seal and world-instance failures keep their existing codes.
`MF-APPLY-050` and `MF-APPLY-051` remain unassigned.

## Read the receipt before doing anything else

Graph creation and explicit population are separate admitted phases. The graph
phase rechecks the reviewed digest and absence of inhabitants atomically with
all graph clone writes. A source containing any entity or positioned actor is
ineligible, including a player carrying an identity. Nodes, edges, gates,
movement defaults, authored traces, spatial niches and the source seal are
pinned. The bounded projection fails closed rather than certifying a truncated
source. Both phases carry the reviewed world-instance identity through enqueue
and drain; a reset invalidates queued work and previews.

A receipt lists each phase as `committed`, `refused` or `unknown`, preserves
the generated graph/node/figure keys and never reports partial success as full
success. Runtime figure IDs are included when subsequent authorized inspection
can observe them; unavailable inspection is explicit. It reports
`controllable: false`: placing an entity definition does not assign an actor,
identity, driver, consent offer or role. Use your already controlled actor or
an existing explicitly admitted controller association to exercise targets.

Inspect with `sk --live --profile <author-profile> spellkave_get --kind entities --key <figure-key>`
and `sk --live --profile <author-profile> spellkave_describe --key <figure-key>`
before retrying. A repeated setup name refuses while its graph exists; it does not reset or
reconcile the run. After a disconnect, inspect current graph and figures before
making another decision. Automatic retries of a non-idempotent graph phase
are unsafe even when its response was lost.

## Exercise and cleanup

**Optional; requires additional live setup.** Stop after staging if you followed
only this recipe from an empty world. A publisher AUTHOR profile and scene
figures do not provide a player seat or playable actions.

For exercise, first prepare a body outside `catalog/room` and claim it with a
separate player profile on this running published world. Follow
[first-world steps 4–5](../../../docs/guides/run-and-test/first-world.md#4-ask-the-dm-to-author-a-body)
for body authoring and seat creation. [First-place](first-place.md#build-it-all-author-calls)
shows a complete capability, niche, action and player setup. Its mark action
targets a place node; it is not an attack against the scene's entities. To
exercise a scene target, additionally author and apply an action accepting that
target kind, grant its required capability to your body, and attach its niche
at the intended location. Arrange admitted positioning/range for that body and
target without inhabiting the source blueprint before staging.

Use the **player profile** for player calls. Select its controlled actor,
inspect its available actions, and use an observed action ID and typed target
with `sk --profile <player-profile> manipulate`. Inspect the returned
`provenance_id` with `sk --profile <player-profile> self_states --kind evaluation --provenance-id <id>`,
as described in [rule-bench](rule-bench.md).
Scene tools do not heal, respawn or monitor defeated figures. A new setup name
starts a new run; it does not change a previous figure's runtime state.

**Cleanup also requires additional setup.** This recipe creates no Despawn
action, so the seed alone cannot perform the graph cleanup described here.
Only proceed with an authored, applied and currently admitted action/effect
using [graph Despawn](../../spellkave-world-manifest/docs/interaction-dsl-and-world-authoring.md#spawn-and-despawn-effects)
with a literal `place_graph` target ref naming `trials/trial-b`, plus a controlled
actor able to invoke it. Cleanup needs current authority and inspection of
references and occupants. Keep `catalog/room/entry` as a surviving external
anchor; do not remove the catalog bundle as part of this graph cleanup.
Graph Despawn, where its surviving anchor and authorization admit it,
updates occupants' entity locations to that anchor. Inspect those entities afterward and report
them as survivors; graph absence is not body absence. Before removing a scene
graph, inspect its current anchor: a cloned entry node belongs to the graph and
will be removed with it. An admitted ordinary author edit can select a surviving
external node first. Separate live cleanup evidence made that choice, executed
an additionally authored Despawn primitive and checked the surviving bodies;
those extra authoring steps are not part of this seed. That evidence also found
that an occupant's `actor_spatial_location` can retain its
deleted node after this entity-location update. That existing cleanup defect is
open; spatial cleanup is incomplete, so inspect both
location components and avoid treating graph removal as a coherent reset.
Runtime spawns, carried
loot, events and graph satellites may remain outside applyset memory. Existing
entity retractions and other admitted acts apply their own live-reference
checks. A receipt supplies references, never deletion authority; a matching
name prefix is not cleanup ownership. The receipt always reports cleanup
coverage as unknown and complete teardown as false. There is no one-shot
uninstall, automatic reset or recorded-proof replay in this workflow.

The installed CLI and HTTP MCP caller-daemon scenarios are verified in local
captures, with reproduction and limits (internal record, not in this repository).
Queued source drift, late player arrival and a real world reset have separate
live proofs. CLI/MCP captures use synthetic local worlds; external client
authentication and unaided discovery remain unverified. Final portable evidence
publication is separate work.
