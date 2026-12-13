---
title: "ADR-0125: Tool Package Graph and Migration Contract for Epic sk-jay0.5.1.21"
summary: "Record package responsibilities and compatibility constraints for the tool graph migration."
kind: decision
audience: [developer]
quality: unverified
tags: [architecture]
---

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

`@spellkave/world-client` remains the browser-and-Node SpacetimeDB world client.
`@spellkave/world-manifest` remains the authoring-domain owner. The
hosted-player-identity capability remains the source of the existing OAuth
resource-server and public-MCP semantics; it does not own this package-cut
delta.

## Decision

### D-1: Fourteen packages have distinct responsibilities

- `@spellkave/tool-contracts` owns role-neutral tool names, descriptions,
  TypeBox parameter schemas, stable result-contract metadata, execution and
  authorization metadata, and PLAYER/DM/AUTHOR roster membership.
  `@spellkave/tool-contracts/runtime` owns transport-neutral binding,
  validation, dispatch, result shaping, and world-event coordination.
- `@spellkave/play-tools` owns the browser-safe PLAYER and DM execution
  definitions and their portable observation, query, delta, and WorldEvent
  projection helpers. It takes injected capabilities and is independent of
  session lifecycle, Node, Pi, MCP, and transport.
- `@spellkave/author-tools` and `@spellkave/author-tools/browser` expose
  browser-safe AUTHOR execution and orchestration. The `/node` and
  `/node/authoring` subpaths provide filesystem, temporary-file, raster,
  local-authoring persistence, and host-telemetry adapters.
- `@spellkave/host` owns connection lifecycle and serialized execution.
  `@spellkave/host/player-tools` composes PLAYER and DM execution with
  Node capabilities. `@spellkave/host/authoring` composes the live SDK
  snapshot and manifest-delta ports.
- `@spellkave/player-mcp` owns MCP descriptors and transport relay and
  delegates execution to `@spellkave/host`. Its `/identity` subpath owns gateway
  identity, authentication, rate limiting, and the world catalog.
  Its source directory is `packages/spellkave-player-mcp`, matching the npm name.
- `@spellkave/live-test-kit` owns optional live-test lanes, fixtures and
  observation helpers. Production programs do not import it; package tests
  may use it only in the live lanes admitted by the graph policy.
- `@spellkave/scenario-kit` owns Gherkin suite setup, narration, CLI/endpoint
  runners and documentation generation. Its `behaviour-docs` binary keeps
  its command name.
- `@spellkave/world-model` is the dependency-free shared leaf for world
  events, act results, geometry, instance-read ports and shared metadata/types.
- `@spellkave/world-client` owns the browser/Node world client, snapshots,
  read models and bindings seam. Its `/testing` subpath provides offline
  snapshot/refusal fixtures for package tests.
- `@spellkave/world-manifest` owns typed manifest construction, validation,
  file-oriented tooling, the authoring corpus and offline NPC/DM document
  compilers that derive manifest metadata/read-authority fragments.

- `@spellkave/world-map` owns spatial geometry, projections and map rendering.
- `@spellkave/agent-observability` owns agent telemetry envelopes and OTLP sinks.
- `@spellkave/cli-plugin` owns CLI plugin contracts and registration helpers.
- `@spellkave/cli` is the command-line program; `@spellkave/player-mcp` is
  the MCP program. Programs compose the host and domain packages above.

These are the final fourteen workspace packages. Every directory is
`packages/spellkave-<name>`, matching its npm package name. Package roles
remain PLAYER, DM and AUTHOR roster labels; they do not name packages.

The contracts package owns the role rosters. Both canonical execution
surfaces order their definitions from those rosters.

### D-2: Dependencies form a directed acyclic graph

The executable source of truth is [the allowed production and test edges](../scripts/package-graph.allowed.mjs), enforced transitively by `pnpm graph:check` in `docs:check` and CI.

The table lists direct production workspace dependencies across all fourteen
packages. Browser and Node exports have different transitive reachability.

