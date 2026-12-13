---
title: "ADR: Layered Agent Runtime and Unified Agent Observability"
summary: "Record the layered agent runtime and shared observability contract."
kind: decision
audience: [developer]
quality: unverified
tags: [architecture]
---

# ADR: Layered Agent Runtime and Unified Agent Observability

**Status:** Active
**Date:** 2026-07-15
**Author:** durandom (operator decision, in-session review with three read-only survey agents)
**GitHub Issue:** #1857
**Moved from:** sk-server ADR-0074 on 2026-11-29

> **Amended by the 2026-08-22 postscript** (operator decision, bead
> sk-rax8.1): JSONL file sinks are narrowed to local/CI test artifacts and
> OpenObserve (via the OTLP projection) becomes the operator-facing consumer on
> deployed hosts. D-1/D-2 and the event schema are unchanged; the Rationale's
> "file-based consumers are primary" now applies to offline readers only.

---

## Context

The 2026-07-15 architecture review of the player-facing stack (full evidence on
issue #1857 and PR #1856) found the bottom of the stack already unified and the
middle fragmented:

- **Unified today:** one tool registry (`@spellkave/companion-agent`
  `tools.ts` `toolDefinitions`, #1380) and one substrate path (`@spellkave/world-client`
  `ActorClient` + readers; every actor — LLM player, human cockpit, and
  deterministic NPC alike — reaches the kernel through the same reducers).
- **Fragmented today:**
  1. **Three hand-maintained tool-membership lists** — the registry itself,
     the wanderer's `buildTools` (`world-explorer/src/wanderer-agent.ts:560`),
     and `player-core`'s `PLAYER_COMPANION_TOOLS` (`player-core/src/index.ts:96`).
     Adding one tool means editing three places.
  2. **Two independent pi-agent episode loops** — the wanderer
     (`wanderer-agent.ts:783`, three-tier budget bounding at
     `decideBounding:300`) and the browser chat session
     (`player-runtime/src/chat-session.ts:138`, gateway stream + turn
     telemetry). Disjoint reimplementations of "run a bounded agent session."
  3. **Three host-specific telemetry channels, none complete** — wanderer
     runs write JSONL artifacts under `.local/campaign-runs` (read by the
     playtest judge and by `apps/progress-explorer`); the chat session emits
     its own `logInteraction` browser events; coding agents use
     `pi-otel-logs` → OTel (ADR-0030 — a *separate* concern). No two hosts
     produce the same data.
  4. **An odd dependency edge** — `pi-player → world-explorer` exists only to
     obtain the tool set (`connect.ts:59`), dragging the explorer episode
     runner and `agent-scenarios` into the human cockpit.
  5. `@spellkave/player-core` owns no agent loop; it is a thin wrapper, not
     the shared layer its name implies.

Consumers that need uniform run data already exist: the playtest judge
(evaluates a session from run artifacts), `apps/progress-explorer` (visualizes
retained runs), the chat UI (live turn status), and — once external users
arrive — beta-test observability. A DM/administrator actor role has no home in
the stack at all today (it exists only as read-only design lenses). And the
same runtime must serve more than one KIND of run: playing through a campaign,
observing/wandering the world, driving a single combat beat, judging a
finished session.

Binding constraints carried forward unchanged: NPCs and the campaign companion
stay deterministic (ADR-0034 — no in-loop LLM decisions); coding-agent
telemetry stays separate (ADR-0030); observability is a surface, not a feature
(ADR-0002).

## Decision

Restructure the actor-facing stack into four layers with two new packages
whose names and contracts are **driver- and use-case-agnostic** — pi-agent is
the first driver behind an interface, never the contract; "episode" is one run
kind, never the schema's spine:

```
HOSTS (thin)      world-play / world-play-chat · playtest-loop · pi-player ext.
                  · future DM cockpit / beta app — configuration + UI only
                        │
AGENT RUNTIME     @spellkave/agent-runtime           (NEW)
                  · ONE bounded session runner:
                    runAgentSession({role, run_kind, driver, bounding, sinks})
                    (extracted from runWandererEpisode: agent lifecycle +
                    three-tier budget bounding + timeout + dry-streak)
                  · DRIVER interface; first driver = pi-agent adapter
                    (others may follow without touching hosts or contract)
                  · role profiles PLAYER | DM | ADMIN = tool subset + prompt
                    base + budget profile + SUBSTRATE BINDING (token
                    provenance, reader scope)
                  · natively emits agent-observability events — hosts inject
                    sinks, they cannot bypass emission
                        │
TOOL REGISTRY     @spellkave/companion-agent          (exists; LLM-agnostic)
                  · single source of tool schemas + implementations
                  · NEW: exports role-scoped tool subsets
                    (e.g. playerFacingToolDefinitions)
                        │
SUBSTRATE         @spellkave/world-client ActorClient/readers → kernel reducers
                  (unchanged; affordance cache stays the ground truth for ALL
                  actors)

SIDE-BY-SIDE      @spellkave/agent-observability      (NEW; driver-agnostic)
                  · versioned OWN event schema `agent-run-events/v1`:
                    run_start/end · turn_start/end · tool_call · budget_tick ·
                    terminal · gap_report, in an envelope of {run_id,
                    run_kind (campaign_playthrough | world_observation |
                    combat_beat | …), actor_id, role, controller_kind
                    (llm_player | deterministic_npc | companion | human),
                    driver, model?, seed, ts}
                  · emit API — used by agent-runtime AND by the deterministic
                    NPC/companion runners (they never touch agent-runtime)
                  · sink interface; initial sinks: JSONL run artifact
                    (canonical, file-based), OTel projection, browser gateway
                  · read/projection API (run index, filters, aggregation) —
                    the single consumption path for the playtest judge,
                    progress-explorer, and future inspection layers
```

1. **`@spellkave/agent-runtime` (new name, new package).** The only place an
   LLM agent loop exists. The driver (today: pi-agent) sits behind an adapter
   interface so the runtime name, contract, and hosts survive a driver change.
   `player-core` is retired into it (its cockpit prompt base and tool wrapping
   move here). Role is a first-class parameter and reaches DOWN to substrate
   binding — a DM/ADMIN role is not just a prompt and tool list but a
   different token provenance and reader scope. `run_kind` is a first-class
   parameter so campaign playthroughs, world observation, and single combat
   beats share one runner.
2. **`@spellkave/agent-observability` (new package, deliberately outside
   agent-runtime).** Emission AND consumption of run data live together, so
   LLM actors and deterministic NPCs produce the same event stream and every
   analytic consumer reads through one API. The schema is our own compact
   versioned JSONL contract (`agent-run-events/v1`); OTel is a projection
   sink, never the source of truth.
   **Naming disambiguation (binding):** this package observes WORLD ACTORS.
   It is not ADR-0030 coding-agent telemetry, whose OpenObserve streams are
   confusingly similarly named (`agent_events_raw`, `agent_traces_raw`). The
   OTel sink MUST use distinct resource/service names and MUST NOT write into
   the coding-agent streams; the canonical store stays file-based run
   artifacts either way.
3. **Tool membership is exported by the registry, not curated by consumers.**
   `companion-agent` exports named role subsets; the wanderer, agent-runtime,
   and pi-player consume them. Explorer-only meta-tools (`report_gap`,
   `conclude`) become opt-in meta-tools alongside the subsets.
4. **Hosts are thin.** A host contributes configuration (role, run kind,
   driver/model wiring, sinks, UI); it never defines tools, agent loops, or
   event shapes. Identical observability across hosts holds by construction.
5. **The deterministic boundary is untouched.** NPC policies and the campaign
   companion keep acting via companion tools/SDK (ADR-0034) and gain
   agent-observability emission only.

## Rationale

- **Driver-agnostic naming now, while it is cheap.** pi is the agreed
  implementation basis, but it is an implementation detail of the runtime,
  not its contract. Naming the layer after the driver would make every future
  driver change a rename-or-lie decision.
- **Use-case-agnostic schema.** "Episode" was wanderer vocabulary. The same
  observability serves playing a campaign, observing the world, and driving a
  beat — so the schema's spine is the RUN with a `run_kind` discriminator,
  not any single use case.
- **Observability inside the runner, not a wrapper above it.** A layer hosts
  call *through* can be forgotten or bypassed — that is precisely today's
  failure mode (three partial channels). Events emitted natively by the
  session runner with injected sinks make parity unavoidable.
- **Own schema, OTel as projection.** The two primary consumers (playtest
  judge, progress-explorer) are file-based and must work offline from run
  artifacts; a compact versioned JSONL contract serves them directly, and the
  ops/beta path is a sink. OTel-native would invert the dependency and couple
  in-world observability to collector availability.
- **One package for emit + read.** The moment emission and consumption live in
  different places, schemas drift apart again. The reader API in the same
  package is the enforcement mechanism.
- **NPC parity requires the observability package to sit beside, not above,
  the registry.** NPCs must emit the same events without depending on the LLM
  layer; therefore `agent-observability` depends on nothing LLM-specific.
- **New names were cheap at decision time** (before an external deployment);
  `player-core` no longer fit a layer that also carries DM/ADMIN roles.

## Alternatives considered

- **Driver-specific naming (`@spellkave/pi-runtime`)** — the session's first
  draft: rejected in review; pi is the first driver behind an interface, and
  the package name should outlive it.
- **Episode-centric naming and schema (`@spellkave/episode-telemetry`,
  `episode-events/v1`)** — also the first draft: rejected; "episode" is one
  run kind among several (campaign playthrough, world observation, combat
  beat), and "telemetry" invites conflation with ADR-0030 coding-agent
  telemetry.
- **Observability as a stack layer above the runtime:** rejected — bypassable
  by hosts, and unreachable for the deterministic NPC path, which must not
  depend on the LLM layer.
- **OTel-native event schema:** rejected — file-based consumers are primary;
  OTel becomes one sink/projection. (Coding-agent telemetry, ADR-0030, keeps
  its own OTel-native pipeline; the two must not be conflated.)
- **Evolve `player-core` in place:** rejected — the package would silently
  change meaning (player-only wrapper → role-carrying runtime); a new name
  makes the layer's contract legible and the retirement explicit.
- **Tool-subset unification without runner extraction:** rejected — it kills
  the three-list drift but leaves the second agent loop (chat-session) and
  the observability fragmentation in place.

## Consequences

- #1857 becomes the staged implementation plan (stages S1–S5 on the issue:
  tool-subset export → agent-observability package → agent-runtime extraction
  with role profiles + driver interface → pi-player dependency cut → consumer
  migration of judge + progress-explorer onto the read API).
