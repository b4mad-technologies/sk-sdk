---
title: "Actorless session map export"
summary: "Explain actorless map export through authenticated session bindings."
kind: concept
audience: [developer]
quality: unverified
tags: [maps]
---

# Actorless session map export

The session registry owns map projection per authenticated credential channel.
No actor attachment, roster routing, world-event cursor or mutation queue is
involved. The gateway OSM, Overpass, tiles and world-art routes now use this port with
the verified request bearer. The old operator connection/token resolver and
slug-only live caches are removed. A schema gate rejects runtime SDK connect
imports/re-exports in MCP, including aliases, namespaces and dynamic imports.

A Node host opts in explicitly:

```ts
import { createWorldBindingRegistry, createActorlessMapPorts,
  type WorldTarget, type WorldCredential, type MapExportHeader } from "@spellkave/host";
import { projectMapInWorker } from "@spellkave/host/node";

const registry = createWorldBindingRegistry({ map: { project: projectMapInWorker } });
const maps = createActorlessMapPorts(registry);
async function readMap(target: WorldTarget, credential: WorldCredential, previous?: MapExportHeader) {
  return maps.mapExport(target, credential, {
    if_generation: previous?.generation,
    if_revision: previous?.revision,
  });
}
```

`credential` is the caller's explicit bearer and expiry bound, resolved by the
host. Missing credentials fail closed. No gateway/operator fallback exists.
The map port acquires and hydrates `MAP_READER_MANIFEST` before calling the
lease's `mapExport`. Direct lease calls without that reader union or without a
configured projection port fail with **map_unavailable**.

Every successful reply includes `scope`, `authenticated_identity`, `generation`,
`revision`, `lease_expiry` (epoch milliseconds) and `satellite_allowed`. When both
conditional fields match a current cached export, `unchanged: true` omits the
payload. Otherwise `unchanged: false` includes `doc`, `backdrops`, `manifest`,
`admitted_assets` and `built_at`. Exports are immutable JSON-safe values; decimal
strings preserve large identifiers and H3 cells. Tick is a safe JSON integer.
Map generation is an opaque random UUID, distinct from the registry lease's
numeric generation; a new cache after host restart cannot match an old client
validator. Revision counts relevant invalidations within that map generation.

The actor/tactical map tool and this projector share `readPlaceTopology` and
`readMapLayers` through one pure geometry reader; roster occupancy and SVG/JPEG
composition remain in the actor tool.

Caller scope means exactly the view rows delivered by the server, including its
apply-authority topology policy. It does not promise a client-side perception
filter. Publisher recognition reuses PR #37's `session.readsAsPublisher` after
SDK readiness. The publisher SQL reader uses `session.authenticatedToken`, with
that channel's original explicit bearer as the same fallback PR #37 uses.
It never uses a JWT role or catalog ownership to widen scope.

Publisher reads use fixed `SELECT *` statements over **raw_place_node**,
**raw_place_edge**, **raw_place_graph_definition**, **raw_map_layer**,
**raw_metadata_attachment**, **raw_spatial_environment_state**,
**raw_spatial_niche_attachment**, plus ordinary `substrate_definition`,
`place_edge_affordance`, `niche_definition` and `world_time`. Raw names never
enter subscription manifests. SDK publisher SQL decodes the SATS products,
options, sums, timestamps and large integers; its snake_case rows feed the map
input directly. Three statements may run concurrently. These statements are
independent snapshots, so the resulting export is not transactionally atomic.

A publisher snapshot expires 30 seconds from build start, including SQL and
projection time. Failure or timeout returns **map_unavailable**; there is no stale
or caller-view fallback labelled full. Relevant row updates, subscription apply,
config changes and connection generation changes invalidate immediately. A
withdrawn row cannot survive via a conditional reply or a late build result.
An interrupted build retries once for all coalesced waiters within the original
30-second budget. A second interruption returns HTTP 503 with Retry-After: 1;
SQL failures do not trigger this churn retry. The HTTP adapter also revalidates
generation/revision after asynchronous file/index work and discards late data.
World-time ticks alone do not invalidate geometry: tick/time describe the built
snapshot. Caller snapshots otherwise remain valid until a relevant update or
credential/channel invalidation.

Caches belong to individual registry entries: canonical world, handshake
identity, exact credential channel, scope and connection generation. Cached
exports do not retain leases or prevent idle/LRU eviction. Expiry, disconnect
and registry close clear the cache and reject pending callers. Two builds may
run process-wide, one per channel, with at most 32 coalesced readers per channel;
overload returns **map_busy**. Builds have a 30-second cancellation deadline,
25,000 input rows and 8 MiB each for serialized input/output. SQL work retains
capacity until all dispatched statements settle. Node projection runs in a
worker that terminates before releasing its slot. Other hosts must inject a
yielding/off-thread projection port that honors cancellation.

**assetAdmission** checks the same current export and reports the scope and
validators with `admitted`. Only an exact normalized `map_layer` module/path is
admitted, including a layer whose graph is not yet placed. Absolute paths,
traversal segments, URL escapes and ambiguous URL characters are rejected;
separators are normalized. PMTiles layer references require publisher scope.
`satellite_allowed` expresses publisher policy without inspecting installed
files. The session core performs no filesystem reads. The HTTP adapter uses
the same normalization, checks assetAdmission before file resolution (including
HEAD/range/conditional requests), enforces real file containment, and restricts
satellite/style advertisement to publishers. Every resolved successful map/art
response carries X-Spellkave-Map-Scope, private,no-store and Vary:
Authorization,Origin; CORS exposes scope and validators. Authentication failures
carry no map scope or data. Derived indexes use world/actual identity/scope/
generation/revision keys, at most 64 entries, with live validation on every read. Generic authenticated fonts and
libraries are separate infrastructure. No pixel fog or tile encoding is added.

Tests use contract-derived `snapshotDbFromRows` fixtures and an injected SQL
reader; the worker test also runs the pure exporter offline. Real server SQL
schema expansion, auth interoperability, subscription retraction ordering and
map latency are **not verified** here. Disabled live/local-node tests are not
changed or run.
