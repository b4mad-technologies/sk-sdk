---
title: "ADR-0072: One Authoring Engine — the world-author Library Owns Composition, the CLI Is Instrumentation"
summary: "Assign composition to the world-author library and expose it through CLI instrumentation."
kind: decision
audience: [developer]
quality: unverified
tags: [architecture]
---

# ADR-0072: One Authoring Engine — the world-author Library Owns Composition, the CLI Is Instrumentation

**Status:** Active
**Date:** 2026-07-02
**Author:** @durandom
**GitHub Issue:** [#1360](https://github.com/b4arena/spellkave/issues/1360)
**Moved from:** sk-server ADR-0072 on 2026-11-29

## Context

Two authoring pipelines write the same world-fixtures through the same render/
validate primitives, and neither's documentation acknowledged the other
(#1360, part of the external-audit campaign #1357):

1. The **`spellkave-author` CLI** (`packages/spellkave-author-cli/`, 478-line
   dispatcher over `packages/spellkave-world-manifest/src/patch.ts`) — the path
   the `spellkave-authoring` skill teaches. Nine patch ops as of #1361
   (`add-entity` … `add-capability-grant`), every one a flat single-row
   (or row-plus-tags) insert with upsert-by-identity semantics.
2. The **driver corpus** — 54 `scripts/srd/author-*.ts` files (~10,000 lines,
   still growing: one landed while this decision was being drafted) plus 19
   `scripts/phandelver/author-*.ts` siblings, over
   `scripts/srd/behavior-cluster.ts` (1,023 lines) — the path the
   `srd-behavior-loop` skill mandates.

An evidence inventory (2026-07-02, recorded in #1360) established:

- **87% of the SRD drivers (46/53 at time of inventory) are declarative**:
  they build an `ActorBehavior[]` and call one entry point,
  `authorBehaviorFragment`. The engine underneath, `clusterRows`, is a ~500-line
  generic shape dispatcher (7 shapes: `aoe / single-target / zone /
  scheduled-zone / env-state / summon / outcome-graph`) that expands one typed
  declaration into the full behavior chain — `capability_definitions`,
  `outcome_templates`, `affordance_templates`, `action_definitions`,
  `consequence_templates`, `consequence_frame_writes`, graphs, spatial state.
- **The corpus contains zero hand-written TOML.** Every driver renders through
  `@spellkave/world-manifest`'s `renderSchemaManifestJson` and the same
  wasm-compiled Rust validator the server runs at admission.
  `behavior-cluster.ts` is a downstream SDK consumer with a composition layer
  on top — not a rival implementation.
- **The CLI's nine patch ops touch none of the behavior chain.** 48 of 53
  drivers exist to author exactly the tables no patch op writes. Making that
  chain op-expressible means porting the 7-way shape state machine into the
  patch surface — a composition engine, not "one or two more mechanical ops".
- **The drivers are a live regeneration pipeline, not one-shot provenance**:
  they are re-run in bulk after schema/render changes and are designed to
  regenerate byte-identical output (`world-fixtures/srd/SRD-MAP.md` records
  both). CI validates the committed TOML but never re-executes drivers —
  generate-then-commit, not build-time codegen.
- **`@spellkave/world-manifest` is already a de facto shared library** with
  four-plus independent consumer classes: the CLI, the ~73 driver scripts,
  `packages/spellkave-companion-agent`, `packages/world-explorer`, and the
  browser workbench `apps/world-author` — the last importing the package
  directly and bypassing the CLI entirely. `docs/modding/authoring-process.md`
  already names the library functions (`patchManifest`,
  `renderSchemaManifestJson`, `validateManifestToml`), not CLI subcommands, as
  "the ONLY legal way to write".
- **Convergence is already happening informally**: #1361's
  `add-capability-grant` op was extracted from an idiom used by 49 of 53
  drivers. What is missing is the ruling that says which surface owns what,
  so improvements stop landing on one side only.

The decision weight is goal 4 of the strategic lens (#1357): which shape gives
an AI agent the **shortest valid, token-efficient path from natural language to
admitted fixture content** — not which is architecturally prettiest.

## Decision

### D-1: `@spellkave/world-manifest` is the single authoring engine

The library is the canonical authoring **engine** for programmatic composition
— the composition layer *above* the manifest contract ("authoring surface"
stays what ADR-0025 D-1 defined it as: the manifest).
The composition layer currently living in `scripts/srd/behavior-cluster.ts`
(`ActorBehavior`, `clusterRows`, `mergeRowTables`, `renderFragmentFromRows`,
`renderCompleteManifest`, `authorBehaviorFragment`, `INSTANCE_ROW_TABLES`) is
**promoted into `packages/spellkave-world-manifest` as a first-class, documented
library entry** (implementation tracked in
[#1526](https://github.com/b4arena/spellkave/issues/1526), which also carries
the migration order). Until that lands, `behavior-cluster.ts` is the interim canonical
home: new shapes are added there and nowhere else.

Composition never bypasses the manifest contract: the library builds
schema-shaped manifest JSON and renders/validates through the same
wasm-compiled `spellkave-validate` the server runs at admission. ADR-0025 D-1
(manifest is the only public admission contract) and D-3 (validation precedes
admission) are unchanged; this ADR allocates *tooling* ownership above that
contract.

### D-2: The CLI's charter is fixed — instrumentation plus mechanical edits

`spellkave-author` keeps and grows: `docs query`, `examples show`,
`schema manifest|dsl`, `manifest inspect|validate|lint`, `manifest render`
(pass-through of the library render), and **flat-row patch ops** — an op is
admissible when it writes one row (plus its identity tags) with
upsert-by-identity semantics against an existing identity closure
(`add-capability-grant` is the model case; flat definition rows like
grid/session/resource definitions are eligible future ops). An op is
**inadmissible even when it writes a single row** if that row's payload embeds
an effect-primitive or frame-write chain (`primitives_csv`,
`parameters_schema_json`, `consequence_frame_writes.frame_write`,
`outcome_expression_source`, or any outcome-graph node/edge): such rows are
behavior composition and belong to D-1, regardless of row count.

The CLI **never grows behavior-chain composition**: no `compose` subcommand, no
ops that expand one payload into the capability→outcome→affordance→action→
consequence→frame-write chain, no loop/templating payloads. That would be a
second authoring language competing with the schema-JSON manifest the library
already composes — rejected on ADR-0025 grounds (Alternatives, B).

### D-3: Driver-file freeze — no new `author-*.ts` without citing this ADR

The per-mechanic driver file is a copy-growth pattern (54 files and counting).
From this decision on, a new `author-*.ts` driver file must carry an
`ADR-0072` citation comment stating why a new file is warranted, enforced by a
baseline-grandfathered CI grep (`scripts/ci/check-authoring-driver-freeze.sh`).
The gate enforces `scripts/srd/` immediately (the corpus this ruling
inventoried); `scripts/phandelver/` joins when #1526's migration reaches it —
extending the glob mid-campaign would redden the running Phandelver chapter
loop's PRs, which this decision must not disturb. Growth redirects instead:

- another spell/monster of a proven shape → a data entry in an existing
  batch/table driver, not a new file;
- a genuinely new shape → the composition layer (D-1), reviewed;
- a flat definition row → a CLI patch op (D-2).

### D-4: Both skills carry the boundary

`spellkave-authoring` (CLI-first) and `srd-behavior-loop` (driver-first) each
carry a cross-referenced "which surface when" table naming this ADR, so an
agent picking an entry point pays no decision cost. The shared agent contract
(`docs/modding/authoring-process.md`) references the ruling.

## Rationale

- **The evidence forecloses B.** Nine of nine patch ops are flat-row inserts;
  the behavior chain that 48/53 drivers author is untouched by all of them.
  Expressing it via ops means porting `clusterRows` into a CLI payload
  language — the exact "second compose language beside the manifest" ADR-0025
  exists to prevent. Two drivers (`author-attack-derivation.ts`,
  `author-knockout.ts`) additionally compute derived-stat DSL *expression
  strings*, which no row-insert model covers at all.
- **C is largely already true.** The library is the engine every surface —
  CLI included — renders through; the shared agent contract already names
  library functions as the legal write path; the browser workbench imports the
  library directly. This ADR mostly stops pretending otherwise.
- **The boundary is the agent-ergonomic optimum, not a compromise.** For a
  behavior, one typed `ActorBehavior` declaration is the shortest valid path:
  validity-by-construction from TS types, one render, one validate — versus
  dozens of CLI invocations that could never carry the chain's cross-row
  bindings. For a one-row edit ("grant this actor that capability"), one patch
  op is the shortest path — no script, no imports, one JSON payload. Each
  surface wins exactly where the other loses; the ruling assigns each its
  winning half.
- **Keeping the CLI's mechanical ops is deliberate** (contra pure C): #1361
  demonstrated that extracting a high-frequency driver idiom into an op removes
  real token cost from every future session. Demoting the CLI to queries-only
  would re-inflate that cost.

## Consequences

### Positive

- One engine, one home for shapes, one ruling to cite; improvements land once.
- The batch-driver corpus can collapse to data tables over a library entry
  point (follow-up), ending the near-duplicate-file growth pattern.
- The third-party modder story becomes "import the library" — identical to the
  first-party path, instead of a fork of 54 example scripts.
- The CLI stays small (478 lines) and honest: instrumentation + mechanical
  edits, no parallel language.

### Negative

- Behavior authoring requires a TS/JSON declaration; there is deliberately no
  pure-CLI path to a full behavior chain. Accepted: that is what the render
  path is for.
- Promoting the composition layer into the package is a real refactor with 54+
  call sites — deferred to
  [#1526](https://github.com/b4arena/spellkave/issues/1526), with the interim
  rule (D-1) holding the line meanwhile.

### Known Gaps

- **G-1:** The buff/debuff family (bane, bless, guidance, hex, …) hand-rolls
  per-file condition definitions plus bespoke predicate strings that
  `ActorBehavior` cannot yet absorb — library-evolution backlog, not a license
  to add files.
- **G-2:** The dual-output split (`INSTANCE_ROW_TABLES` partition, used by the
  two largest drivers) is not exposed through `authorBehaviorFragment`.
- **G-3:** DSL expression *computation* (derived-stat formulas as source
  strings) remains raw string composition in TS — outside any row model; a
  typed expression builder is a separate future decision.

## Alternatives Considered

### Alternative A: Declare roles and document only

Add "which tool when" tables to both skills and stop there. Cheapest, kills
the per-session decision cost, and its documentation half ships with this ADR
anyway (D-4). Rejected as the *terminal* state: it leaves the copy-growth
pattern (54 files and counting), the one-sided improvement flow, and the
duplicated buff/debuff boilerplate untouched.

### Alternative B: Absorb the drivers into the CLI

Grow patch ops / add a `compose` subcommand until driver patterns are
CLI-expressible; freeze `author-*.ts`. Rejected: the required surface is not
"more ops" but the whole `clusterRows` shape engine re-expressed as CLI
payloads — a second authoring language beside the manifest (ADR-0025), with a
worse type-safety story than the TS declarations it would replace, and still
unable to express the computed-expression drivers (G-3).

### Alternative C (pure): Demote the CLI to queries and inspection

Expose the composition layer as the library entry and strip the CLI's mutation
surface entirely. Rejected in favor of the bounded variant (D-2): the flat-row
patch ops are the cheapest valid path for the most common single-row intents
(#1361: capability grants appear in 49/53 drivers) and share the library's
typed round-trip — removing them would push agents back to scripts for
one-line edits.

## References

- [#1360](https://github.com/b4arena/spellkave/issues/1360) — the decision
  issue; evidence inventory recorded there (2026-07-02).
- [#1361](https://github.com/b4arena/spellkave/issues/1361) / PR #1405 —
  `add-capability-grant`, the model mechanical op.
- [ADR-0025](https://github.com/b4mad-technologies/sk-server/blob/main/adr/0025-manifest-as-authoring-surface.md) — manifest as the only
  admission contract; this ADR allocates tooling ownership above it.
- [ADR-0047](0047-authoring-corpus-single-source-and-drift-guards.md) — packaged authoring
  corpus/docs single-sourcing, the pattern D-1's documented entry follows.
- `docs/modding/authoring-process.md` — the shared agent contract.
- `.claude/agents/spellkave-author.md` — the author-lens red flag ("55
  near-duplicate author scripts, one shared helper, an undiscoverable
  palette") that seeded #1360.


## Postscript 2026-07-24 — ADR-0087 relocates the engine's implementation

ADR-0087 (`r7-rust-owned-manifest-ops`) moves the composition engine's
IMPLEMENTATION into a Rust crate behind wasm; `@spellkave/world-manifest`
remains the single authoring engine surface this ADR's D-1 names — a thin
wrapper over the crate, not a second engine. D-1 and D-2 ("no second compose
language") stand exactly as written.