- Behavior is pinned by: the wanderer tool-set determinism test, companion
  twins, the playtest loop entry (`run-play.ts:407`), world-play e2e /
  world-play-live, and progress-explorer's index build. Walkthrough golden
  snapshots may churn where reader output shapes change; regen is expected.
- `pi-player` drops its `world-explorer` dependency; `player-core` is retired.
- The playtest judge and progress-explorer migrate from raw artifact parsing
  to the `agent-observability` read API; until migrated they keep reading the
  JSONL artifacts, which remain the canonical sink format.
- A future DM cockpit and ADMIN tooling get a defined seam (role profile +
  substrate binding) instead of ad-hoc privileged paths; a future non-pi
  driver gets a defined seam (driver adapter) instead of a parallel stack.

## Postscript — 2026-07-16 — As-built verification (PR #1868)

A code-verification pass for PR #1868's architecture diagrams confirmed this
ADR's shape holds, with three factual clarifications:

- **pi-player is exempt from native emission** (decided as Option A on #1865,
  closed): its agent loop lives in the external pi.dev CLI, outside this
  stack. It uses `createPlayerCockpit` for tool wrapping but emits via
  `createRunEmitter`/`createJsonlFileSink` directly (`driver: "pi-dev"`),
  bypassing `runAgentSession`/`createInteractiveSession`. "The one agent
  loop" holds for in-repo drivers only.
