---
title: "Decision records"
summary: "Find architecture decision records and understand their historical scope."
kind: overview
audience: [maintainer]
quality: unverified
tags: [architecture]
---

# Decision records

Architecture decisions about the subject of this repository. Source
comments cite them as `ADR-nnnn`.

The records were written in the Spellkave monorepo and kept in sk-server
after the repository split. They moved here on 2026-11-29, because each
decision belongs to the repository whose code it governs. A record keeps
its number and its file name. The numbers are shared by all Spellkave
repositories, so a number missing from this list is a record of another
repository; most are in sk-server, which is private.

A record states why a decision was made and what was true on its date. It
is not updated when the code changes. Paths in a record name the monorepo
layout of its date. A link to sk-server or to the frozen monorepo needs
access to that repository.

| ADR | Title | Status |
| --- | --- | --- |
| [0015](0015-creation-inspection-primitives-per-table.md) | Creation + Inspection Primitives Per Persistent Table | Active |
| [0047](0047-authoring-corpus-single-source-and-drift-guards.md) | Authoring corpus — single source per edge, drift guarded mechanically | Active |
| [0072](0072-one-authoring-engine-library-owns-composition.md) | One Authoring Engine — the world-author Library Owns Composition, the CLI Is Instrumentation | Active |
| [0074](0074-agent-runtime-and-agent-observability.md) | Layered Agent Runtime and Unified Agent Observability | Active |
| [0083](0083-push-based-context-staged-rollout.md) | Push-Based Context for Companion Agents — Staged Rollout from Poll Tool to Genuine Push | History |
| [0103](0103-elevated-npc-seat-and-session-setup-hooks.md) | Elevated NPC Seat — One Connection per NPC, Apply as a Privileged Port | History |
| [0111](0111-gateway-trust-boundary.md) | Explicit Gateway Trust Boundary | Active |
| [0123](0123-osm-projection-of-the-place-graph.md) | OSM Projection of the Place Graph | Active |
| [0125](0125-tool-package-graph-migration-contract.md) | Tool Package Graph and Migration Contract for Epic sk-jay0.5.1.21 | Active |
| [0144](0144-sk-command-structure.md) | `sk` command structure — one CLI with a Kubernetes-shaped mental model and TypeScript plugins | Active |
| [0152](0152-portable-persona-guidance.md) | Portable, versioned guidance across product surfaces | Active |
| [0158](0158-live-tests-own-time-and-waits.md) | Live tests own time and waits | Active |
| [0180](0180-owner-mode-and-core-world-noun.md) | Owner mode and the core sk world noun | Proposed |

## Links to private repositories

The frozen records retain links to `sk-server`, `sk-meta`, `sk-npc-host` and
`sk-operations` under `b4mad-technologies`, and to the former
`b4arena/spellkave` monorepo. These repositories are private; their link
targets are not reachable by outside readers. The links preserve the
records' historical context. The docs gate rejects these targets outside
its explicit list of frozen records.
