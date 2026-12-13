---
title: "ADR-0015: Creation + Inspection Primitives Per Persistent Table"
summary: "Require creation and inspection primitives for persistent tables."
kind: decision
audience: [developer]
quality: unverified
tags: [architecture]
---

# ADR-0015: Creation + Inspection Primitives Per Persistent Table

**Status:** Active
**Date:** 2026-04-27
**Author:** spatial-world-model capability PR
**Moved from:** sk-server ADR-0015 on 2026-11-29

## Context

The `spatial-world-model` capability, as the first production consumer
of [ADR-0002 D-1](https://github.com/b4mad-technologies/sk-server/blob/main/adr/0002-agent-observability-contract.md), required a
strict reading of what D-1's "subcommand path under `spellkave <noun>`"
obligation actually demands when a new persistent table lands. The
loose reading — "ship `status` and call it good" — leaves agents
unable to *create* test fixtures via the CLI surface and unable to
*inspect* a single row by id, which defeats the cold-start operator
loop the contract was meant to enable.

## Decision

### D-1: Subcommand Obligation Means Both Creation and Inspection Primitives

ADR-0002 D-1's "subcommand" obligation is satisfied only when **both**
a creation primitive and an inspection primitive (`list` plus, where
row-meaningful, `inspect`) ship for a new persistent table in the same
PR.

Per-table review uses a completeness audit grid: **create / list /
inspect / update / delete / doctor**. Reviewers block PRs that ship a
new persistent table with any cell unfilled (subject to the ADR-0014
two-PR staging exception when its mechanical gate is honored).

## Rationale

This is a strict reading of ADR-0002 D-1, not an amendment. ADR-0002
D-1's body is unchanged. What this ADR adds is the *operational test*
reviewers apply to determine whether D-1's "subcommand" obligation has
been met for a given table.

Without the audit grid, "subcommand path" was being read as "any one
subcommand is enough" — which produced tables observable only as a
collective list, with no way to script fixture creation or inspect a
single row. Both gaps directly defeat D-1's stated purpose ("cold-start
agents productive in one command").

## References

- [ADR-0002](https://github.com/b4mad-technologies/sk-server/blob/main/adr/0002-agent-observability-contract.md) — D-1 whose
  "subcommand" obligation this clarifies
- [ADR-0014](https://github.com/b4mad-technologies/sk-meta/blob/main/adr/0014-two-pr-staging-exception-observability.md) — the
  permitted staging exception that interacts with this audit grid