- **Two runtime entry points shipped, not one:** `runAgentSession` (one-shot
  bounded session, wanderer/playtest) and `createInteractiveSession`
  (per-prompt bounded browser-chat controller) — both native, both
  mandatory-emitting.
- **The NPC→observability bridge is host-layer code, not package code:**
  `npcRunEventSink` lives in `world-explorer`, not `@spellkave/npc`, which
  carries zero `agent-observability` dependency — the ADR-0034 boundary is
  intact.

## Postscript — 2026-08-22 — Deployed-host consumption narrowed to the OTLP projection (sk-rax8.1)

This postscript does not supersede the ADR; D-1/D-2 stand intact. The schema
is still our own `agent-run-events/v1`, `createRunEmitter` is still the single
emission path, and OTel remains a projection sink of that stream — it is not
made the source of truth. What this postscript narrows is the **consumption**
side described in the Rationale ("file-based consumers are primary") and the
Alternatives entry ("file-based consumers are primary"):

- **JSONL file sinks are local/CI test artifacts.** `createJsonlFileSink`
  (`AGENT_RUN_EVENTS_FILENAME = "agent-run-events.jsonl"`) exists for
  deterministic fixtures, byte-stable via `createRunEmitter({ deterministic:
  true })`, and for the offline readers (`parseRunEvents`, `buildRunIndex`,
  the playtest judge, `@spellkave/host`). Deployed hosts do not read
  them — except the legacy gateway spectator recorder (third bullet), which
  still writes and serves one until sk-rax8.2 retires it.
