---
title: "ADR-0103: Elevated NPC Seat — One Connection per NPC, Apply as a Privileged Port"
summary: "Archive the elevated NPC seat and privileged session setup design."
kind: decision
audience: [developer]
quality: historical
tags: [architecture]
---

# ADR-0103: Elevated NPC Seat — One Connection per NPC, Apply as a Privileged Port

**Status:** History
**Date:** 2026-08-20
**Author:** @durandom (operator-directed; drafted by lead session)
**Work Item:** Bead `sk-dms.46` (epic `sk-dms`)
**Consumes (not amends):** ADR-0094 D-2, ADR-0097 D-2, ADR-0007 D-2 — listed under References; no reciprocal postscripts owed.
**Moved from:** sk-server ADR-0103 on 2026-11-29

---

## Context

The world knows three roles: PLAYER (PLAYER tools), DM (Aldwin: directs the adventure, renders
runtime content, calls initiative, watches thresholds) and AUTHOR (build time). The seat stack in
`@spellkave/npc` knows ONE seat notion — the player seat (`SeatBrain -> NpcSeat -> superviseNpcSeat`,
PLAYER-tool-only by construction: `sessionToolContext`, `seat.ts:474-479`). Everything that makes
Aldwin a DM is bolted on:

- A SECOND connection per DM through `@spellkave/world-client/test-lab` inside the production host
  (`catalog.ts:368-372`, self-labelled "FOLLOW-UP SEAM"), existing only because `@spellkave/host`
  exposes no apply surface (CONTRACT NON-GOAL 4) and the apply-drain machinery
  (`runManifestApply`, `MANIFEST_SETUP_READER_MANIFEST`, `live.ts:57-59, 1776-1824`) lives in test-lab.
- Watches (`initiative-watch`, `xp-threshold-watch`) armed on that second connection with their own
  timers (`createWatchHandle` + `intervalMs`), not on the seat's update signal.