| Package | Direct workspace dependencies |
| --- | --- |
| `@spellkave/agent-observability` | — |
| `@spellkave/author-tools` | `@spellkave/agent-observability`, `@spellkave/tool-contracts`, `@spellkave/world-manifest`, `@spellkave/world-map`, `@spellkave/world-model` |
| `@spellkave/cli` | `@spellkave/author-tools`, `@spellkave/cli-plugin`, `@spellkave/host`, `@spellkave/tool-contracts`, `@spellkave/world-client`, `@spellkave/world-manifest`, `@spellkave/world-map`, `@spellkave/world-model` |
| `@spellkave/cli-plugin` | `@spellkave/tool-contracts` (roster-free operation subpath) |
| `@spellkave/host` | `@spellkave/agent-observability`, `@spellkave/author-tools`, `@spellkave/play-tools`, `@spellkave/tool-contracts`, `@spellkave/world-client`, `@spellkave/world-manifest`, `@spellkave/world-map`, `@spellkave/world-model` |
| `@spellkave/live-test-kit` | `@spellkave/world-client` |
| `@spellkave/play-tools` | `@spellkave/tool-contracts`, `@spellkave/world-client`, `@spellkave/world-map`, `@spellkave/world-model` |
| `@spellkave/player-mcp` | `@spellkave/agent-observability`, `@spellkave/host`, `@spellkave/tool-contracts`, `@spellkave/world-client`, `@spellkave/world-map` |
| `@spellkave/scenario-kit` | — |
| `@spellkave/tool-contracts` | `@spellkave/world-model` |
| `@spellkave/world-client` | `@spellkave/world-model` |
| `@spellkave/world-manifest` | `@spellkave/world-model` |
| `@spellkave/world-map` | `@spellkave/world-model` |
| `@spellkave/world-model` | — |

Only `@spellkave/world-client` imports the external `@spellkave/bindings` package.
Rows without workspace edges may still declare third-party dependencies; the table
covers workspace edges only.

`world-model` remains a shared leaf. `@spellkave/world-client` remains independent of
tool packages and owns the bindings dependency. Contracts and runtime stay
free of SDK, world-manifest, SpacetimeDB, Node, Pi, MCP, and host adapter imports.
The authoring browser surfaces exclude their Node adapters, including
relative imports. Portable PLAYER/DM execution excludes session lifecycle
and host modules. The play-tools package must not depend on host,
author-tools or world-manifest; its offline tests use SDK testing fixtures.

The Node authoring adapters bind map raster and observability primitives to
runtime ports. Map geometry and rendering remain with `world-map`.
`world-manifest` continues to own validation and authoring application.
Browser resolution gates and forbidden-import tests cover the subpaths.
The host registry parity test keeps its daemon dispatch registry-driven.

### D-3: Runtime is browser-safe through injected ports

`@spellkave/tool-contracts/runtime` uses host-provided ports for world
sessions, authoring operations, map/render services, and Node capabilities.
`@spellkave/author-tools/node` provides Node port implementations.
Unsupported browser composition returns the documented capability error.
Runtime ports call public authoring and world-client seams.

### D-4: Platform support follows the entry points

| Entry point | Browser | Node |
| --- | :---: | :---: |
| `@spellkave/tool-contracts`, `@spellkave/tool-contracts/runtime` | yes | yes |
| `@spellkave/author-tools`, `@spellkave/author-tools/browser` | yes | yes |
| `@spellkave/author-tools/node`, `@spellkave/author-tools/node/authoring` | no | yes |
| `@spellkave/host`, `@spellkave/play-tools` | yes | yes |
| `@spellkave/host/node`, `@spellkave/host/player-tools` | no | yes |
| `@spellkave/world-client` | yes | yes |

Pi hosts use the Node surfaces.

### D-5: Authoring and world semantics remain world-agnostic

The package cut relocated no fixture identifier, SRD/5e term, closed
gameplay vocabulary, reducer, DSL primitive, or authoring policy. Authoring
continues to use `@spellkave/world-manifest`'s canonical manifest validation
and apply path; browser authoring uses its browser seam. Tool packages do
not introduce a second validator, direct-table authoring, or product-specific
SRD presentation mapping.

### D-6: Shipped MCP/OAuth and direct Play connectivity remain compatible

MCP tool names, schema serialization, authorization decisions, response and
error envelopes, timeout behaviour, and WorldEvent piggyback behaviour remained
compatible. OAuth resource-server and public-MCP rules remain those in
[hosted-player-identity](https://github.com/b4arena/spellkave/blob/caabec3c9a6160c10a7f394be9159638fe951144/openspec/specs/hosted-player-identity/spec.md);
this ADR cites that capability only as the preserved surface.

Play continues to connect directly through `@spellkave/world-client` and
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
Pi capabilities explicit. Portable PLAYER/DM execution in `play-tools`,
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
- [`packages/spellkave-world-client/package.json`](https://github.com/b4arena/spellkave/blob/caabec3c9a6160c10a7f394be9159638fe951144/packages/spellkave-world-client/package.json)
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
- [ADR-0099](https://github.com/b4mad-technologies/sk-meta/blob/main/adr/0099-hosted-player-mcp-boundary.md) (MCP descriptor/session
  execution boundary).
- [`docs/references.md`](https://github.com/b4arena/spellkave/blob/caabec3c9a6160c10a7f394be9159638fe951144/docs/references.md) (SpacetimeDB client references).

## Postscript — 2026-12-01 — SDK package layout

The companion package in the context and alternatives is the migration
baseline. Use the entry points in D-1 and the [generated package map](../docs/reference/packages.md)
for current package ownership.
