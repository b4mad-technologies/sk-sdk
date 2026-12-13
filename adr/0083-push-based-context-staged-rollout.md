---
title: "ADR-0083: Push-Based Context for Companion Agents — Staged Rollout from Poll Tool to Genuine Push"
summary: "Archive the staged rollout decision for companion-agent push context."
kind: decision
audience: [developer]
quality: historical
tags: [architecture]
---

# ADR-0083: Push-Based Context for Companion Agents — Staged Rollout from Poll Tool to Genuine Push

**Status:** History
**Date:** 2026-07-19
**Author:** operator session (Fable), grounded by the `push-context` feasibility spike
**GitHub Issue:** #1934 (sub-issue of tracker #1917)
**Moved from:** sk-server ADR-0083 on 2026-11-29

> **Amended by [ADR-0093](https://github.com/b4mad-technologies/sk-server/blob/main/adr/0093-typed-push-event-channel.md)** (T29,
> 2026-08-06): the Stage-3 blocker below (no injection primitive exists) was
> a false negative — pi-agent-core ships `steer`/`followUp` all along.
> ADR-0093 unblocks Stage 3 and decides its shape; D-1's staging frame,
> D-2, D-3, and D-5 below are unchanged.

---

## Context

The PLAYER tool surface is pull-only: after every mutation the agent must
re-discover state by calling an orientation tool again, and revision-bound
handles catch staleness only reactively — `stale_handle` at act time, after
the wasted round-trip already happened. Meanwhile the companion runtime
already holds live SpacetimeDB table subscriptions
(`installRefreshHooks()`, `packages/spellkave-world-client/src/connection.ts:367-379`)
that see every change the instant it lands. Nothing today surfaces that into
the agent's context.

[`docs/research/push-context-spike.md`](https://github.com/b4arena/spellkave/blob/caabec3c9a6160c10a7f394be9159638fe951144/docs/research/push-context-spike.md)
(#1934, executed 2026-07-19 against the live seeded Phandelver world, not
mocks) answered the issue's four research questions with real measurements.
**Verdict: PROCEED.** Key numbers this ADR relies on:

- A `DeltaWatcher` over `visible_*` table subscriptions emits a compact delta
  note **28ms** after the underlying table callback fires (60ms after the
  triggering `manipulate` tool call returns).
- A `poll_deltas` probe tool answers **0ms** from the subscription cache (no
  `await` reaches the network) with a **~70-token** response.
- Mutated-world scenario: act-direct costs 4 calls with 1 wasted
  `stale_handle` round-trip; poll-first costs 4 calls with 0 — a near-wash on
  call count, a clean win on error-avoidance (poll-first never hits
  `stale_handle` across every mutated-world run).
- **Quiet-case tax:** poll-first pays **+1 call / ~70 tokens per turn** over
  act-direct when the world did *not* change. This number, not the mutated
  case, decides production shape.
- `visible_affordance` materialization is broad, not surgical: a single
  `core/pickup`/`core/inspect` manipulate regenerates roughly the ENTIRE
  affordance palette (55–61 of ~59–61 rows added/removed, observed live
  twice). This is why the re-read after a `changed:true` signal is close to
  the same size as a re-read after a raw `stale_handle` rejection — the win
  is skipping the wasted round-trip, not skipping a bigger re-read — and it
  is also why domain-wide revs go stale for reasons irrelevant to the entity
  the agent actually asked about (§ D-2).
- A poll cursor that is recreated mid-session (rather than primed once at
  watcher construction) silently reports `changed:false` on its first call
  regardless of what happened.

Companion decisions this ADR must sit next to, not relitigate:

- **#1932** (CLOSED, shipped) — every PLAYER tool error already names the
  next sensible call. Entity-scoped self-heal (§ D-2) removes a large
  fraction of the `stale_handle` guidance-string firings this pattern
  currently handles, before they fire — sequencing awareness, not a
  blocker.
- **#1933** (OPEN) — the `just player-eval` harness and its per-task
  `tool_calls`/`tokens_total`/`stale_handle` metrics are the acceptance
  instrument this ADR's stage-advancement gate (§ D-1) runs against.
- **#1922 / ADR-0081** — #1922 (epistemic gates for self-state) is now
  CLOSED, landed via [ADR-0081](https://github.com/b4mad-technologies/sk-server/blob/main/adr/0081-epistemic-read-visibility.md)
  (`Internal`/`Discoverable` visibility classes + `observer_knowledge`
  gate). ADR-0081 fixes *when* self-state rows become visible to their
  owner at all; it does not yet give the companion tool surface a
  self-state read path built on that gate — the live follow-ups are #1935
  (CLOSED, a manifest default-visibility bug on the ADR-0081 path) and
  **#1936** (OPEN — CLI cannot read `visible_object_state` for arbitrary
  entities nor drive `r_subscribe_affordance_cache`). Self-state deltas
  therefore stay excluded from this ADR's scope (§ D-3) until #1936's
  self-state read surface is reconciled — a narrower, more honest
  boundary than "epistemics are undecided," which was true when the spike
  spec was authored but is stale now.
- **#1921** (OPEN) — the two-register observation contract (flat receipt
  fields, no invented prose format). Every pushed/narrated delta note this
  ADR describes follows #1921's shape; this ADR does not define a second
  narration format.