- `driveViaStep` (`catalog.ts:226-253`): a 50 ms debounce that calls `inner.step()` directly and
  therefore bypasses the sk-dms.34 revision gate (PR #2349) — Aldwin still perceives on every notify.
- The supervisor bootstrap dance (`supervisor.ts:211-283`): claim on a bootstrap connection, keep it
  open, `openSession`, re-claim with `refreshBinding`, then disconnect bootstrap — forced by two
  facts: `openSession` fails closed unless the actor is already controlled (`resolveActor`), and
  host-signed claims are connection-scoped (ADR-0097 D-2, #2133) so a claim made on a connection
  that disconnects is released. Follow-on cost: the subscription-race retry loop
  (`supervisor.ts:250-263`).

Per host run this yields, for N NPC seats, 2N+2 connections (bootstrap-claim + session per seat,
Aldwin's apply connection, the launcher's anonymous bootstrap — sk-dms.45) plus a one-shot bind
connection. Each standing connection carries ~50 `SELECT *` subscriptions, many of them per-caller
`#[spacetimedb::view]` functions the host re-evaluates per connection on every relevant commit
(server cost ~ commits × connections × views). sk-dms.48's baseline measurement (2026-08-20, elven-mini,
6 connections) shows on-commit view evaluation (`txn_type="Update"`) at 3.6 % of rows scanned idle
and 8.7 % under activity — it is NOT the latency bottleneck. This ADR's motivation is therefore
architectural (one role, one connection, no test-lab in production, no timers), not performance;
the connection reduction is a side benefit, not the justification.

Fact that shapes the design: `LiveSession` already exposes `session: SpellkaveSession` and thus
`session.conn.reducers.rApplyManifestDelta`. The reducer is reachable today; what is missing is a
**production-grade apply port** (drain/digest discipline + required reader tables) and a
**pre-claim step on the session's own connection**.

## Decision

### D-1: Two seat kinds in `@spellkave/npc` — `player` and `elevated`; the kind is plumbing, never security

`NpcSeatSpec` gains `kind?: "player" | "elevated"` (default `"player"`). An elevated seat receives,
IN ADDITION to the PLAYER-tool `SpellkaveToolContext`, an `ElevatedSeatPort`:

```ts
interface ElevatedSeatPort {
  db(): SnapshotDb;                                                      // same cache the PLAYER tools read
  actorClient: ActorClient;                                              // the FULL SDK client (sessionOpen, manipulate, …)
  applyManifestDelta(toml: string, opts?: { tolerateAlreadyApplied?: boolean }): Promise<void>;
  subscribeReaders(manifests: readonly ReaderManifest[]): Promise<void>; // additive widening
  onUpdate(listener: () => void): () => void;                            // = LiveSession.onUpdate
  revision(): number;                                                    // = LiveSession.revision
}
```

`db()` is included because every consumer the port must carry (`watchForInitiative`,
`watchForXpThreshold`, the apply drain-wait) reads the snapshot; it is the same connection's cache
the PLAYER tools already read, so it adds no read authority. `actorClient` is the full
`@spellkave/world-client` `ActorClient` (`core/types.ts:449`), not the PLAYER-narrowed `SpellkaveActorClient`
(`companion-agent/tools.ts:206-218`, which deliberately omits `sessionOpen`): the watches today call
`conn.reducers.rSessionOpen` / `rManipulate` directly (`initiative-watch.ts:323,397`,
`xp-threshold-watch.ts:190-279`) and are rewritten to go through `port.actorClient`. The port
exposes no raw `conn`; every write is an `ActorClient` method under the seat's own identity, gated
server-side exactly as before.

The port is handed ONLY to `buildSeat` via `SeatBuildDeps.elevated?: ElevatedSeatPort`. It is never
part of `SpellkaveToolContext`, never reachable from a `SeatBrain` (`(view: SeatView) => SeatDecision`,
SDK-free by construction, `seat/types.ts:1-3`). A type-level test asserts that
`SpellkaveToolContext` and `SeatView` have no key structurally assignable to `ElevatedSeatPort`.

Authority stays WORLD-authored: the port calls `r_apply_manifest_delta` under the seat's own identity;
the server's `require_manifest_apply_authority` (MF-APPLY-015, `apply_drain.rs:388-397`) accepts it
only if that identity is bound to an actor holding the authored `frontier.apply_manifest` capability
(ADR-0094 D-2 genesis grant). A `kind: "elevated"` seat whose actor lacks the grant gets MF-APPLY-015
at first apply — fail-closed, server-side, unchanged. The seat kind selects plumbing (one port, one
connection); it grants nothing. `kind` is orthogonal to `actor_identity.role` (ADR-0007 D-2, authored
open vocabulary, e.g. `actor-claim.ts:130,150` claims with `role: "primary"`): it neither reads nor
writes that column.

`ElevatedSeatPort.applyManifestDelta` is payload-shape-neutral. It neither satisfies nor waives
ADR-0094 D-1's committed-artifact discipline ("select a patch by id, never compose at runtime") or
ADR-0096 D-1's typed-builder carve-out; those obligations stay with the calling seat/library code,
unchanged by this ADR.

### D-2: Harden the existing production apply primitive; test-lab becomes a consumer

`packages/spellkave-world-client/src/manifest-apply.ts` ALREADY is the production apply module
(`enqueueAndWaitManifestApply`, `waitForManifestApplyVerdict`, `MANIFEST_APPLY_WAIT_TABLES`). It lacks
two things test-lab's `runManifestApply` (`live.ts:1764-1824`) has: the bounded MF-APPLY-013
in-flight retry and `tolerateAlreadyApplied` (MF-APPLY-012). Both are added to
`enqueueAndWaitManifestApply` as options. Serialization is **per port instance** (one lane per
`ElevatedSeatPort`), never a module-global singleton — test-lab's process-wide `manifestApplyLane`
is NOT moved into production code. `@spellkave/npc` builds `ElevatedSeatPort.applyManifestDelta`
from `live.session` + this module; no test-lab import remains in `catalog.ts` or the npc host.

Two contract details are binding for the hardening: (i) the digest/outcome snapshot
(`beforeDigests`/`beforeOutcomeIds`, `manifest-apply.ts:126-131`) is retaken on EVERY retry attempt,
as `runManifestApply` does today (`live.ts:1782-1783`), so an unrelated apply sealing between two
attempts is never misread as this call's success; (ii) `enqueueAndWaitManifestApply` stays
Result-returning, and the `ElevatedSeatPort.applyManifestDelta` / test-lab wrappers unwrap
`{ ok: false }` into a thrown `Error` — every existing test call site relies on the throw
(`creation-flow.test.ts:244`, `dm-creation-harness.ts:498,575`, …).
test-lab's `runManifestApply`/`applyManifestDelta` become thin throwing wrappers over the hardened
primitive (same behaviour for every existing test; `world.db()`/`table()` conveniences stay in test-lab). Every
doc that taught the test-lab path is rewritten in the same change (doc-truth rule 1:
`dm/lib/apply-port.ts` module doc, `catalog.ts` header, `packages/spellkave-npc/README.md`).

### D-3: `@spellkave/host` gets a caller-supplied setup step on its own connection (revision of NON-GOAL 4)

`OpenSessionDeps` gains:

```ts
/** Runs on the session's OWN connection after `session.ready` and BEFORE actor resolution. */
setup?: (session: SpellkaveSession) => Promise<void>;
```

This is a deliberate revision of `@spellkave/host` CONTRACT NON-GOAL 4
(`session.ts:50-58`, #2001), recorded here rather than as a side-edit. `openSession` sequence becomes: `connect()` → `ready` → `await deps.setup?.(session)` →
`resolveActor` → `createActorClient` → `subscribeAffordanceCache`. Failure anywhere still closes
the connection and rethrows (no partially-open state, `session.ts:133` invariant kept).

`superviseNpcSeat` passes `setup: (s) => claimSeatBody(s, ...)`. Because the claim now happens on
the connection the session keeps, ADR-0097 D-2's connection-scoping is satisfied without a second
connection: the bootstrap connection and the re-claim with `refreshBinding`
(`supervisor.ts:211-217, 275-283`) are deleted. The claim implementation stays in
`@spellkave/npc` (`actor-claim.ts`); dependency direction `npc -> session` is unchanged and
`@spellkave/host` learns nothing about claiming.

The subscription race the supervisor retries today (`supervisor.ts:229-263`: `resolveActor` reads
the per-caller view `directly_controlled_actor_spatial_location`, which can converge AFTER `ready`,
especially on a retained-credential resume where `setup` returns instantly) is **not** removed by the
setup hook — it is a property of `resolveActor` racing its own connection's first delivery. It moves
to where it belongs: `openSession` resolves the actor with a bounded wait (`resolveTimeoutMs`,
default = the current claim timeout, poll on `onUpdate` not on a timer) for the controlled-actor row
to arrive, then fails closed as before. Order is check-then-wait: `resolveActor` runs once
immediately after `ready`; only if the row is absent does it await `onUpdate` events until the
deadline. The common case (row present at `ready`) pays zero extra latency. The supervisor's
string-matching retry loop is deleted because the wait exists, not because the race vanished.
Unit tests cover "row present at ready → no wait", "row arrives after ready", and "row never
arrives → throws at deadline". Production callers that inherit the wait: `startDaemon`
(`session/src/node/daemon.ts:369`), the pi extension's connection controller, and
`superviseNpcSeat`; for the interactive two, a genuinely unclaimed seat now errors after
`resolveTimeoutMs` instead of instantly — accepted, and the error text is unchanged.

NON-GOAL 4's text is rewritten to: "`openSession` still resolves an already-controlled actor; a
caller may run ONE setup step on the session's own connection before resolution (claim, bind,
self-grant). Dual-identity test flows remain a composition." Non-goals 1 and 3 stand.

### D-4: Watches and the DM wrapper ride the seat's update signal — gated by revision, off in recordings

Two facts constrain this: (i) `createAldwinSeat` is a bespoke wrapper whose inner seat runs
`mode: "stepped"` (`aldwin/seat.ts:473,501`) so its `notify()` is a deliberate no-op
(`aldwin/seat.ts:806` → `seat.ts:377-383`); `driveViaStep` (`catalog.ts:226-253`) exists to turn
notify into `step()`. (ii) `watch-handle.ts` made `intervalMs: 0` arm NO timer so the recorder
(`adventure-harness.ts:420, 667, 682`) steps watches explicitly and deterministically.

Therefore:
- `driveViaStep` is not deleted from the world but relocated into `createAldwinSeat`'s own
  `notify`. This is NOT PR #2349's gate (that one always perceives and only skips decide/dispatch
  after a post-perceive fingerprint, `seat.ts:391-434`); Aldwin's wrapper runs a multi-phase setup
  machine that must be re-stepped once per phase with no world change in between
  (`aldwin/seat.ts:55-79, 385-397`), so a pre-step "revision unchanged → skip" would starve it.
  Rule: `notify` → debounce → `step()` UNCONDITIONALLY while setup is incomplete, and a setup step
  that performed an apply re-arms itself (loop-until-wait, the semantic `driveAldwinToQuiescence`
  gives the tests today). Only in the post-setup steady state is a step skipped, and only if the
  last step decided `wait` AND `revision()` equals the value read immediately AFTER that step
  completed (bookmark after, never before, so the step's own commits count as change). The
  `catalog.ts` wrapper disappears; notify still drives step. Slice 4 acceptance: an end-to-end test
  drives Aldwin through creation duty and all level-up phases via the notify path ALONE (no
  `driveAldwinToQuiescence`), reaching the final phase without a manual nudge.
- `WatchCadence` gains an explicit third mode: `{ intervalMs: 0 }` = external stepping only
  (recorder, unchanged); `{ intervalMs: n>0 }` = timer (kept as opt-in); `{ onUpdate }` = stepped
  from the port's update signal through the same revision gate. The live host uses `onUpdate`; the
  recorder keeps `intervalMs: 0` and its explicit `stepWatches()`. Update-driven stepping is never
  armed alongside external stepping, so no second trigger races the recorder. The live host
  (`scripts/npc-host-elven-mini.ts`) currently omits `watchCadence` and thereby gets the timer
  default; it must pass `{ onUpdate }` explicitly, and the live run asserts zero `setInterval`
  armed for the two watches.
- `idleWatchdogMs` remains the documented escape hatch and is set nowhere after this change.
  `WatchHandle` promotion into `@spellkave/npc` is sk-dms.44 #1 and is NOT pulled in here.

### D-5: Connection budget after this ADR

For N NPC seats the running elven-mini host holds exactly N standing connections (one
`LiveSession` per seat; elevated seats carry the extra reader tables on that same connection).
Aldwin's persistent self-bind delta (`npc-host-elven-mini.ts:367-393`) stays a host-level,
post-start, fail-soft step (warn-and-continue, exactly as today) — it only stops opening a fresh
connection: the host handle exposes Aldwin's `ElevatedSeatPort` and the delta goes through it.
A failed self-bind still never prevents the DM from starting. The launcher's resolution read is ephemeral (sk-dms.45, landed before this ADR's slices).