- **On deployed hosts the operator-facing consumer is OpenObserve** via the
  OTLP sink (`OTEL_STREAM_NAME = "world_actor_run_events"`,
  `world_actor_traces`; wiring tracked by sk-rax8.3). Observed sample as of
  2026-08-22: the Triton gateway and NPC hosts export to the local collector;
  no other runtime reader of the event stream exists **except** the legacy
  gateway spectator recorder below.
- **No new served transcript surface is admitted.** The existing gateway
  spectator recorder and its endpoint (`packages/spellkave-player-mcp/src/transcript.ts`,
  `GET /transcripts/<slug>`) stay live but deprecated; their retirement and
  the CI gate that will turn this sentence into a mechanized invariant are
  bead sk-rax8.2 (deferred). Until that gate exists this is a process rule,
  not a proven exclusivity claim (doc-truth rule sk-fr4).

## Postscript — 2026-08-27 — canonical registry ownership

ADR-0125 refines package placement without superseding this ADR's unified membership decision. Role-neutral contracts belong to `@spellkave/tool-contracts`, transport-neutral binding to `@spellkave/tool-runtime`, browser-safe PLAYER/DM execution and role maps to `@spellkave/tool-player`, serialized session hosting to `@spellkave/host`, and Pi delivery conversion to `@spellkave/tool-agent-adapter`. D-1 through D-3 stand unchanged.

## Postscript — 2026-08-29 — Host lifecycle and HTTP-edge rows (sk-0m4.120.10–.13)

Additive vocabulary only; D-1 through D-3 and both earlier postscripts stand.
Readers are unknown-type-tolerant by contract, so no consumer needed a matching
change. What round-2 grading of the hosted MCP self-play (sk-0m4.120.7) showed
was that the projection could not answer "which act wedged", "was it the edge
or the daemon", or "did the pod restart" without the transcript or an expired
k8s event. The stream now carries:

| `event_type` | Emitter | Payload (scalars only) |
|---|---|---|
| `tool_call` (extended) | remote MCP gateway | `+ outcome`, `awaiting_response`, `action_id`, `target_ref`, `result_status` (from the modelled act receipt), `error_code` (daemon-handler code next to `error_category`), `error_class` (sk-0m4.120.36: constructor name of the throw behind `internal_error` — an identifier, never a message) |
| `tool_call` (extended) | tool-player `invoke`, session daemon, remote MCP gateway | `+ total_rows`, `matched`, `shown`, `truncated` on `spellkave_affordance_targets` / `spellkave_affordance_actions` only (sk-0m4.120.42: the page's listing counts, lifted from the result's `details` / `structuredContent`; never a handle, row or text) |
| `http_request` | remote MCP gateway, run `mcp-<correlation_id>` | `http_status`, `route` (matched pattern, never a URL), `duration_ms`, `http_method`, `correlation_id`, `cf_ray` |
| `gateway_start` | remote MCP gateway, process run `mcp-gateway-<uuid>` | `image_tag` |
| `session_attach` / `session_resubscribed` | remote MCP gateway | `spawned`, `world_slug` |
| `subscription_lost` | remote MCP gateway **and** the session daemon | `cause` (transport code or `world_connection_lost`) |
| `session_detach` | remote MCP gateway | `reason` (`invoke_timeout`, `token_rotated`, `reattach_failed`, transport code) |
| `daemon_exit` | session daemon, before its `run_end` | `reason` (`shutdown`, `idle_timeout`, `world_connection_lost`, `error`) |

Two envelope refinements come with it: `controller_kind` gains `"service"` for
rows a host process emits about itself (no actor decision behind them), and the
OTLP resource carries the standard `service.version` attribute from
`SPELLKAVE_IMAGE_TAG` (the tag Pulumi rolled) on logs, traces and metrics —
still the world-actor `service.name`, never an ADR-0030 stream. The disclosure
boundary (`OTEL_SAFE_EVENT_DATA_FIELDS`) admits exactly the fields above; the
utterance, observation, reply text, URL, query and bearer stay out, and the
emitter drops any lifecycle payload that would re-introduce the raw OAuth
subject.