## Decision

### D-1: Staged rollout — poll tool now, genuine push as the target state

Push is the target state; the poll tool is the validated stepping stone, not
a competing final design. Three stages, each shipping independently and each
graded against the same acceptance metric (§ D-4):

**Stage 1 (start here): `spellkave_poll_deltas` as a normal PLAYER-role
registry tool.** Registered the same way every other `spellkave_*` tool is
registered (`ROLE_PROFILES` / `enforceRoleProfile`,
`packages/spellkave-agent-runtime/src/run-session.ts`) — **not** through the
sandbox `metaToolNames` seam the spike used to build `eval_poll_deltas`
without touching `packages/`. That seam stays sandbox/explorer-only; a
production tool is first-class, in `packages/spellkave-companion-agent/src/tools.ts`
alongside `spellkave_scene`, `spellkave_inventory`, etc. Spike-validated
shape: answers from the subscription cache with zero server round-trip
(0ms), per-domain `{rev, changed_since_last_poll, summary}`, response
capped near the spike's measured ~70-token size. Known, accepted
limitation: the agent must choose to call it — Stage 1 does not eliminate
the quiet-case tax, it only makes the call cheap. Ships without touching the
`DriverSession` contract.

**Stage 2: piggyback delta note on every tool response.** The runtime
appends a compact delta note to the tail of EACH tool result when (and only
when) a watched domain's rev advanced since the last call — e.g. `"scene
rev advanced: 1 actor added; inventory unchanged"`. No extra call. No cache
damage: appended at the tail, so the cached prompt prefix stays intact
(unlike Alternative A, § Alternatives Considered). Requires a small
tool-result post-processing seam in the runtime — narrower than a full
`injectMessage` driver primitive, since it hooks the existing tool-result
path rather than adding a new message-injection point. The
`BACKSTOP_REASON_MARKER` block-reason path
(`packages/spellkave-agent-runtime/src/run-session.ts:358`) is the existing
precedent that the model reliably reads runtime-injected text delivered in
that position (a blocked tool's result text), which is why this seam is
believed to be small rather than speculative.

**Stage 3: genuine push from a background watcher.** A `DeltaWatcher`
(spike-shaped: hooks `onInsert`/`onUpdate`/`onDelete` on the `visible_*`
tables backing the four in-scope domains, § D-3) runs as a background
process over the live subscriptions and injects a context note *between
turns* when something relevant changed — the agent never burns a call to
learn it. This is genuine push, not "pull API, push economics" (the spike's
own framing of Stage 1). Requires the driver-seam extension the spike
documented as missing: an `injectMessage`-equivalent primitive on
`DriverSessionEvent` (`packages/spellkave-agent-runtime/src/driver.ts:30-46`),
since today's three verdicts — `setSystemPrompt()` (full replace,
cache-hostile: invalidates the cached prefix every turn,
`driver.ts:74-75,192-194`), `beforeToolCall` (block-only), `afterToolCall`
(observe-only), `onEvent` (telemetry-only) (`driver.ts:52-62`) — form a
closed contract with no append/inject verdict. That primitive is a driver
contract change rippling to every host (world-play, world-explorer,
whatever runs `runAgentSession`) and is explicitly not built by this ADR.

**Advancement gate (D-4) governs every stage transition** — a stage does
not advance on schedule or on taste, only on measured cost left on the
table.

### D-2: Entity-scoped staleness — self-heal on reads, stay strict on acts

Today staleness is domain-wide: `rev` hashes the whole row set, so ANY
unrelated change invalidates ALL handles in that domain — and the spike
measured that a single manipulate re-materializes ~all ~60
`visible_affordance` rows, so handles go stale constantly for reasons
irrelevant to the entity the agent actually asked about. This decision
splits staleness handling by path:

- **Read path (`*_detail` tools): self-heal.** The tool layer remembers,
  session-locally, which entity a handle resolved to at its rev — the same
  session-side cache shape the `DeltaWatcher` prototype already maintains,
  no server change. On rev mismatch, re-resolve by entity id in the current
  row set: if the requested entity is still present and **unchanged at the
  field level**, answer normally and return the fresh `rev` alongside;
  escalate `stale_handle` only when the requested entity's own fields
  changed or it vanished from the row set.
- **Act path (`act_*` tools): stays strict.** Domain-wide rejection remains
  an epistemic safety net — the "unrelated" change may be exactly the
  context that now matters (a guard now watching, a new hazard in the
  scene). Acting on a stale worldview keeps requiring a fresh perceive;
  `spellkave_poll_deltas` (D-1) is the cheap way to pre-empt the rejection
  before spending an act call.
- **"Entity changed" means field-level equality, not row identity.** Row-
  identity-only self-heal (the entity id is still present in the row set,
  full stop) risks silently answering with different content under the
  same handle — e.g. a quantity or a state field mutated but the row
  survived. Field-level equality is the honest reading and is adopted here,
  accepting the extra comparison cost (a per-field diff against the
  remembered snapshot, bounded by one row) as the price of correctness.

Composes with every stage in D-1: Stage 1's poll tool, Stage 2's piggyback
note, and Stage 3's push note all reduce how often a read handle goes stale
in the first place; D-2 is what happens when one does anyway.

### D-3: Relevance policy — binding at every stage

Every pushed, polled, or piggybacked delta note, at any stage, is bound by:

1. **Actor-authorized content only.** The `visible_*` epistemic boundary,
   by construction — `DeltaWatcher.DOMAIN_TABLE` only lists `visible_*`
   table names (`READER_SCOPED_TABLES`,
   `packages/spellkave-world-client/src/reader-manifest.ts:22-80`), so no private
   table is reachable structurally, not by runtime check. **Self-state
   deltas are excluded** from every stage until the ADR-0081 self-state
   read surface is reconciled on the companion tool layer (#1936, § Context)
   — not "until #1922 lands," since #1922 already has.
2. **Deltas, never absolute state.** A note reports what changed
   (`added`/`removed`/`rev`/`prev`), never a resend of the current row set.
3. **Coalesced to one compact line per turn, never a firehose.** Multiple
   underlying table events between two agent turns collapse into one note
   per domain.
4. **Domain-filtered for action relevance.** Scene/affordance/inventory
   changes are in scope; every trace tick is not — trace volume is high and
   individually low-relevance to the next action decision.

Pushed/narrated summaries follow #1921's two-register direction (flat
receipt fields, no invented prose format) — this ADR does not define a
second narration shape.

### D-4: Advancement gate

A stage advances only when #1933's eval loop (`just player-eval`, the
`tool_calls`/`tokens_total`/`stale_handle` metrics it reports per task)
shows the *current* stage leaves measurable cost on the table — the same
acceptance metric at every transition, not a per-stage bespoke bar. A stage
that already meets the metric is left in place; there is no default
"advance eventually" schedule.

### D-5: Implementation constraint — prime the poll cursor once, at construction

Carried forward from the spike's own build (Finding 3, `push-context-spike.md`):
a poll cursor recreated mid-session — rather than seeded once when the
watcher is constructed — silently reports `changed:false` on its next call
regardless of what actually happened, because there is no prior baseline to
diff against. Any Stage 1+ implementation MUST prime the cursor at
watcher/session construction time and MUST NOT recreate it mid-session.

## Rationale

- **Staged, not single-shot, because the spike measured different things at
  different confidence levels.** Stage 1 is fully spike-validated (real
  0ms/70-token numbers against a live world). Stage 2 rests on one strong
  precedent (`BACKSTOP_REASON_MARKER`) but no built prototype. Stage 3 is
  blocked on a driver-seam extension the spike explicitly did not build.
  Shipping Stage 1 now and gating further stages on measured cost (D-4)
  avoids over-building against a driver contract change before the cheaper
  option is proven insufficient.
- **The quiet-case tax, not the mutated-case call count, is the number that
  matters for production shape.** The mutated case is a near-wash on calls
  (4 vs 4) with a clean stale-handle win; the quiet case is where a
  poll-every-turn default actually costs — +1 call/~70 tokens on every turn
  nothing changed, which is the common case. This is why D-1 frames Stage 1
  as a stepping stone with a *known* limitation rather than a final design.
- **Entity-scoped self-heal on reads, strict on acts, is the smallest cut
  that respects both directions.** Domain-wide revs going stale on every
  manipulate (because affordance materialization is broad, not surgical)
  makes today's blanket staleness mostly noise for reads; but blanket
  staleness on acts is exactly the epistemic safety net that catches "the
  guard is now watching" — collapsing that distinction in either direction
  would either reintroduce noisy read staleness or weaken the act-time
  safety net.