## Rationale

- **Role-based boundary, transport-neutral.** The canon boundary is "who holds `frontier.apply_manifest`",
  enforced by MF-APPLY-015 on the server. Splitting it across two sockets added connections without
  adding security; collapsing to one socket removes connections without removing security.
- **Smallest session change.** A generic `setup` hook is the minimal revision that resolves the
  pre-claim gap without teaching `@spellkave/host` about claims or connections it did not open.
- **Move, not build.** The apply discipline exists and is proven (test-lab); the production host
  needs the same code at a production import path.
- **Event-driven everywhere.** sk-dms.34 established the wake proof; leaving the DM on a debounce
  and the watches on timers would keep the only remaining work-driving timers alive.

## Consequences

### Positive
- 2N+2 → N standing connections; test-lab out of the production host; ~200 fewer `SELECT *`
  subscriptions per elven-mini run; bootstrap dance + race retry deleted.
- Brains remain PLAYER-tool-only with a type-level proof.

### Negative / risks
- `setup` runs before `resolveActor`; a slow claim delays session readiness by the claim poll —
  previously overlapped with the bootstrap connection. Bounded by `claimTimeoutMs` as before.
- A misuse could pass an unbounded `setup`; the timeout wrapper in `openSession` fails the open.
- `openSession` gains a bounded wait in `resolveActor`; callers that relied on an instant throw for a
  genuinely uncontrolled actor now wait up to `resolveTimeoutMs` (default 4 s) before the same error.
