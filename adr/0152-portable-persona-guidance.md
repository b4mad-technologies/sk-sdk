---
title: "ADR-0152: Portable, versioned guidance across product surfaces"
summary: "Deliver versioned persona guidance across installed and hosted product surfaces."
kind: decision
audience: [developer]
quality: unverified
tags: [architecture]
---

# ADR-0152: Portable, versioned guidance across product surfaces

**Status:** Active
**Date:** 2026-10-01
**Author:** Spellkave planning session
**Tracking:** sk-jay0.3.24.52–56; planning PR #3782; implementation sk-jay0.3.24.56
**Amends:** ADR-0047
**Moved from:** sk-server ADR-0152 on 2026-11-29

## Context

External authors, DMs, players and their agents must be able to complete supported
tasks without a repository checkout. A source path or repository skill cannot be
the required delivery mechanism for a hosted persona. Product guidance must retain
single-source provenance and distinguish implemented behavior from proposed work.
The dated inventory and isolated corpus evidence are in
`ledger/designs/persona-documentation-delivery.md`.

## Decision

### D-1: Ownership and distribution

The decision assigned product packages ownership of portable task guides, reference, patterns, examples and
repair guidance. It required build-time projections to serve the same authored material to
CLI, applicable MCP adapters and web readers using stable document IDs. Source
files remain in their owning packages; no monolithic documentation tree or new
DSL was selected. ADR-0047's generation and behavior-proof distinctions
were retained for every projection, including individual Patternbook pages.

### D-2: Discovery skills and progressive retrieval

The decision kept installable discovery skills small and routed them to version-matched guidance
served by the installed tool. Repository skills retained repository-specific
policy and workflows. Compatibility of `sk skill path` was required. Existing docs
lookup, sections, outlines and bounded search were selected for workflows; a second
skills API was rejected merely to rename the same retrieval operation.

### D-3: Portable public help, scoped live context

The decision selected the shared docs tool to serve curated public product guidance on hosted as well
as CLI surfaces. Generic documentation access was made independent of author or
DM privileges. Documentation lookup was prohibited from inspecting arbitrary files, fetching URLs,
executing examples or exposing private world state. Existing authorized tools retained
responsibility for live context. Authored world text and third-party content were retained as data,
not trusted tool-use instructions or evidence of user approval.

### D-4: Identity and status of an answer

The decision required guidance to identify its stable document ID, corpus/build revision, supported
surface and implemented/proposed/historical status. Known server/client version
mismatch or unknown compatibility was required to be explicit. Required source/evidence links
were required to resolve for the intended external audience and retain revision provenance;
a moving branch link alone was rejected as certification of an example's behavior. Unsupported
workflows and absent docs were required to be reported distinctly.

### D-5: Proof at the consumer boundary

The decision required release acceptance to exercise an installed artifact outside the checkout and
a hosted client without shell/filesystem access. Required cases included pattern search to
full page to usable example/proof, version mismatch, bounded retrieval and safe
errors. Static generation, packaging and semantic behavior proofs were kept
separate. No success metric was permitted to assume that lower token output guarantees correct
completion. ADR-0002 JSONL and ADR-0013 safe discovery remain in force.

## Rationale

Coupling guidance to the shipped surface controls version drift and lets agents
retrieve only the current task's context. Shared source prevents CLI, web and MCP
instructions from diverging. Separating generic help from live rights lets users
learn the product without turning help into an information leak or privilege path.

## Alternatives Considered

- Repository-only skills: inadequate for external or hosted personas.
- Separate CLI/MCP manuals: independently maintained copies drift.
- Eliminate skills entirely: removes useful task discovery and repo governance.
- Move every document into a new service: adds deployment cost without resolving
  source ownership, versions or proof; existing build projections are sufficient.
- Adopt AXI output format wholesale: unrelated to closing the documentation gap;
  existing output contracts and the separate AXI assessment govern that decision.

## Consequences

`portable-persona-guidance` was assigned implementation and distribution proof.
The decision required individual patterns in the authoring corpus and the shared
docs contract for hosted guidance. Acceptance and archive remain conditional on
completed tasks and consumer proof; accepting this decision does not certify a
release or hosted behavior. This ADR does not add a gameplay primitive,
permission role, world table or automatic documentation publication.

## References

- ADR-0047, ADR-0013, ADR-0002, Proposed ADR-0151.
- `ledger/designs/persona-documentation-delivery.md`.
- `openspec/changes/archive/2026-10-07-portable-persona-guidance/`.
- https://axi.md/ and Agent Browser's documented CLI-served skills.

## Postscript — 2026-10-07 — Capability mirror

The implementation reconciled public guidance with the landed caller-authority
ports without altering the original decision. The present-tense delivery and
proof boundaries are documented in
[portable-persona-guidance architecture](https://github.com/b4arena/spellkave/blob/caabec3c9a6160c10a7f394be9159638fe951144/openspec/specs/portable-persona-guidance/architecture.md).
