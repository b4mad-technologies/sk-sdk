# ADR-0125: Tool Package Graph and Migration Contract for Epic sk-jay0.5.1.21

**Status:** Active
**Date:** 2026-08-26
**Author:** Marcel Hild (via agent)
**Amends:** ADR-0074, ADR-0093
**Moved from:** sk-server ADR-0125 on 2026-11-29

> **Implementation record:** see [the tool-package-graph migration change](https://github.com/b4arena/spellkave/tree/caabec3c9a6160c10a7f394be9159638fe951144/openspec/changes/archive/2026-09-01-tool-package-graph-migration-for-epic-21).

## Context

Epic sk-jay0.5.1.21 replaced the mixed-responsibility
`@spellkave/companion-agent` package with explicit contracts, execution, and
host adapters. The cut must retain shipped Remote MCP and OAuth behaviour,
must not add browser player HTTP or SSE transport, and must leave gameplay and
authoring canon unchanged.

The migration inventory was derived from the old public export map and a
repository search, rather than from a hand-maintained numeric total:

```sh
rg -l --glob '*.{ts,tsx,js,mjs,cjs}' \
  '@spellkave/companion-agent|spellkave-companion-agent' packages apps client
```

The old-owner inventory is the companion-agent root entry and its `./tools`,
`./tool-schemas`, `./tool-registry`, `./query-protocol`, `./live-delta`,
`./world-event-render`, test-helper, and spatial-graph subpaths. Consumers
included MCP, CLI, session, Node-side content and operator hosts, and their
tests. Play and ui-lab are browser integration targets, not migrations of
existing companion-agent imports.

`@spellkave/sdk` remains the browser-and-Node SpacetimeDB world client.
`@spellkave/world-author` remains the authoring-domain owner. The
hosted-player-identity capability remains the source of the existing OAuth
resource-server and public-MCP semantics; it does not own this package-cut
delta.

## Decision

### D-1: Six packages have distinct responsibilities

- `@spellkave/tool-contracts` owns role-neutral tool names, descriptions,
  TypeBox parameter schemas, stable result-contract metadata, execution and
  authorization metadata, and PLAYER/DM/AUTHOR roster membership. Roles are
  be registry metadata, not package boundaries.
- `@spellkave/tool-runtime` owns transport-neutral binding, validation,
  dispatch, result shaping, and shared world-event coordination.
- `@spellkave/tool-player` owns the browser-safe PLAYER and DM execution
  definitions plus their portable observation, query, delta, and WorldEvent
  projection helpers. It consumes injected capabilities and contains no
  session lifecycle, Node, Pi, MCP, or transport implementation.
- `@spellkave/tool-authoring` owns the browser-safe AUTHOR execution
  definitions and authoring orchestration. It consumes the canonical contracts,
  runtime ports, `world-author`, browser-safe `world-map/svg`, and authoring
  wasm; it owns neither an agent-delivery adapter nor a filesystem or SDK host.
- `@spellkave/tool-node` owns Node-only filesystem, path, temporary-file,
  image/raster, local-authoring persistence, and host-telemetry adapters.
- `@spellkave/tool-agent-adapter` owns conversion of shared contracts and
  bound executions to Pi `AgentTool` values, prompt/steer behaviour, and agent
  observability hooks.

`@spellkave/session` owns connection lifecycle, serialized execution, and
Node-capability composition around `tool-player`. `@spellkave/mcp` owns MCP tool descriptors and transport relay; it
delegates execution to session and does not create a second tool runtime.
The old `@spellkave/companion-agent` package was deleted after every live
consumer migrated.

### D-2: Dependencies form this directed acyclic graph

An arrow means “A imports B.” Any edge not listed is forbidden unless this ADR
and the change design are amended.

```text
@spellkave/tool-runtime       -> @spellkave/tool-contracts
@spellkave/tool-player        -> @spellkave/tool-contracts, @spellkave/tool-runtime, @spellkave/sdk, @spellkave/world-author, @spellkave/world-map/svg
@spellkave/tool-authoring     -> @spellkave/tool-contracts, @spellkave/tool-runtime, @spellkave/world-author, @spellkave/world-map/svg
@spellkave/tool-node          -> @spellkave/tool-contracts
@spellkave/tool-node          -> @spellkave/tool-runtime
@spellkave/tool-node/authoring -> @spellkave/tool-authoring (local filesystem target adapter)
@spellkave/tool-node          -> @spellkave/world-map (Node-only asset, raster, and image-result adapter)
@spellkave/tool-node          -> @spellkave/agent-observability (Node-only nested-run emitter adapter)
@spellkave/tool-agent-adapter -> @spellkave/tool-contracts
@spellkave/tool-agent-adapter -> @spellkave/tool-runtime
@spellkave/session            -> @spellkave/tool-contracts
@spellkave/session            -> @spellkave/tool-runtime
@spellkave/session            -> @spellkave/tool-player
@spellkave/session            -> @spellkave/tool-node
@spellkave/session            -> @spellkave/tool-authoring, @spellkave/sdk, @spellkave/agent-observability
@spellkave/session            -> @spellkave/world-author (browser-safe observation-token/domain reuse only)
@spellkave/session            -> @spellkave/world-map (SVG/geometry reads; Node raster remains tool-node)
@spellkave/session/authoring  -> @spellkave/tool-authoring (live SDK target adapter)
@spellkave/mcp                -> @spellkave/tool-contracts, @spellkave/session, @spellkave/sdk, @spellkave/world-map, @spellkave/agent-observability, @spellkave/gateway-identity
@spellkave/cli                -> @spellkave/tool-authoring, @spellkave/tool-node, @spellkave/session, @spellkave/tool-runtime, @spellkave/tool-contracts, @spellkave/sdk, @spellkave/world-author, @spellkave/world-map
@spellkave/mechanics          -> @spellkave/tool-authoring, @spellkave/tool-node, @spellkave/world-author
@spellkave/npc                -> @spellkave/session, @spellkave/tool-runtime, @spellkave/sdk, @spellkave/agent-observability
@spellkave/srd-cc             -> @spellkave/tool-authoring, @spellkave/tool-contracts, @spellkave/tool-node, @spellkave/tool-runtime, @spellkave/session, @spellkave/sdk, @spellkave/world-author, @spellkave/world-map, @spellkave/npc, @spellkave/agent-observability
Pi extension host             -> @spellkave/tool-agent-adapter, @spellkave/tool-authoring, @spellkave/tool-contracts, @spellkave/tool-node, @spellkave/tool-runtime, @spellkave/session, @spellkave/sdk, @spellkave/world-map, @spellkave/agent-observability
apps/play                     -> @spellkave/tool-contracts, @spellkave/tool-runtime, @spellkave/tool-player, @spellkave/tool-authoring, @spellkave/sdk
apps/ui-lab                   -> @spellkave/tool-contracts, @spellkave/tool-authoring
```

`tool-contracts` imports neither `@spellkave/sdk`, SpacetimeDB, Node
built-ins, Pi packages, MCP, nor host adapters. It is the leaf that every
supported host can consume. `@spellkave/sdk` remains independent of all
`tool-*` packages.

The two `tool-node` edges are adapter-only: `world-map` continues to own map
geometry and raster primitives, while `agent-observability` continues to own
the event schema and emitters. `tool-node` only binds those Node surfaces to
runtime capability ports.

The PLAYER/DM package and authoring package are canonical execution owners,
not alternate role registries: both order their definitions from the
contract-owned rosters. The authoring package's 35 definitions remain ordered
by the contract-owned AUTHOR roster.
`tool-node/authoring` composes local file persistence with the injected Node
filesystem port, while `session/authoring` composes the live SDK snapshot and
manifest-delta ports. The additional session edges do not change D-1
ownership. `tool-agent-adapter` owns conversion to Pi `AgentTool` values and
is consumed only by Pi hosts, never by session. `world-author` continues to own validation and authoring
application; session reuses only its browser-safe observation-token/domain
surface. `world-map`
continues to own geometry and SVG rendering; Node raster work remains in
`tool-node`. The retired companion package has no edge in the final graph.
The session import invariant is mechanized by
`packages/spellkave-session/src/__tests__/registry-parity.test.ts`.

### D-3: Runtime is browser-safe through injected ports

`@spellkave/tool-runtime` uses host-provided ports for world sessions,
authoring operations, map/render services, and every Node-only capability. It
does not import Node built-ins, Pi packages, MCP, CLI, or a Node-only subpath.
`tool-node` provides Node port implementations; unsupported browser
composition returns the documented capability error rather than loading a
conditional Node branch.

Runtime ports call only public browser-safe authoring and world-client
seams. They do not reach into tables, generated bindings, or a filesystem
authoring implementation.

### D-4: Platform support follows the graph

| Package or host | Browser | Node | Pi agent |
| --- | :---: | :---: | :---: |
| `@spellkave/tool-contracts` | yes | yes | yes |
| `@spellkave/tool-runtime` | yes, with browser ports | yes, with host ports | yes, through its Node host |
| `@spellkave/tool-player` | yes | yes, with optional Node capabilities | yes, through its Node host |
| `@spellkave/tool-node` | no | yes | available to a Pi host through Node |
| `@spellkave/tool-agent-adapter` | no | yes | yes |
| `@spellkave/sdk` | yes | yes | available to a Pi host through Node |

Pi is treated as a Node consumer target. A browser dependency graph does not
reach `tool-node` or `tool-agent-adapter`.

### D-5: Authoring and world semantics remain world-agnostic

The package cut relocated no fixture identifier, SRD/5e term, closed
gameplay vocabulary, reducer, DSL primitive, or authoring policy. Authoring
continues to use `@spellkave/world-author`'s canonical manifest validation
and apply path; browser authoring uses its browser seam. Tool packages do
not introduce a second validator, direct-table authoring, or product-specific
SRD presentation mapping.

### D-6: Shipped MCP/OAuth and direct Play connectivity remain compatible

MCP tool names, schema serialization, authorization decisions, response and
error envelopes, timeout behaviour, and WorldEvent piggyback behaviour remained
compatible. OAuth resource-server and public-MCP rules remain those in
[hosted-player-identity](https://github.com/b4arena/spellkave/blob/caabec3c9a6160c10a7f394be9159638fe951144/openspec/specs/hosted-player-identity/spec.md);
this ADR cites that capability only as the preserved surface.

Play continues to connect directly through `@spellkave/sdk` and
SpacetimeDB subscriptions and reducers. No player HTTP invoke endpoint, SSE
stream, browser MCP transport, or role-specific result model was added.

### D-7: Spatial shims were retired, not transferred

Bead `sk-adr8.18` retired the companion-agent spatial-graph re-export shim
and direct importers to `@spellkave/world-map`. Neither `tool-contracts` nor a
new tool package received that shim or a replacement compatibility export.
The removal bead depended on that retirement rather than duplicating it.

### D-8: Migration was ordered, observable, and reversible at the package cut

Implementation proceeded through beads `.2` to `.10` in dependency order.
Each slice added an executable gate before moving a host, preserved the
existing state protocol, and record its result in the change artifact. This is
a package refactor, not a persistent-world data migration: deployment preserved
existing worlds, seats, and OAuth claims.

For a persistent deployment, rollback is a revert of affected merged
change PRs followed by compatibility verification. A local `wipe` is not a
rollback procedure for a deployed world. The removal slice has no hidden
re-export fallback.

## Rationale

The directed graph makes browser exclusion auditable and prevents a second
registry source of truth. Ports keep execution portable while making Node and
Pi capabilities explicit. Portable PLAYER/DM execution in `tool-player`,
session-owned serialized hosting, and MCP descriptor/relay ownership preserve
the deployed protocol without turning a delivery adapter into a domain
runtime. Leaving spatial-shim retirement with its existing bead
avoids recreating a deprecated surface during the cut.

## Alternatives Considered

### A: Keep companion-agent with conditional Node or Pi branches

Rejected: browser reachability would remain difficult to prove, and the mixed
package would retain competing ownership of contracts and host adaptation.

### B: Copy role-specific registries into each host

Rejected: role membership is metadata and requires one executable source of
truth, not separate role packages or host lists.

### C: Add HTTP/SSE player transport while touching browser integration

Rejected: this is a package migration. Play's direct SDK/SpacetimeDB path is
the preserved client contract.

### D: Move the spatial re-export shim into tool-contracts

Rejected: `sk-adr8.18` owns its retirement, and a new compatibility location
would extend the deprecated surface.

## References

- Epic and child beads `sk-jay0.5.1.21.2` through `sk-jay0.5.1.21.10`.
- Bead `sk-adr8.18` (spatial-shim retirement).
- [The retired companion package manifest at the migration baseline](https://github.com/b4arena/spellkave/blob/10b065418/packages/spellkave-companion-agent/package.json)
  (old public export map).
- [`packages/spellkave-sdk/package.json`](https://github.com/b4arena/spellkave/blob/caabec3c9a6160c10a7f394be9159638fe951144/packages/spellkave-sdk/package.json)
  (world-client boundary).
- [Hosted player identity](https://github.com/b4arena/spellkave/blob/caabec3c9a6160c10a7f394be9159638fe951144/openspec/specs/hosted-player-identity/spec.md)
  (preserved OAuth/MCP semantics only).
- [ADR-0016](https://github.com/b4mad-technologies/sk-server/blob/main/adr/0016-world-capabilities-no-actor-state-reducers.md),
  [ADR-0018](https://github.com/b4mad-technologies/sk-server/blob/main/adr/0018-no-closed-string-enum-columns.md),
  [ADR-0021](https://github.com/b4mad-technologies/sk-server/blob/main/adr/0021-generic-affordance-substrate.md), and
  [ADR-0025](https://github.com/b4mad-technologies/sk-server/blob/main/adr/0025-manifest-as-authoring-surface.md) (authoring, open-vocabulary,
  Gibson affordance, and manifest-first guardrails).
- [ADR-0074](0074-agent-runtime-and-agent-observability.md) (shared registry
  and agent-adapter boundary).
- [ADR-0099](https://github.com/b4mad-technologies/sk-server/blob/main/adr/0099-hosted-player-mcp-boundary.md) (MCP descriptor/session
  execution boundary).
- [`docs/references.md`](https://github.com/b4arena/spellkave/blob/caabec3c9a6160c10a7f394be9159638fe951144/docs/references.md) (SpacetimeDB client references).