- Hardening `manifest-apply.ts` touches a production primitive used by the authoring CLI; behaviour
  is additive (new options default off).
- Moving code out of test-lab touches a hot file (`live.ts`); re-exports keep every existing test
  import path valid.

### Known gaps (out of scope, tracked)
- ADR-0094 D-5 (no applying-actor identity on the apply digest) stays open.
- Split-phase seat API / `PLACEHOLDER_VIEW` pain (sk-dms.44 #5).
- Derived subscriptions from tool profiles (sk-dms.47).

## Alternatives Considered

### A: Keep the second test-lab connection (status quo)
Rejected: production depends on a test-only module; doubles Aldwin's subscription load; the seam
is already self-labelled as interim.

### B: Put the apply port into `SpellkaveToolContext`
Rejected: brains would see it; the PLAYER-tool-only invariant of the seat stack is the one thing
sk-dms's design ruling protects.

### C: `openSession` adopts a caller-provided, already-claimed connection
Solves pre-claim with zero session logic, but breaks "openSession owns its connection's lifecycle"
(`close()` semantics, subscribe set composed by a caller) and would make every host re-implement
`connect()` options. The `setup` hook keeps ownership in one place at equal cost.

### D: Model elevation server-side (role on `actor_identity`, new reducer/table)
Rejected: ADR-0007/ADR-0094 already place authority in the authored `frontier.*` grant; no new Rust,
tables or `EventKind` are needed, and the canon guardrail in sk-dms.46 forbids them without a
separate issue + canon-warden pass.

## Slices (implementation order)

1. SDK: harden `manifest-apply.ts` (D-2), test-lab wrappers; tests green unchanged.
2. `@spellkave/host`: `setup` hook + bounded `resolveActor` wait (D-3) + non-goal text + unit tests.
3. `@spellkave/npc` seat kinds + `ElevatedSeatPort` (D-1) + supervisor simplification (delete dance);
   type-level test.
4. srd-cc Aldwin: one connection, `notify`→gated `step()` inside `createAldwinSeat`, watches in
   `onUpdate` cadence (D-4), self-bind via port (D-5); live wake test for the DM path (Aldwin
   reacts to a player speech with no timer armed), notify-only setup test (D-4), zero-timer
   assertion, `scripts/npc-host-elven-mini.ts` passes `{ onUpdate }`; recorded story fixtures
   byte-identical (`intervalMs: 0` path untouched); connection tally documented in the PR.

## References
- ADR-0007, ADR-0094, ADR-0096, ADR-0097, ADR-0102 (D-3: connection-scoped claims stay for host-signed identities)
- `packages/spellkave-host/src/session.ts`, `packages/spellkave-npc/src/seat/supervisor.ts`,
  `packages/spellkave-adventure-elven-mini/npcs/catalog.ts`, `packages/spellkave-world-client/src/test-lab/live.ts`
- Beads sk-dms (design ruling 2026-08-11), sk-dms.34, sk-dms.44, sk-dms.45, sk-dms.48

## Review trail
- 2026-08-20 canon-warden: no blocking findings; header hygiene, payload-neutrality and `kind`⟂`role`
  sentences added.
- 2026-08-20 devils-advocate: six critiques, all confirmed in code and folded in — `db()` on the
  port (D-1), existing `manifest-apply.ts` hardened instead of moving test-lab (D-2), race moves into
  `openSession` as a bounded wait rather than "vanishing" (D-3), `driveViaStep` relocated not deleted
  and watches off in recordings (D-4), self-bind stays fail-soft (D-5).
- 2026-08-20 devils-advocate pass 2: three blockers on the revisions, folded in — port carries the
  full `ActorClient` (watches write via `sessionOpen`/`manipulate`, no raw `conn`); hardened
  primitive retakes its digest snapshot per retry and the wrappers re-throw `{ok:false}`; the Aldwin
  notify gate is NOT #2349's gate — unconditional stepping during setup, bookmark-after-step in
  steady state, notify-only end-to-end test required. Two notes closed: check-then-wait order +
  named callers for the `resolveActor` wait; live host must pass `{ onUpdate }` explicitly.

## Errata — 2026-08-20 — `elevated` is named `dm`; the DM authors at runtime
- Naming: the seat kind shipped as `"dm"` (`DmSeatPort`, `dmPort()`, `dmFloorNpcReaderManifests`), not `"elevated"`.
  The product vocabulary is PLAYER / DM / AUTHOR; "elevated" collided with ADR-0007's trust-elevation wording
  (canon-warden finding, operator decision 2026-08-20). D-1's meaning is unchanged: the kind is plumbing, never security.
- Authoring: D-1's payload-neutrality sentence stands, and is sharpened: the DM seat COMPOSES manifest deltas at runtime
  through the typed component library (ADR-0096 D-1, `packages/spellkave-adventure-runtime/src/dm/lib/`), not only by selecting
  pre-authored patches (ADR-0094 D-1 as originally written). The port carries the apply; the library lives in the DM
  wrapper, outside the brain. Authority remains the world-authored `frontier.apply_manifest` grant (MF-APPLY-015).
- Open, not decided here: an LLM-driven DM would need authoring verbs as BRAIN-side tools, which the PLAYER-tool-only brain
  invariant currently forbids — tracked as a separate top-level design bead (see sk-dms.46 notes), per ADR-0094's recorded
  falsifier.

## Postscript — 2026-08-20 — Landed

All four slices shipped the same day the ADR was accepted: #2363 (D-2, sdk `manifest-apply.ts` hardened), #2364 (D-3,
`OpenSessionDeps.setup` + bounded `resolveActor`), #2380 (D-1/D-3, `dm` seat kind, `DmSeatPort`, supervisor dance
deleted), #2398 (D-4/D-5, Aldwin on one connection, update-driven watches, no timers). Measured result: the elven-mini
host holds N = 3 connections for 3 seats; sk-dms.48's before/after run confirms the performance term was never the
point (Update scans 3–8 % of total). Status flipped to Active. Open follow-ups: sk-dms.47 (derived subscriptions),
sk-dms.49 (spec sync), sk-1k5m (LLM-driven DM authoring surface), sk-bdsb (dm-arc live tests red on main).

## Postscript — 2026-12-01 — SDK package layout

The SDK workspace has no standalone `@spellkave/npc` package. This record
preserves the seat and host design of that package. See the [session API](../docs/reference/host.md)
for the session surfaces provided by the SDK.