## Postscript — 2026-08-30 — `rule` admitted to the disclosure boundary (ADR-0114)

This postscript does not supersede the ADR; D-1/D-2 stand intact, the schema
remains `agent-run-events/v1`, `createRunEmitter` remains the single emission
path, and OTel remains a projection sink rather than the source of truth. The
2026-08-22 postscript's narrowing of deployed-host consumption to that
projection also stands — and is precisely what makes the amendment necessary.

[ADR-0114](https://github.com/b4mad-technologies/sk-npc-host/blob/main/adr/0114-diagnosability-contract-for-autonomous-actors.md) admits **one**
new field to `OTEL_SAFE_EVENT_DATA_FIELDS`:

| `event_type` | Emitter | Payload (scalars only) |
|---|---|---|
| `brain_decision` (extended) | `@spellkave/npc` seat cycle | `+ rule` — a stable identifier for the decision branch taken, specific enough that two distinct branches never share one; an identifier, never prose and never a payload |

The reason it is one field and not a guard map: guards are a dynamic per-brain
shape, and this ADR's allowlist is deliberately flat, literal and scalar-only so
that the boundary stays reviewable at a glance. Admitting a registry of every
brain's guard names would retire that property. Guard values therefore stay in
the canonical JSONL — the richer local artifact this ADR already describes —
and only the branch identifier crosses.

ADR-0114 also records what the boundary's correct operation had been mistaken
for: because `reasoning` was never admitted, a brain's prose summary has never
reached OpenObserve, which bead `sk-0m4.120.23` reads as missing span
attributes. That was the allowlist working as designed, not an emitter defect.

## Postscript — 2026-09-01 — decision-input keys (ADR-0114 D-2 option A)

This postscript does not supersede the ADR; D-1/D-2 stand intact, the schema
remains `agent-run-events/v1`, and OTel remains a projection sink. The 2026-08-30
postscript's admission of `rule` stands.

[ADR-0114](https://github.com/b4mad-technologies/sk-npc-host/blob/main/adr/0114-diagnosability-contract-for-autonomous-actors.md) now also
admits seventeen literal decision-input key names to `OTEL_SAFE_EVENT_DATA_FIELDS`
(the original eleven census names plus Aldwin's six wait-branch keys:
`levelBand`, `offerPresent`, `applyPresent`, `advancementLive`, `heardQuestion`,
`speakable`). The nested `inputs` map (renamed from `guards`) is not itself a
scalar and does not cross; unlisted names are dropped. `closedForLevel` and
`offeredForLevel` stay JSONL-only — they live under `reasoning.state`, not in
the emitted `inputs` map. Tripwire: revisit above 25 distinct input names
(decision-input census today: 17). WorldEvent TABLE header projection
additionally admits `event_id`, `tick`, `event_kind` on the same SAFE list
(not decision-input names); combined distinct names at that list tail: 20.
Measured census and the wait-branch admission live in ADR-0114's 2026-09-01
postscripts.

## Postscript — 2026-09-02 — `session_detach` reason `route_changed` (sk-jay0.6.37.14)

Additive vocabulary only; D-1 through D-3 and earlier postscripts stand.
`session_detach.reason` also admits `route_changed` when a new token for a
subject resolves to a different world, actor, or `no_seat` than the cached
route. A new token whose resolved seat is identical still detaches with
`token_rotated` and rebuilds the client — the attach closure captures the
token, so keeping the old client would reconnect with an expired JWT. The
same token and same seat keep the existing client and do not re-resolve.

## Postscript — 2026-09-03 — `world_lifecycle` rows (sk-jay0.6.38)

Additive vocabulary only; D-1 through D-3 and every earlier postscript
stand. Readers are unknown-type-tolerant by contract, so no consumer needs
a matching change. The gap this closes: the load → boot → ready → unload
path crossed three services (the Account API, the npc-host, the gateway)
with no shared row shape, so a stuck or crash-looping load could be read
off only by combining a `GET`, a k8s event, and pod logs. One new
`event_type`, `world_lifecycle`, with a `phase` field, closes it — one
type keeps every dashboard/doctor query to `WHERE
event_type='world_lifecycle'` instead of a nine-way union:

| Emitter group | Phases | Payload (scalars only) |
|---|---|---|
| Account API job watcher, run `run_id = job_id` | `load_requested`, `job_created`, `job_running`, `job_succeeded`, `job_failed`, `npc_host_restart_requested`, `world_ready`, `unloaded` | `outcome`, `world_slug`, `job_id`, `job_kind`, `duration_ms`, `boot_ms` (`world_ready` only), `image_tag`, `error_code` |
| npc-host boot path, process run | `host_start`, `host_boot_failed`, `seat_boot_failed`, `host_ready` | `outcome`, `world_slug`, `duration_ms`, `failure_class` (`env`, `node_unreachable`, `binding_drift`, `not_provisioned`, `bootstrap_failed`, `no_seats`, `all_seats_failed`), `error_class` |
| Gateway route resolution | `route_probe_failed` | `outcome`, `world_slug`, `error_class` |

`world_slug` is required on every row; job-owned phases also carry
`job_id`/`job_kind` so a load and its rows join without ambiguity. The
disclosure boundary (`OTEL_SAFE_EVENT_DATA_FIELDS`) admits exactly five
new fields for this addition — `phase`, `job_id`, `job_kind`, `boot_ms`,
`artifact_digest` — reusing `outcome`, `world_slug`, `duration_ms`,
`image_tag`, `failure_class`, `error_class`, `error_code` already on the
list. Full phase vocabulary, per-phase tolerances, and the derived
per-world status table are in
[`openspec/changes/archive/2026-10-09-world-lifecycle-telemetry`](https://github.com/b4arena/spellkave/tree/caabec3c9a6160c10a7f394be9159638fe951144/openspec/changes/archive/2026-10-09-world-lifecycle-telemetry)
and `ledger/designs/world-lifecycle-telemetry.md` § "The event family" —
cited rather than duplicated here.

## Postscript — 2026-09-03 — `deployment.environment` resource attribute (sk-jay0.6.38.13)

Additive only; D-1 through D-3 and every earlier postscript stand. The gap
this closes: hosted workloads and developers' local runs both project into
the same shared OpenObserve, and nothing on a row said which was which — a
dashboard or doctor query over `world_actor_run_events` /
`world_actor_traces` read hosted and local activity as one undifferentiated
stream.

**Key.** `deployment.environment` (the older OTel semantic-conventions key,
not `deployment.environment.name`) is the one Spellkave hosts set, because it
is also the collector's existing hygiene key
(`infra/triton-observability/assets/otel-collector.yaml`'s `resource`
processor already inserted `deployment.environment=otel-sink` on any record
arriving with neither key, to guarantee the column always exists). Adopting
the same key means a host that sets it correctly overrides that default
instead of adding a second, differently-named column. `.name` is still
accepted alongside it for any exporter that already emits the newer form
(`OTLP_LOG_SAFE_RESOURCE_ATTRIBUTE_KEYS`,
`packages/spellkave-agent-observability/src/otel.ts`), but is not itself
projected by any current Spellkave emitter.

**Values.** Every emitter sets the attribute via `OTEL_RESOURCE_ATTRIBUTES`:
hosted workloads project `prod`; a developer's local node projects
`local-<worktree>`. A row carrying the collector's own default,
`otel-sink`, is not a real environment — it means the emitter never set the
variable (a pre-roll row, predating this change, or a host that forgot the
env var), and is treated as a distinct "unlabelled emitter" condition by
consumers, not folded into either `prod` or a local bucket.

**Live columns** (OpenObserve flattens the OTel resource attribute per
signal): logs stream `world_actor_run_events` → `deployment_environment`;
traces stream `world_actor_traces` → `service_deployment_environment`;
metrics → label `deployment_environment` (no `service_` prefix, since
OpenObserve does not carry the same resource/attribute split for metrics
that it does for traces).

**Consumer filtering.** `scripts/dev-deploy/phobos/player-mcp-ops.sh`'s three
sink queries (world_lifecycle newest row, tool_call freshness, npc_cycle
count) and `scripts/sim/world-lifecycle-proof.sh`'s phase/event queries now
add the predicate, scoped by `SPELLKAVE_DEPLOYMENT_ENVIRONMENT` (default
`prod`), validated as a `[a-zA-Z0-9_-]+` identifier before use. The doctor
additionally flags, per world, a `world_lifecycle` row that exists only
under `otel-sink` and never under the configured environment — a distinct
`world_lifecycle_environment` check, `degraded` (not the ordinary
"no rows yet" `skip`), because it is evidence of a real misconfiguration
rather than absence of data. The "Spellkave Game World Operations" and
"Spellkave MCP Play Runs" OpenObserve dashboards gained a matching
`environment` selector (default `prod`) alongside the existing `world`
selector, applied everywhere the dashboard already filtered by world; a
few panels that carry no per-row world dimension today (SpacetimeDB scrape
freshness/up, the WORLD-actor exporter-heartbeat bar, and the two
all-worlds gateway HTTP panels) are, for that same reason, not yet
environment-scoped either — noted in the affected dashboards' own
introduction panels rather than silently narrowed.

Full design and file-by-file detail: bead sk-jay0.6.38.13.

## Postscript — 2026-09-15 — `session_token_refreshed` (sk-jay0.5.14.15)

Additive vocabulary only; D-1 through D-3 stand. This refines the 2026-09-02
postscript's same-seat case. With 900 s WorkOS access tokens every MCP client
refreshes its bearer several times per hour, and each refresh used to emit
`session_detach` `token_rotated` plus a fresh `session_attach` and a full
catalog probe. The resource server verifies every token against the one
configured issuer, so a new token for the same `sub` is the same
`BLAKE3(iss|sub)` world identity, and SpacetimeDB checks a token only when a
connection opens. The gateway now verifies the cached seat with one probe of
the cached world only; when the same actor is still bound there it keeps the
live session and emits a new `session_token_refreshed` row (`world_slug`).
The stored bearer is updated, and the session attach closure reads it at
attach time, so a later reconnect presents the refreshed token. A miss, a
different actor, or a failed probe of the cached world falls through to the
full resolve, which keeps `route_changed`. The gateway no longer emits
`token_rotated`; historical rows keep it.

## Deterministic reaction artifact evidence (2026-10-10)

The recorded story projects absolute reaction clocks and visibly prefixed recording references at the host sink, retaining original parameters, responses and full revision inputs in the raw-oracle run upload. Production tools and dispatch retain their original revisions and deadlines. Exact byte comparison applies to the labeled artifact; semantic counterexamples and raw evidence preserve the runtime evidence contract. Missing witnesses or sink failures invalidate artifact acceptance after gameplay completes.

## Postscript — 2026-11-12 — Rust npc-host `brain_decision` rows (sk-jay0.1.55.60.35)

Additive vocabulary only; D-1 through D-3 and every earlier postscript stand.
The Rust npc-host (ADR-0167) exports its NPC, DM and scripted-seat decisions as
`brain_decision` rows on `world_actor_run_events`, in the envelope the retired
TypeScript seat workers used (`role` `NPC` or `DM`, and `PLAYER` for
checkout-only scripted seats; `controller_kind` `deterministic_npc` for all
three — the closed `ControllerKind` has no scripted-player value and this
postscript adds none), so existing queries read them unchanged. The Rust host
is a second producer of the `agent-run-events/v1` OTLP projection, outside
`createRunEmitter`; for NPC kinds other than the DM these rows are the only
durable copy of a decision, since no canonical JSONL stands behind them on a
deployed host. Transport and
volume follow operator decision sk-w8zx.129: a bounded queue and a dedicated
exporter thread, every non-wait decision at full rate, an identical consecutive
wait folded into one row with a counter. The disclosure boundary
(`OTEL_SAFE_EVENT_DATA_FIELDS`) admits exactly three new scalar fields:
`intent_kind` (closed intent vocabulary), `record_type` (closed DM record
vocabulary) and `repeat_count` (folded identical waits). The rows reuse `rule`,
`viewKind`, `action_id`, `target_ref`, `cause_kind`, `cause_id`, `world_slug`
and the seventeen decision-input names already on the list; no summary,
utterance, intent arguments or candidate list crosses. The decision-input
census stays 17. A Rust test pins the host's field set to the TypeScript list
(`crates/spellkave-npc-host/tests/decision_export_boundary.rs`).

## Postscript — 2026-12-01 — SDK package layout

The standalone agent runtime and companion packages are historical in this
SDK. Agent observability remains in `@spellkave/agent-observability`. For
the current registry and execution package ownership, see [ADR-0125](0125-tool-package-graph-migration-contract.md#decision).
