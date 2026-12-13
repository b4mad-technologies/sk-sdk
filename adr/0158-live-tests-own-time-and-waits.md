---
title: "ADR: Live tests own time and waits"
summary: "Assign time control and waits to live tests."
kind: decision
audience: [developer]
quality: unverified
tags: [architecture]
---

# ADR: Live tests own time and waits

**Status:** Active
**Date:** 2026-10-09
**Author:** durandom (operator decisions of 2026-10-09; drafted with an agent)
**GitHub Issue:** none (bead sk-jay0.7.123.20.34; change `openspec/changes/archive/2026-10-11-live-test-pattern-library`)
**Amends:** ADR-0080, ADR-0065
**Moved from:** sk-server ADR-0158 on 2026-11-29

> **Live rules:** the binding rules live in
> [`.agents/skills/sk-tests/references/principles.md`](https://github.com/b4arena/spellkave/blob/caabec3c9a6160c10a7f394be9159638fe951144/.agents/skills/sk-tests/references/principles.md)
> (rules 8-10) and in the capability spec `openspec/specs/live-test-patterns/spec.md`
> (synced from the change when it is archived). This file records why.

---

## Context

The 2026-10-09 sweep classified 488 TypeScript live test cases
(`ledger/test-triage/2026-10-09-sweep.jsonl`). It found three cost drivers:

- 309 of 576 raw cases wait by polling or wall-clock (`waitFor`,
  `waitForEvent`, sleeps, deadline loops); only 38 use the existing
  `syncConnection` barrier.
- 31 loops run over 10 iterations (seat steps, `rAdvanceTurn`, drive loops),
  and 5 cases call `manualTick` more than 10 times. Tests play the world
  forward to the state they assert on.
- Dice claims are forced by seeding the DB-wide RNG (`setTestRng`), which is a
  global write, or proven by retrying a roll until a branch appears.

ADR-0080 D-3 item 1 names one world-acquisition pattern per tier:
fresh-DB-per-test for T2 Rust contract tests, a shared seeded world for T3.
The one-DB-per-package maxim (sk-jay0.7.123.20.25) and the scene helper
(`scene()`, PR #4037) already move TypeScript live tests onto one seeded DB
per package run. They do not say who owns the clock, how a test waits, or how
a test proves a roll.

## Decision

### D-1: Tests own time: at most ten world-advancing steps per test

A live test makes at most ten world-advancing steps: `manualTick`,
`manualTicks` (N steps), `advanceTurn`, `castAction`, `advanceSessionTurn`,
`agentStep`, and each pattern action that calls none of these (the helpers a
pattern action calls count one by one, so a loop inside it is bounded too). It reaches the state it asserts on by
constructing it (scene fixture, manifest delta, setup reducer) instead of
playing the world forward; the step budget below bounds how far it can. The `@spellkave/live-test-kit` helpers count the steps
per test and throw before dispatch at step eleven. A playthrough (a fight to
the end, a full quest) is marked `// live-lane: smoke` and runs in a
`test:smoke` cadence with the counter off.

### D-2: Tests wait on the sync barrier, never by polling or wall-clock

After an action, a test calls `syncConnection` on each connection it reads
and asserts on the subscribed cache synchronously. In live test files of
packages opted into the pattern API, `waitFor`, `waitForEvent`, sleeps,
`setTimeout` and `Date.now() +` deadlines are not used. An external async actor is
stepped with `agentStep`. A test whose subject is the wall-clock scheduler
carries `// live-subject: scheduler: <reason>`. A test that drives a pinned
predecessor module, which has no `debug_sync_marker` reducer, carries
`// predecessor-module: <reason>` and may wait with `waitForEvent`; that
marker exempts it from this rule only (operator decision, 2026-10-09).
`// lifecycle-proof:` does not exempt from this rule.

### D-3: Dice tests are luck-tolerant; branch math is offline

A live test in a package opted into the pattern API does not seed the
DB-wide RNG. It reads the draw the engine recorded in `evaluation_provenance` and asserts that the verdict and the
effects are consistent with that draw (`luckTolerant`). A claim that one
branch exists (a natural 20 is a critical hit) is proven offline against the
resolver with a given face.

### D-4: Turn and clock advances run in the serial final phase

Every helper that advances the world clock or a session turn is a global
write: the clock is world-global, and a session turn writes the world-global
`turn_state` row. A test that uses one carries `// live-phase: final` and
runs in the serial final phase of the same run on the same DB. Per-session
turn state, which would let turn-driven tests run in parallel, is a separate
server change.

### D-5: World acquisition for TypeScript live tests (amends ADR-0080 D-3.1)

Every TypeScript live test, T2 as well as T3, acquires its world the same
way: one DB per package run, seeded once, a private prefixed `scene()` per
test, and global mutations in the serial final phase on the same DB.
Fresh-DB-per-test stays only for the Rust T2 contract tests, whose own
decision is deferred. A DB-lifecycle proof (migration, rollback, fresh
bootstrap) carries `// lifecycle-proof: <reason>`.

### D-6: `test:smoke` is a cadence, not a tier

The smoke lane holds playthroughs. It is not a sixth tier and not a gating
lane: a red smoke run says "a long playthrough broke", which the fast lane's
claims already narrow down. Until a nightly workflow exists, packages run it
by hand through their `test:smoke` script.

## Rationale

Waits and step loops are where live time goes, and they are also where
flakes come from: a poll races the subscription, and every extra tick is
another chance for a scheduled job to interleave. Owning time (D-1, D-4) and
waiting on a barrier (D-2) make a live test as long as its one claim, not as
long as the world takes to drift there. Reading the recorded draw (D-3)
proves the same wiring as a forced roll without a DB-wide write, so dice
tests can run in the parallel phase.

The rules have these proof anchors: the runtime step counter in
`@spellkave/live-test-kit` (D-1, for steps that go through its helpers), the
`live-test-pattern-api` gate (D-2, and the RNG-seed calls of D-3), and the
extended `live-test-shared-db` gate (D-4). Both gates bind opted-in packages
only. A retry-until-branch loop (D-3) has no mechanical anchor; the review
mode of the `sk-test-triage` skill checks it.

## Consequences

### Positive

- One import path, four patterns (`probe`, `luckTolerant`, `timeStep`,
  `applyRoundTrip`) and the `agentStep` helper cover the sweep's dominant shapes.
- The rules are enforced per package as packages migrate; nothing lands red.

### Negative

- Turn-driven tests are serial until turn state is per session.
- Construction-based setup must use the real authoring path (scene fixtures,
  manifest deltas), or a test could assert on a state the rules cannot reach.
- A scene diff cannot see `object_state` today (server-filtered for the scene
  owner; sk-jay0.7.123.20.37).

## Alternatives Considered

- **A tick-only budget** (count server ticks from `world_time`). Rejected: it
  counts other tests' ticks on a shared DB and misses turns and seat steps.
- **Allow `waitFor` with a short timeout.** Rejected: a short timeout still
  polls and still races; it only moves the flake.
- **A DB-wide RNG seed per run.** Rejected: it is a global write that forces
  every dice test into the serial phase. A test-only forced-next-draw reducer
  is deferred until triage shows a claim that is neither luck-tolerant nor
  offline-provable.
- **Gherkin-only steps through `@spellkave/scenario-kit`.** Not now: the
  patterns are the layer such steps can call later.

## References

- Change: `openspec/changes/archive/2026-10-11-live-test-pattern-library/` (design D-1..D-9)
- ADR-0080 (gate tiers), ADR-0065 (reducer-RNG seam; D-3 amends its TS
  live use), ADR-0037 (turn authority), ADR-0093 D-7 (reaction
  window), ADR-0156 (behaviour-first tests; not amended)
- Sweep: `ledger/test-triage/2026-10-09-sweep.jsonl`

## Postscript — 2026-10-09 — Nightly smoke run

D-6 said packages run the smoke lane by hand until a nightly workflow exists.
The operator moved that workflow ahead of the first package opt-in. It is
`.github/workflows/live-smoke.yml`, a nightly and on-demand caller of
`kernel-live.yml` with its `smoke` input. It runs every package's
`test:smoke` on its own node and database. It is still a cadence, not a tier
and not a required check; D-6 stands otherwise.

## Postscript — 2026-10-10 — Smoke run dispatches, it does not call

`live-smoke.yml` now dispatches `kernel-live.yml` (`gh workflow run ... -f
smoke=true`) instead of calling it as a reusable workflow (sk-jay0.7.123.57).
The live jobs need environment secrets, which a called workflow sees only if
the caller inherits all secrets, and only the PR caller may do that
(`scripts/ci/runners/triton/runner-storage-layout.test.sh`). The dispatched
run is a top-level run on main. D-6 is unchanged.