- **Field-level equality over row-identity for "did the entity change" is
  the correctness-over-cheapness call**, made explicit rather than left
  implicit, because the cheaper row-identity check has a silent-wrong-answer
  failure mode (same handle, stale field content) that a session-local cache
  makes easy to get wrong quietly.
- **Relevance policy is one set of rules across all three stages**, not
  restated per stage, because the epistemic boundary and the "no firehose"
  constraint do not change shape as the delivery mechanism changes — only
  when the agent learns about a change changes across stages, not what it
  is allowed to learn.

## Consequences

### Positive

- Stage 1 ships with zero driver-contract risk and a directly measured cost
  profile — no new unknowns between this ADR and a production PR.
- Entity-scoped self-heal removes a large fraction of `stale_handle`
  rejections on the read path before they happen, compounding with #1932's
  already-shipped actionable-error guidance for the rejections that remain.
- The act path's strict staleness — the epistemic safety net — is
  explicitly preserved rather than accidentally loosened by the read-path
  change.
- A single acceptance metric (#1933) governs every stage transition, so
  "should we build Stage 2" becomes a measured question, not a taste call.

### Negative

- Stage 1 does not eliminate the quiet-case tax; agents that never call
  `spellkave_poll_deltas` see no benefit, and agents that call it every
  turn pay the measured +1 call/~70 tokens even when nothing changed.
- Field-level equality on the read-path self-heal adds a per-field
  comparison on every rev-mismatch resolve — bounded (one row) but not
  free, and unmeasured in the spike (the spike measured domain-wide rev
  recomputation, not this finer-grained field diff).
- Stage 2's tool-result post-processing seam and Stage 3's `injectMessage`
  primitive are both new runtime surface not yet designed in detail; this
  ADR authorizes the direction, not the exact shape of either seam.

### Known Gaps

- **G-1: Stage 2/3 seam design.** This ADR decides that Stage 2 needs a
  tool-result post-processing seam and Stage 3 needs an `injectMessage`-
  equivalent driver primitive, and that both are smaller than a full driver
  contract rewrite — it does not specify either seam's exact interface.
  That is follow-on change-PR work, gated by D-4.
- **G-2: Self-state deltas.** Excluded at every stage until the ADR-0081
  self-state read surface is reconciled on the companion tool layer
  (#1936). Revisit this ADR's D-3.1 scope note once #1936 closes.
- **G-3: Field-level equality cost, unmeasured.** § Consequences/Negative —
  no spike number exists for the self-heal comparison cost; the eval loop
  (#1933) should pick this up once Stage 1 (which does not require D-2) or
  a D-2 implementation ships.

## Alternatives Considered

### Alternative A: System-prompt preamble injection (spike option (a))

Prepend a delta summary to the system prompt before each turn. Pros: no new
driver primitive needed, uses `setSystemPrompt()` as it exists today.
Rejected: `setSystemPrompt()` is a full replace with no append primitive
(`driver.ts:74-75,192-194`) — every turn's summary change invalidates the
cached prompt prefix, which is cache-hostile at exactly the frequency this
feature would fire. Confirmed blocked both by source reading and by the
spike's live build.

### Alternative B: Full mid-loop `injectMessage` now (spike option (b))

Build the Stage 3 driver primitive immediately instead of staging through
Stage 1/2. Pros: reaches the target state (genuine push) in one PR instead
of three. Rejected: `injectMessage` is a driver contract change rippling to
every host that runs `runAgentSession` (world-play, world-explorer, future
hosts) — a change of that blast radius before Stage 1's cheaper option is
even measured against #1933 is premature; D-4's advancement gate exists
specifically to earn this alternative with data, not assume it.

### Alternative C: Poll-every-turn as the permanent production policy

Ship Stage 1 and stop — instruct agents (via tool description) to call
`spellkave_poll_deltas` before every act. Pros: simplest possible shape, no
further stages needed. Rejected by the spike's own numbers: the quiet-case
tax (+1 call/~70 tokens per turn) is paid on every turn regardless of
whether anything changed, and at a 3–13-call-per-episode scale (the
eval-baseline spec's own T1–T4 expectations) that is a non-trivial fraction
of an episode's budget spent learning "nothing happened." This is exactly
the finding that motivates staging toward push-on-change (Stage 2/3) rather
than treating Stage 1 as the final shape.

## References

- [`docs/research/push-context-spike.md`](https://github.com/b4arena/spellkave/blob/caabec3c9a6160c10a7f394be9159638fe951144/docs/research/push-context-spike.md)
  — spike spec + Results section (2026-07-19), all numbers this ADR cites
- #1934 — this ADR's tracking issue, including the three operator comments
  this ADR formalizes (spike summary, entity-scoped staleness design input,
  staged-rollout direction)
- #1917 — tracker (PLAYER-tool research program)
- [ADR-0081](https://github.com/b4mad-technologies/sk-server/blob/main/adr/0081-epistemic-read-visibility.md) — epistemic read visibility
  (`Internal`/`Discoverable` classes); closes #1922; live remnants #1935
  (CLOSED) and #1936 (OPEN)
- #1921 — two-register observation/receipts contract (OPEN); binding on
  every delta note's shape
- #1932 — actionable PLAYER tool errors (CLOSED, shipped); composes with
  D-2's read-path self-heal
- #1933 — PLAYER tool-surface eval loop (OPEN); the D-4 acceptance
  instrument
- Slice B-2 / #1263 (`openspec/specs/world-affordance-resolution/spec.md`,
  NOT ADR-0070/#1998) — affordance-cache subscription (the subscription
  substrate the `DeltaWatcher` reads)
- `packages/spellkave-world-client/src/reader-manifest.ts:22-80` —
  `READER_SCOPED_TABLES`, the epistemic boundary D-3.1 relies on
- `packages/spellkave-agent-runtime/src/driver.ts:30-89,192-194` —
  `DriverSessionEvent` verdict shapes, the Stage 3 / Alternative A blockers
- `packages/spellkave-agent-runtime/src/run-session.ts:358` —
  `BACKSTOP_REASON_MARKER`, the Stage 2 precedent

## Postscript — 2026-08-04 — Stage 2 implemented directly; G-2 lifted

Operator decision (elven-mini story evidence, ~40% transcript redundancy from
absolute `actor_snapshot` resends in act receipts — itself a D-3.2 violation):

- Stage 1 (`spellkave_poll_deltas`) is skipped; Stage 2 ships directly as a
  tool-layer response decorator in `@spellkave/companion-agent`
  (delta-tracker.ts + registry wrapper), not as the runtime tool-result seam
  G-1 sketched — no driver-contract surface touched. D-4's metric still
  governs any Stage-3 advancement.
- G-2 (self-state exclusion) is lifted: #1936 closed; `self` joins the
  watched domains via the companion self-state read path.
- Act receipts no longer resend absolute actor snapshots (D-3.2); state
  changes travel exclusively through the piggybacked `world_deltas` note.

D-1's staging frame, D-2, D-3 and D-5 stand unchanged.

## Postscript — 2026-08-06 — Stage-3 blocker was a false negative

The Stage 3 analysis above (§ D-1, "Requires the driver-seam extension the
spike documented as missing") read only `packages/spellkave-agent-runtime/src/driver.ts`'s
local `DriverSession` façade and its closed `DriverSessionEvent` union
(`driver.ts:30-46`), and concluded no injection primitive existed anywhere
in the stack — the search never opened the pinned dependency's own type
declarations. It should have: `@earendil-works/pi-agent-core` (resolved
`0.79.10` for `@spellkave/agent-runtime`) ships `Agent.steer(message)`
("Queue a message to be injected after the current assistant turn
finishes") and `Agent.followUp(message)` ("Queue a message to run only
after the agent would otherwise stop") on its `Agent` class
(`dist/agent.d.ts:79-82`) — exactly the turn-boundary injection primitive
Stage 3 was waiting on, one layer below the façade this ADR's own driver
citations stopped at.

[ADR-0093](https://github.com/b4mad-technologies/sk-server/blob/main/adr/0093-typed-push-event-channel.md) (Amends this ADR) corrects the
blocker and decides Stage 3's shape on the corrected ground: `DriverSession`
gains optional `steer`/`followUp` forwarding (a small, additive change, not
the contract rewrite this ADR feared), and a typed event vocabulary — built
as a companion-agent client projection, not a new server table — carries
session lifecycle, turn transitions, own-hit, and reaction-window content
through it. This postscript does not supersede this ADR: D-1's staging
frame (Stage 1 and Stage 2 as shipped), D-2 (entity-scoped staleness), D-3
(the relevance policy), and D-5 (prime-once cursor discipline) all stand
exactly as originally decided — only the Stage-3 blocker premise is
corrected, and ADR-0093 is where the corrected Stage 3 is actually decided.

## Postscript — 2026-12-01 — SDK package layout

The staged rollout describes the former standalone companion and agent
runtime packages. The current SDK tool entry points are recorded in
[ADR-0125](0125-tool-package-graph-migration-contract.md#decision).
