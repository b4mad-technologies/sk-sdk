---
title: "ADR: sk command structure — one CLI with a Kubernetes-shaped mental model and TypeScript plugins"
summary: "Define one registry-driven CLI with TypeScript plugins and a consistent command structure."
kind: decision
audience: [developer]
quality: unverified
tags: [architecture]
---

# ADR: `sk` command structure — one CLI with a Kubernetes-shaped mental model and TypeScript plugins

**Status:** Active
**Date:** 2026-09-27
**Author:** author-ux session (Claude), for Marcel Hild
**Tracking:** decision bead `sk-jay0.7.174`; related epics `sk-jay0.7.137` (typed Node CLIs instead of shell), `sk-jay0.7.79` (hosted/local save states), `sk-jay0.7.171` (live patch loop back to the generator)
**Moved from:** sk-server ADR-0144 on 2026-11-29

> **Live architecture:** see [`openspec/specs/world-authoring-cli/spec.md`](https://github.com/b4arena/spellkave/blob/caabec3c9a6160c10a7f394be9159638fe951144/openspec/specs/world-authoring-cli/spec.md) and [`openspec/specs/spellkave-cli/spec.md`](https://github.com/b4arena/spellkave/blob/caabec3c9a6160c10a7f394be9159638fe951144/openspec/specs/spellkave-cli/spec.md).
> This file records *why* the choice was made; what the CLI *is* today lives in those specs.

> **D-5 and the last sentence of D-9 superseded by [ADR-0145](https://github.com/b4mad-technologies/sk-server/blob/main/adr/0145-sk-applyset-memory.md)**
> (applyset memory): the diff base is the server's applyset memory, `--prune`
> retracts only what the applyset applied, seeding is the first apply, and
> generated bundles are apply targets. The decision text below is otherwise
> unchanged.

> **G-3 follow-on:** see the [2026-10-20 postscript](#postscript--2026-10-20--hosted-fetch-retirement)
> for the owner-accepted retirement of hosted fetching (sk-jay0.7.79).

---

## Context

The goal behind this decision is authoring an adventure in chat: a human
describes a scene the way a DM would, and an agent reads and changes the
world through `sk`, token-efficiently, against a development server it can
play on. Before any authoring story can be measured, the development loop
itself needs one coherent command surface.

The developer surface today is split across five hand-rolled Node CLIs
(`sk`, `skop`, `sknpc`, `skgate`, `skgen`), each with its own bash wrapper in
`bin/`, its own connection resolution, output format and exit-code ladder,
and around 760 lines of `just` recipes (`just/local-node.just`,
`just/playtest.just`) plus the shell scripts they call
(`scripts/dev/play-save.sh`, `node-env.sh`, `world-fetch.sh`,
`play-export.sh`, …). About 630 Markdown files cite
`just spacetime-start|seed|wipe|publish|play-*`.

Spellkave already has the concepts Kubernetes users know:

| Kubernetes | Spellkave |
|---|---|
| cluster | a world (node + database) |
| kubeconfig context | a persona profile (`profiles/<name>.toml`: connection + identity) |
| resource type | a manifest row kind (`entities`, `affordance_templates`, …) |
| kustomization | a bundle manifest with `depends_on` and `[[include]]` (e.g. `packages/spellkave-adventure-elven-mini/fixtures/adventure.manifest.toml`) |
| spec | authored rows |
| status | runtime state (HP, positions, containment changes from play) |
| server-side apply | `r_apply_manifest_delta`: upsert by natural key, deletion only through explicit `[[retractions]]`, byte-identical re-apply refused as `MF-APPLY-012` |

The live patch loop (`sandbox/live-patch-loop/README.md`, runs 1–9) showed
what is missing in practice: applied deltas land in `.local/live-deltas/`
and never in the adventure files; `--target` (files) and `--live` (server)
are mutually exclusive; there is no diff between files and a world; and
bringing a node to a playable, authorable state takes four separate recipes.

Adventures ship as one OCI artifact per adventure, loaded into a hosted
world by `POST /v1/worlds/<slug>/load` (ADR-0128). Hosted worlds are never
edited in place.

## Decision

### D-1: One entry point, a Kubernetes *feel*, not a kubectl clone

`sk` is the single developer and author entry point. Its verbs and nouns
follow the mental model in the Context table, so a user who knows
`kubectl` can guess the right command. Fidelity to kubectl is not a goal:
where kubectl behaviour would cost maintainability, `sk` does the simpler
thing. Explicit non-goals: kustomize strategic-merge or JSON patches,
PATH-discovered executables, non-TypeScript plugins, `kubectl edit`.

### D-2: The command tree

```text
sk
|-- config                      contexts                               [phase 2]
|     get-contexts | use-context <name> | current-context | view
|
|-- dev                         local development server (plugin)      [phase 1]
|     start | stop | status | logs | publish | wipe | seed <manifest>
|     up [--seed <manifest>]        start + publish (+ seed)
|     save <name> | restore <name> | saves | drop <name>
|
|-- export                      world -> files (manifest_export)       [phase 3]
|-- diff  -k <dir>              files vs world, authored rows only     [phase 3]
|-- apply -k <dir> [--dry-run] [--prune]                               [phase 3]
|
|-- get | describe | explain | docs | validate | lint | build          read / check
|
|-- plugin list                                                        [phase 1]
|-- op | npc | gate | gen       existing CLIs as plugins               [later]
|
`-- tool <registry-name>        raw registry tool (escape hatch)
```

The phases fix the build order: local server management first, then
contexts for local and remote servers, then export / diff / apply.
Imperative content verbs (`create`, `set`, `delete`), packaging
(`package build|push`) and moving the PLAYER verbs under a namespace
(`sk as <actor> …`) are deliberately out of this decision.

### D-3: Plugins are TypeScript workspace packages loaded in-process

A plugin is a workspace package that exports a typed plugin object (name,
verbs). `@spellkave/cli` loads a static list declared in its own
`package.json` (`"sk": { "plugins": [...] }`). There is no PATH scan and no
subprocess per plugin.

Every plugin receives one shared context from the core:

- connection resolution (the active context, D-4),
- the output sink (canonical JSONL, `--format human`, bounded lists with a
  machine-readable continuation),
- the exit-code ladder (`0` ok, `1` usage/infrastructure, `2` in-world
  rejection, `3` advisory findings),
- an injected host seam for filesystem, processes and clock.

The shape generalises the `@spellkave/ops` precedent (sk-jay0.7.102): a
verb table, verbs that return an exit code instead of calling
`process.exit`, and one injected `OperationHost` interface so every verb is
testable without a process, a network or a clock.

### D-4: A context is a persona profile

`sk config` contexts are the existing persona profiles
(`profiles/<name>.toml`, `spellkave-cli` spec); no second configuration
unit is introduced. Once contexts land (phase 2), `sk dev up` writes or
refreshes the profile for the local node it starts; phase 1 does not. A remote development server is a profile with a
different connection. Hosted catalog worlds refuse `apply` and `diff`
writes; they change only through an adventure artifact and a load
(ADR-0128).

### D-5: Files are the truth; `apply` sends only the difference

`sk apply -k <dir>` builds the bundle (includes and dependencies
resolved), compares its authored rows with the world's authored rows
(`export_manifest`, ADR-0086 D-4 fences out runtime state), and sends one
delta: new or changed rows as upserts, unchanged rows not at all, and —
only with `--prune` — rows present on the world but absent from the files
as `[[retractions]]`. A byte-identical re-apply is treated as "unchanged",
not as an error. `sk diff` is the same computation without the write.

The row comparison lives in the Rust manifest core and reaches the CLI
through wasm, because TypeScript may not reimplement upsert-by-natural-key
semantics (`world-manifest-authoring` spec). Diff and server therefore
agree by construction on what "the same row" means.

### D-6: Leaving `just` gradually, measured by a reference count

`sk dev` becomes the implementation of local server management. Each
covered `just` recipe shrinks to a one-line forward to its `sk dev` verb,
docs and skills migrate at their own pace, and a recipe is deleted when a
grep for its name across Markdown, skills and scripts returns zero. The
count is the progress gate. Phase 1 covers node lifecycle (`start`, `stop`,
`status`, `logs`, `publish`, `wipe`, `seed`, `up`) and save states (`save`,
`restore`, `saves`, `drop`); self-play, machine users and simulation scripts stay out.

### D-7: Existing names keep working until nothing references them

Every registry tool stays reachable as `sk tool <name>`, and today's
top-level names (`sk query`, `sk spawn`, `sk scene`, …) remain aliases.
`bin/skop`, `bin/sknpc`, `bin/skgate` and `bin/skgen` remain as aliases for
`sk op|npc|gate|gen` once those plugins exist. An alias is retired by the
same zero-reference rule as D-6.

### D-8: No command framework; one schema-derived verb shape for registry tools and plugin verbs

`@spellkave/cli` keeps its hand-rolled dispatch and extends it to a nested
command tree in which a group is a record of nodes and a leaf is a verb.
Every verb, registry-derived or plugin-authored, is a `(parameters, run)`
pair in the shape `authorFacingToolDefinitions` already has, so flags,
validation and help for plugin verbs derive from the same
`deriveFlags`/`parseToolArgs` path (`packages/spellkave-cli/src/args.ts`)
that registry tools use, and `Static<typeof parameters>` types the verb
body. No framework object is part of the plugin contract; a plugin exports
data and functions. This keeps a verb's CLI schema identical to its library
function's schema, which is what lets a generator emit `sk` calls or call
the function directly (D-9).

### D-9: `sk` verbs are thin over the same author methods generators call

Every authoring verb `sk` exposes is a projection of one author-facing tool
from `@spellkave/author-tools` (`authorFacingToolDefinitions`). The CLI
adds parsing, connection and output, never manifest semantics. A generator
therefore has two equivalent forms: a list of `sk` calls, or the same calls
made in-process through the library (the shape `driveManifestScene(calls:
VerbCall[])` already has). Generated bundles (srd-cc chapters, elven-mini
`author/`) are not a target of `sk diff|apply` for their files; they stay
generator-owned, and new generators may be written as verb-call lists.

## Rationale

- **One mental model beats five CLIs.** A contributor or an agent learns
  `get / describe / diff / apply` once. The five-CLI split exists for
  historical reasons, not because the domains differ in kind.
- **The server already speaks apply.** Upsert by natural key plus explicit
  retraction is the semantics of `kubectl apply` with `--prune` opt-in.
  Only the diff computation is missing; the rest is CLI shape.
- **Files as truth closes the live-loop gap.** An author edits files and
  applies them, instead of accumulating deltas that no file knows about.
- **In-process TypeScript plugins are the maintainable form of plugins.**
  They share one connection resolver, one output contract and one exit
  ladder, and `tsc` checks the plugin interface. PATH-discovered
  executables in any language buy an ecosystem we do not need.
- **A reference count makes a migration safe to stop at any point.** Each
  step is small and independently green, and the count shows the remaining
  work without anyone keeping a list.

## Consequences

### Positive

- `sk dev up` gives one command from nothing to a playable, authorable
  node. Later, the operator-grant trap after `play-stage` (live patch loop
  finding 1) can become the plugin's job, not the author's; phase 1
  leaves `play-stage` out.
- `skop`, `sknpc`, `skgate` and `skgen` can share connection, output and
  exit-code code instead of carrying copies.
- Authoring stories can be measured against a stable surface (calls,
  bytes, success without reading kernel source).

### Negative

- Two names for the same command during the migration (alias and new
  verb), for as long as references remain.
- Porting local server management out of `just` and shell is real work;
  `scripts/dev/play-save.sh` alone is 535 lines.
- Nested groups and help rendering (roughly 150 lines) are maintained in
  the repository instead of coming from a framework.

### Known Gaps

- **G-1: Two copies of the scene driver.** `driveManifestScene` exists in
  both `packages/spellkave-srd-cc/src/chapters/verb-runner.ts` and
  `packages/spellkave-adventure-runtime/src/dm/lib/scene-driver.ts`. The
  single copy moves to `@spellkave/author-tools`, next to
  `createAuthorFacingBoundTools`, which srd-cc, adventure-runtime and `sk`
  already depend on. srd-cc keeps `overlayGeneratedToml` as its own step
  after the call. Tracked as `sk-jay0.7.174.1`.
- **G-2: Export granularity.** `export_manifest` returns one manifest per
  bundle, not the file layout. Enough for `diff`; `export` into an existing
  multi-file layout is undecided.
- **G-3: Save-state format.** `sk dev save|restore` must converge with the
  hosted world-fetch work (`sk-jay0.7.79`) rather than define a third
  format.
- **G-4: PLAYER namespace.** Whether PLAYER verbs move
  under `sk as <actor>` is open.

## Alternatives Considered

### Alternative A: Replicate kubectl closely, including PATH plugins

`sk-<name>` executables on `PATH` in any language, kustomize overlays and
patches. Pros: familiar extension story; bash plugins would wrap `just`
recipes at zero cost. Rejected: plugins in several languages cannot share
the connection and output contracts, and the bash wrappers would entrench
the recipes this decision removes.

### Alternative B: oclif

A full CLI framework with a built-in plugin system. Pros: plugins,
generated help, hooks out of the box. Rejected: commands are declared
statically through a manifest; runtime-created commands need its
`explicit` discovery strategy, which the oclif docs note may impact
production performance and cannot be combined with a manifest. `sk`'s
commands are registry-derived at runtime.

### Alternative C: Commander.js

An earlier draft of D-8. Pros: zero dependencies, runtime
`program.command()`, `exitOverride`/`configureOutput` make it drivable in
tests. Rejected: it parses only options declared through its own `Option`
objects, so registry flags would either be re-declared per kind with custom
parsers or keep using `args.ts` — two flag systems, two help renderers, two
error styles. Option values are untyped, and its default of accepting
program options after the subcommand (opt-out via
`enablePositionalOptions()`) contradicts the globals-before-tool rule that
protects schema parameter names such as `bundle`.

### Alternative D: Hard cut away from `just`

Port every recipe and rewrite every reference in one change. Rejected: one
very large change conflicts with every active lane and breaks skills, CI
and rigs at once.

### Alternative E: Stricli

Pros: zero dependencies, stable 1.x, the strongest testing story of the
candidates (injected context), typed flags, route maps built at runtime as
plain values. Rejected: a second flag and help system beside the
schema-derived one, no typebox input, and help written to stdout where `sk`
promises JSONL only. Preferred fallback should the hand-rolled tree outgrow
itself.

### Alternative F: citty, cmd-ts, clipanion, yargs

citty: 0.x API. cmd-ts: four runtime dependencies, 0.x. clipanion: latest
release is `4.0.0-rc.4` (2024-09), and class-per-command makes generated
commands awkward. yargs: six dependencies and implicit coercions
(camel-case, dot-nesting, numeric) that are hazards under schema-derived
flags.

## References

- ADR-0086 — manifest snapshot export (the authored-rows fence)
- ADR-0115 — adventure package cut (`packages/spellkave-adventure-<slug>/`)
- ADR-0128 — adventure artifact and load; hosted worlds change only by load
- [`openspec/specs/world-authoring-cli/spec.md`](https://github.com/b4arena/spellkave/blob/caabec3c9a6160c10a7f394be9159638fe951144/openspec/specs/world-authoring-cli/spec.md) — `sk` stays a separate binary from `spellkave`
- [`openspec/specs/spellkave-cli/spec.md`](https://github.com/b4arena/spellkave/blob/caabec3c9a6160c10a7f394be9159638fe951144/openspec/specs/spellkave-cli/spec.md) — persona profiles
- [`openspec/specs/world-manifest-authoring/spec.md`](https://github.com/b4arena/spellkave/blob/caabec3c9a6160c10a7f394be9159638fe951144/openspec/specs/world-manifest-authoring/spec.md) — upsert-in-place and retractions; no TypeScript reimplementation of upsert semantics
- [`sandbox/live-patch-loop/README.md`](https://github.com/b4arena/spellkave/blob/caabec3c9a6160c10a7f394be9159638fe951144/sandbox/live-patch-loop/README.md) — findings from runs 1–9
- `packages/spellkave-ops/src/cli.ts`, `host.ts` — the verb table and host seam precedent
- oclif command discovery strategies: https://oclif.io/docs/command_discovery_strategies
- Commander.js: https://github.com/tj/commander.js
- Stricli: https://github.com/bloomberg/stricli

## Postscript — 2026-09-28 — D-5 and D-9 partly superseded (ADR-0145)

Building phase 3 showed that the export cannot serve as the diff base
(coverage gap, `core` and size refusals, play-time state reported as
authored values) and that `bundle_id` is not the unit an author applies.
ADR-0145 replaces these sentences:

- D-5: "compares its authored rows with the world's authored rows
  (`export_manifest`, ADR-0086 D-4 fences out runtime state)" and "only with
  `--prune` — rows present on the world but absent from the files as
  `[[retractions]]`". The diff base becomes the applyset memory, and
  `--prune` retracts only rows that applyset applied. "A byte-identical
  re-apply is treated as 'unchanged', not as an error" still holds.
- D-9: "Generated bundles (srd-cc chapters, elven-mini `author/`) are not a
  target of `sk diff|apply` for their files; they stay generator-owned".
  Generated bundles are apply targets; the generator owns the files, `apply`
  owns the delta.

The rest of D-5 (files are the truth, only the difference is sent, row
comparison in the Rust core over wasm) and of D-9 stands.

## Postscript — 2026-09-29 — G-1 resolved in `@spellkave/tool-node`

G-1 is closed (`sk-jay0.7.174.1`). The single `driveManifestScene` lives in
`packages/spellkave-tool-node/src/authoring/scene-driver.ts`, not in
`@spellkave/author-tools` as G-1 planned: the driver binds the Node
capability (`nodeToolCapability`), and `tool-node` already depends on
`tool-authoring`, so the planned home would have created a package cycle.
srd-cc and adventure-runtime already depend on `tool-node`, so no new
dependency was added, and npc-host still does not load srd-cc. The
runtime's `dm/lib/scene-driver.ts` re-exports the driver; srd-cc's
`driveSrdScene` calls it and applies `overlayGeneratedToml`. The regenerated
fixtures are byte-identical. This postscript does not change D-1 through
D-9.

## Postscript — 2026-09-30 — `get` and `describe` specified

`get` and `describe` are specified in the capability spec
`world-authoring-cli` (change `author-get-describe`). `explain` stays
reserved. This postscript states no behaviour of the verbs. D-2, D-3 and
D-9 stand. ADR-0150 stays Proposed and is not flipped here.

## Postscript — 2026-10-01 — Connection-targeted authority tools

ADR-0151 proposes an amendment to D-4: authorized payload apply uses the
selected connection identically for local and hosted worlds. MCP accepts
in-memory payloads, never a gateway filesystem path or publisher fallback.
Files remain the authoring truth under D-5; world edits require an explicit
export step to become files. The original decision text remains intact.

## Postscript — 2026-10-02 — Explain vocabulary

`explain` is specified in world-authoring-cli (change roles-as-content).
It projects authored role composition, capability requirements and extent-kind
rows through the same AUTHOR tool and CLI resolver; future verb authority
explanation remains reserved for the binding slice. The original decisions
above are unchanged.


## Postscript — 2026-10-06 — Portable caller-authorized tool transport

Change `authority-tools-over-mcp` implements the connection-targeted amendment
to D-4. Applyset diff/apply accepts a bounded logical root and supplied fragments
through the existing parser/core. Hosted composition has no filesystem, node
lifecycle or whole-world publisher export port; inline delta and payload apply
share scoped prospective-write preflight. The caller's authenticated connection
enqueues accepted writes and the server retains final admission. Local path
inputs remain available in the local host.

`explain verb` projects registry admission and ports with `server_decides=true`;
`explain persona` projects versioned PRD documentation and grants no authority.
The canonical matrix lives beside tool-authoring documentation. The reserved
verb slot in the 2026-10-02 postscript is now implemented. Original decision
text remains intact; publication and persistent world activation are
separate operator actions. Acceptance evidence is recorded in
[sandbox/authority-tools-over-mcp](https://github.com/b4arena/spellkave/blob/caabec3c9a6160c10a7f394be9159638fe951144/sandbox/authority-tools-over-mcp/README.md).

## Postscript — 2026-10-07 — `explore` group added to the command tree

D-2 gains one top-level core group, `explore` (`search`, `detail`, `neighbors`,
`references`, `field`), beside `get`, `describe` and `explain`; it is not a plugin
because the live source needs the publisher session. Its verbs are `(parameters, run)`
pairs under D-8 and thin over the existing `spellkave_query` explore request under
D-9. Per D-7, `sk query --json '{"explore":...}'` stays as the form for scripts and
MCP, with no deprecation now; the zero-reference rule of D-6 would govern any later
retirement. This postscript states no behaviour of the verbs: it lives in the
capability spec `world-exploration` (change `persona-world-exploration`). `explore` is
also the first command with a preferred output format (`toon`, applied only while
`--format` is `auto`; an explicit `--format` wins, see the change's design "TOON output and
short transcripts — 2026-10-07"). D-1 through D-9 stand; this postscript does not
supersede the ADR.

## Postscript — 2026-10-20 — Hosted fetch retirement

The owner chose retirement of the Phobos debug-fetch script rather than a
Callisto port on 2026-10-17 (`sk-jay0.7.79`). G-3's anticipated hosted-fetch
convergence is therefore retired: no replacement producer is required by this
follow-on decision. Existing hosted-origin saves retain their format and local
loader compatibility; this retirement changes neither. Copying hosted data
to a laptop is an accepted capability loss. Backup, disaster recovery and
retention remain separate deferred work (`sk-jay0.6.15.47`, ADR-0128).
This postscript does not supersede the ADR; its command-structure decisions
stand intact.

## Postscript — 2026-12-01 — SDK package layout

The Node adapters referred to as `@spellkave/tool-node` above are now
exported by `@spellkave/author-tools/node` and
`@spellkave/author-tools/node/authoring`. See [ADR-0125](0125-tool-package-graph-migration-contract.md#decision).

## Amendment — 2026-12-09 — One operation contract

Following decision M13 (sk-meta), this amendment reverses the exit-code half of
D-3 and refines D-8. The reusable function is an operation: name, description,
TypeBox parameters and asynchronous `run(params, ctx)` returning a typed outcome.
It prints nothing and returns no exit code. CLI, agent tools and direct imports
adapt this function. Roster tools add canonical roster metadata; management
operations never join the roster.

The roster-free `@spellkave/tool-contracts/operation` subpath owns the base
contract, importing only TypeBox. An operation declares a rejections tuple as
runtime data, from which its closed rejection-code type is inferred. Omission
defaults to never. A returned code outside the declared list throws TypeError
as a programmer error. Success returns `kind: "ok"` with a value and optional
advisory findings. Rejection returns `kind: "rejected"` with the declared code
and a message. The roster adapter alone owns HostCode, rejected/unobserved and
optional server failure_kind/refusal_code. Its runtime list is derived from the
existing HOST_CODES value set plus rejected/unobserved, retaining membership
validation without copying the vocabulary. Management operations can declare
their own codes without borrowing player vocabulary.

Usage and infrastructure failures are thrown typed errors. Existing argument
and capability errors retain their identity and public runtime exports.
operationVerb preserves the CLI exit ladder: every thrown typed error is 1;
only a returned rejection is 2. Success is 0, including findings by default;
failOnFindings explicitly opts into 3. Error records retain kind/scope/command/
message, argument issues and infrastructure reason; scope is usage or infra.
Default result records use kind operation_result, the operation name and outcome.
All rendering goes through OutputSink.

Context provides cancellation, effective configuration, filesystem/environment/
clock seams and asynchronous process execution. A separate progress event reports
transient updates; findings are advisory diagnostics carried by the returned
success. Progress may be ignored and never replaces the result. Captured
OperationHost.run is asynchronous and requires an AbortSignal. Plugins may declare named,
described TypeBox configuration keys; the generic CLI owns no plugin-specific keys.

Operations declare exactly one world need: none (files/processes), per-call
(a host-owned connection for this call), or session (a held seat and its
subscriptions). The host supplies the matching typed world grant and owns
opening/closing it; an operation never connects itself. Grant metadata includes
only url, db and profile; credentials remain with the host. A none context has
no world port, and defineOperation checks that connected grants match the
requested lifetime. The public Operation has no requiredCapabilities field:
operationFromTool internally lowers the world declaration into bindTool's existing
requiredCapabilities gate, retaining other roster capability checks. PLAYER tools
require session; AUTHOR tools select none locally and per-call for live targets.
Daemon and in-process hosts can implement the same injected client interface.

This additive step wraps unchanged tool bodies with operationFromTool, requiring
an explicit result projector and retaining metadata and result coordination.
operationVerb only accepts world none operations; connected CLI adaptation must
wait for host lifecycle support. createNodeOperationHost is exported for direct
callers. No production caller is switched. The new cli-plugin → tool-contracts
edge uses the operation subpath.

Step d will wrap the existing tool bodies, migrate core and plugin verbs, remove
SkVerb's exit-code return, supply connected contexts with host-owned open/close
lifecycles, validate plugin configuration and wire process cancellation to the
operation signal. Step a initially supplied a signal without Ctrl-C; the invocation
helper now requests cancellation on the first interrupt and forces exit 130 on
the second, warning that cleanup may be incomplete.
SkGroup, SkPlugin, positionals and default-child selection stay CLI metadata.
New functionality belongs in plugins; the generic command program stays stable.

Long-running services use start/status/stop operations: start returns once the
service is up and it then lives outside the call. Follow/watch work uses progress
and ends on AbortSignal. There is no second operation kind. Supervised and
self-restarting services remain an open gap. See
[Writing operations and plugins](../packages/spellkave-cli-plugin/docs/operations.md).

## Amendment — 2026-12-09 — Management operation host ports

Following decision M13 (sk-meta), OperationHost adds detached process launch,
single-pid signal/existence checks, cancellable sleep, bounded HTTP probes,
atomic rename, single-file removal and recursive directory creation. Captured
run accepts a replacement environment; writeFile supports creation mode and
exclusive creation with fsync. Detached launches append logs, own a process
group and outlive the operation; cleanup belongs to the operation. HTTP redirects
are returned without following them. Operation bodies import no `node:` modules
or `child_process`: all side effects use the injected OperationHost, including
SkContext.host. The portable operation/testing subpath supplies
an in-memory files/clock fake with explicitly injected process and HTTP handlers.

### Step d: lossless roster outcomes and shared classification

RosterOperationOutcome<V> now requires `result: V` on its rejected arm; the ok
arm retains `value: V`. This is a public API break in @spellkave/tool-contracts/runtime:
RosterOperation.run and operationFromTool's outcome projector must return the
lossless rejected arm. The base OperationOutcome contract is unchanged.

projectRosterResult and projectRosterResponse share classification for direct
roster invocation and daemon consumers. A rejected or unobserved action receipt
maps to CLI exit 2 even when the tool's outer ok is true. An accepted action with
a failed roll remains a successful value (exit 0). Explicit local HostCode and
server refusal provenance remain separate; no refusal is inferred from prose.
The complete classification and migration table is in the
[operation guide](../packages/spellkave-cli-plugin/docs/operations.md#lossless-roster-result-projection).

### Step d: native AUTHOR descriptors

createAuthorFacingOperations in @spellkave/author-tools derives all 53 AUTHOR
operations from authorFacingToolDefinitions. Hosts explicitly choose local none
or connected per-call, supply AuthorToolContext/capability/call-ID ports, and pass
OperationContext host/config/signal and any world grant at run. Operation bodies
and public tool delivery signatures stay unchanged; no implicit host is created.
Existing bound-tool delivery moves onto operations when its hosts migrate
(host cutover slice). One canonical definition list and metadata/order/schema parity
tests keep both paths aligned until then.

### Step d: held PLAYER/DM and authority-selected descriptors

The 23 PLAYER and 17 DM native operations run around the existing prepared act,
world-delta, scene-suppression and session-termination pipeline. One explicitly
shared PlayerToolState belongs to a held SpellkaveToolContext; operation invocations
reuse it and require that context as their session world client. DM encounter
lifecycle tools still need a held world subscription. Native schema errors remain
usage errors; agent delivery translates them into malformed_args receipts.

Pacing and acting-context selection remain authority-selected operations outside
static role menus, with current grants rechecked at execution. The static union
remains 93 and the full contract set 95. Existing delivery signatures stay usable;
hosts migrate delivery once they supply native ports (host cutover slice), without invented hosts.

### Step e: AUTHOR CLI dispatch

The CLI supplies a real native operation host and invokes AUTHOR descriptors with
none or per-call world access. Its lifetime adapter passes cancellation to the
connector, awaits cleanup, and forwards progress to stderr. Argument parsing stays
before connection; result rendering, publisher provenance and delta journals stay
in the CLI adapter. Final stdout is rendered after cleanup. The delivery factory
remains on bindTool until its hosts migrate (host cutover slice).

AUTHOR get/describe now share roster refusal classification: explicit ok false
exits 2, except usage exits 1. Unknown refusal codes previously fell through to 0.
The alias's absent-reader message now comes from the canonical operation body.
Structured baseline_unavailable failures become rejections without interpreting
message prefixes. Prefix-only exceptions remain infrastructure errors.

### Step f: explicit native caller-session binding

The host/session migration is split from the CLI/MCP consumer migration to keep
review size bounded. createCallerSessionOperationTools takes explicit native
OperationContextBase ports and reuses the caller's held session, authority and
acting selector. The daemon adopts it. The unused createCallerSessionTools path
has since been removed; host PLAYER/DM bound factories migrate separately.

The one Node OperationHost implementation moves to the separate
@spellkave/tool-contracts/operation/node subpath. cli-plugin keeps its existing
public re-export. The portable operation entry and browser closure stay Node-free.
The native implementation no longer depends on the legacy synchronous HostDeps.

One PLAYER/DM state belongs to the held context; call IDs and cancellation belong
to individual invocations. Agent delivery retains original tool-result envelopes,
including classified-act malformed_args receipts. The daemon continues to validate
frames, render protocol errors, observe causal calls and drain pushes as before;
wire payload schemas and PROTOCOL_VERSION do not change. CLI/MCP mapping follows
in the separate consumer change.

The native AUTHOR factory also returns structured baseline_unavailable as a
refusal value. The daemon therefore returns ok:true with details.ok:false instead
of a tool_error frame. During this host-first interval MCP leaves isError unset
(effectively false); the next CLI/MCP consumer change must set it true for this
refusal. This explicitly accepted interval changes classification, not the wire
schema or framing.

### Step g: shared PLAYER CLI and MCP outcome mapping

PLAYER CLI response handling now delegates exit selection to projectOperationCli;
projectRosterResponse remains the shared daemon/native classifier. MCP uses that
same roster result projection to set isError:true for rejected/unobserved receipts,
typed host refusals, explicit ok:false results (including baseline_unavailable)
and native usage failures. Accepted failed rolls, travelling/quiet receipts and
failure prose alone remain values. Agent malformed_args self-correction receipts
retain their content and details.

MCP no longer interprets an error-frame message as a legacy world-refusal result;
protocol frames remain errors. Complete text/image results, consequences, pushes
and leading notices survive value failures; malformed-envelope errors retain their
pushes/notices. Map links appear only on successful results. PLAYER CLI also emits
leading notice records and retains consequences on typed usage failure. The
host-first baseline interval above is closed: MCP now sets isError:true for it.
Protocol schemas, version, host dispatch, telemetry and gateway-only routing stay
unchanged.

### Step h: plugin configuration ownership and load phases

SkPlugin.configKeys declarations now govern persistent configuration. The CLI
imports and validates all configured modules before loading their declared values,
checks ownership against core keys and dependency namespaces, then resolves config
and dispatches with cached imports. Modules load at most once per invocation;
missing modules and invalid declarations/values fail before command side effects.
Root collisions still fail before module loading.

OperationConfigValue remains string-valued. String, Integer, Number, Boolean and
string-literal union schemas are supported; numeric/boolean strings are parsed
only for schema validation, and their original strings and provenance reach
operations. Unsupported schema kinds fail at plugin load. This preserves plugins
that declare numeric or enum-like keys and parse string values themselves.

Declared keys participate in config help/show/set/unset with project-over-global
precedence. Tracked defaults remain dependency-only; undeclared or unloaded TOML
is preserved but not exposed as configuration. Core and scalar/table-prefix
collisions name both owners. There are no implicit plugin defaults, environment
bindings or path semantics. Previously ignored declarations are now enforced;
existing core development keys remain built-ins until their separate migration.

### Step j: one injected asynchronous host

OperationHost is the only file/process/clock port supplied to plugin verbs and
profile operations. SkContext.host and CliExtras.host now use that contract.
operationVerb and both profile runners retain the caller's host object, including
its fake effects, rather than constructing another Node host from its env/cwd.
The shared Node implementation already owns filesystem and clock methods directly.

This removes the cli-plugin exports HostDeps, RunResult and createNodeHost and
its node-host source module. Consumers use createNodeOperationHost(env, cwd) or
supply an OperationHost. Captured runs require options.signal and return
Promise<OperationProcessResult> from tool-contracts/operation; callers await them.
No alias, legacy host branch or synchronous process bridge remains. Bound-tool
factory migration is a separate follow-up; this change does not alter their APIs.

### Step k: native AUTHOR bound delivery

createAuthorFacingBoundTools requires explicit invocation ports as its second
argument; optional capabilities move to the third. The browser factory also
requires invocation ports, and driveManifestScene takes them before its optional
target. Local delivery uses a none context; live delivery supplies a per-call
world grant. The caller owns its host, config, signal and connection lifetime.
Every execute call derives a distinct signal and call ID; no default host or
mutable shared call ID is introduced.

Bound delivery unwraps the complete native result, including rejected and usage
envelopes, text/images, details, added tool names and termination flags. Metadata
comes from the execution definitions so their AUTHOR connection guidance remains
intact. Structured thrown baseline_unavailable now returns the existing native
refusal envelope to standalone consumers as it already does in daemon/CLI
execution; other infrastructure errors remain thrown. This is an observable
pre-result refusal change. Returned results and malformed_args receipts stay intact.

The unused createCallerSessionTools factory and export are deleted. Consumers
use createCallerSessionOperationTools with explicit OperationContextBase ports;
its name and signature stay unchanged. PLAYER/DM bound factories and Node
adapters migrate in a separate follow-up. The operations guide lists old-to-new
calls for later consumer migration.

### Step l: native PLAYER/DM bound session delivery

Portable role/map factories and their Node adapters now require explicit session
OperationContext ports. The client is the held SpellkaveToolContext; host, config,
signal and connection grant are supplied by the caller. Brain seats and public
orientation take the same invocation instead of a bare context. Pacing and acting
bindings likewise take native session grants, with their existing authority ports.
No host, connection or subscription is created by a bound factory.

Native descriptors share private preparation rather than calling public bound
factories recursively. One PlayerToolState belongs to the held context and can be
shared by PLAYER/DM rosters, maps and refreshes. Results are unwrapped losslessly;
invalid classified-act receipts receive their observation decorations once too.
A fresh per-call signal carries an independent ID, never a shared mutable current ID.

The validation bypass is removed, including from Node adapters. Undeclared trace
listing fields and non-string session IDs are now refused at the canonical schema
boundary. Agent protocol errors retain the bad_request envelope with the bad field;
classified acts retain malformed_args self-correction receipts. This invalid-input
tightening is an observable break; valid results and underlying bodies are unchanged.
The operations guide lists all changed calls. Standalone bindPlayerTool conversion
follows separately, keeping that low-level API unchanged in this slice.

### Step m: standalone native binding and shared roster delivery

bindPlayerTool now takes a session OperationContext instead of a bare context;
its validateArguments bypass is removed. It uses the same native prepared-operation
constructor as role factories, with a bare prepared tool rather than the role result
decorators. The standalone contract therefore adds no world-delta, scene-suppression
or session-termination decorations. Native validation and cancellation apply, while
classified malformed_args receipts and original result envelopes remain intact.

AUTHOR and PLAYER/DM delivery now share bindRosterOperations in tool-contracts/runtime.
It accepts none/per-call/session invocation grants, assigns distinct call IDs/signals,
returns original ok/rejected/usage envelopes and never owns the borrowed world client.
The play-tools bindSessionOperations export and source module are removed without an
alias. AUTHOR and role factory signatures are otherwise unchanged; the migration
table names the standalone signature break and shared-helper replacement.


### Step n: operation-backed plugin dispatch

SkVerb is now an operation descriptor with CLI metadata and no status-returning
run method. defineVerb takes an operation; operationVerb is its pure convenience
constructor. runPluginVerb parses/validates arguments and delegates invocation to
runOperationCli(operation, params, SkContext, options), never node.run. The runner
owns none/per-call/session acquisition, cancellation, progress and awaited cleanup;
connected options return a matching world grant and close function. Session cleanup
releases the acquired lease. Operations do not acquire connections themselves.

projectOperationCli is the single outcome/error-to-exit mapper. It accepts a
promise, not an execution callback; core AUTHOR/PLAYER owners project their owned
outcomes without creating a second lifecycle. The profile connected runner uses
the same native invocation path as plugins. Output and exit semantics are retained.
First interrupt cancels and awaits cleanup, returning 1; second interrupt warns
and forces 130. Progress goes to stderr in every format before final stdout.

This breaks SkVerb's generic shape and run method, defineVerb's callback input,
operationVerb's context option and executable return, and runOperationCli's old
name/context/callback signature. There is no legacy overload. Old-shape plugins
receive package-specific migration errors. Plugins already using definePlugin,
defineGroup and operationVerb(defineOperation(...), { positionals }) with configKeys
remain source-compatible. The operations guide names each replacement.

### Step o: native validation file commands

Validate, lint, patch and delta inspect now prepare native none operations instead
of returning statuses from FileCommand.run. The CLI retains argument parsing and
record/hint rendering; the shared runner owns invocation, progress and exits.
FileOperation's rejected arm retains required result data without changing the
base outcome. Fatal validation, patch refusal and missing/fatal delta context are
declared rejections; strict lint opts into findings exit 3 while dependency-only
findings remain advisory. Original library results/helpers and root exports stay.

Explicit injected services separate Node filesystem/validator/git effects from
operation bodies, preserving errno and directory detection without widening
OperationHost. File/parse/write errors are typed and retain their CLI messages.
Patch checks cancellation before writes and delta git receives the invocation
signal. Completed records, hints, command-name order, usage and exit semantics are
unchanged; these file commands now honor the shared interrupt policy. The operations
guide documents the additive factory, result types and optional runCli service port.

### Step p: native render/map/inspect file commands

Render, map inspection, map file export and bundle inspection now use the same
injected-service native FileOperation pattern as validation. Render refusal keeps
its complete result and diagnostics. Node effects stay in services; operations
return plain data and never emit terminal bytes. CLI renderers retain the existing
JSONL SVG, human/TOON filtering, image/fallback ordering and next-step hints.
The detail forms of inspect still delegate to the native AUTHOR query path without
an extra invocation or a numeric-result wrapper. Namespace/help metadata and public
command-name order stay intact.

The additive rendering factory/services and renderer-only image port are documented
in the operations guide; existing inspect/map library exports remain usable. File
write helpers accept optional cancellation and check it before writing. Native
file effects now use the shared interrupt policy; completed records/hints/exits
remain unchanged. Presentation failures cannot leave invocation listeners behind
or emit a preceding successful command record.

### Step q: native seed, preparation and installed metadata

Seed planning is none; actual seed application is per-call over a host-acquired
grant, after every root has been read/flattened. Durable per-root stdout records
now wait for body/cleanup settlement; live updates are message-only stderr progress.
Declared server refusal retains the full partial value and exits 2. Cancellation,
transport and close failures stay 1, explicitly name any applied roots and carry
the partial value as the typed error cause. The generic invocation helper is
unchanged. A per-call seed ledger supports cleanup diagnostics without shared state.

Authoring preparation returns captured diagnostic data through explicit ports,
streaming messages separately; its old IO-plus-status source signature is removed.
Nonzero preparation remains exit 1 with the same authoring_step record. The Node
adapter awaits child close after error/abort. Installed skill metadata is a none
operation anchored to the package URL. Existing seed library exports stay usable;
connector/apply cancellation parameters are additive. The last FileCommand.run
callbacks and FILE_COMMANDS execution table are removed, preserving command names,
help and ordering. The guide documents the factories, ports and observable timing.

### Step r: native configuration/profile management

Configuration show/path/context/view/set/unset now run as native none operations
over explicit file/profile services. The services capture the existing resolved
configuration and plugin registry; operations do not reload or revalidate stored
plugin values. The proposed set value is validated before modification as before.
CLI parsing, records, hints, provenance, refusal scopes and exits stay unchanged.

Profile preparation now returns native invocation metadata or a typed local
collision outcome, replacing the status-returning runProfileCreate source helper.
Existing author/player operations and provisioning ports stay intact. Neither
profile creation path selects a context. Injected provisioning errors are sanitized
at stage boundaries; raw messages/causes never reach either output stream, while
built-in sanitized typed errors retain their diagnostics. This deliberate safety
exception to error-message identity is documented in the guide, alongside the
source signature change and additive configuration factory/service port.

### Step s: native session management and event drain

Session list/stop now run through native world-none operations over injected
inventory/status/shutdown ports. Inventory is read-only and never starts a
process; explicit stop sends shutdown only, without process signals or socket
deletion. Batches retain every row and attempt every selected socket. Only
ENOENT/ECONNREFUSED mean stale; other transport/protocol failures and shutdown
refusals now report errors and exit 1, including `--all`. This is an observable
correction to the former success exit for those failures.

Event drain declares session need. The host supplies a narrow drain client and
owns its local attachment disposal through the shared CLI invocation lifetime.
Cancellation closes the local request socket; normal disposal never terminates
the daemon or held PLAYER session. Ordered push records and empty-drain silence
remain renderer policy. Ordinary gameplay one-shots retain their daemon. No host
protocol or version changes, client export removal, or supervision policy changes
are part of this step. The Node request port adds an optional AbortSignal; fake
inventory/attachment/socket tests need no server or process signal.

### Step t: native read-only metadata

Tool lists and their alias, plugin lists, explicit/flag help and the bare quick
start now select native world-none metadata descriptors. Their bodies return
records/hints/lines over read-only registry and discovery services; the renderer
owns stream selection and the shared CLI adapter owns exits. Described plugin,
file and connected operations are never executed by help. The former numeric
help/list implementations are removed rather than wrapped. Existing metadata
text, records and stdout/stderr choices remain intact.

Quick-start inventory uses cancellable status ports without acquiring a daemon.
Static cliReference remains synchronous and independent of user config/plugins;
documentation generation does not invoke runtime metadata operations. Remaining
orchestration and final error/finding-policy consolidation follow separately.

### Step d complete: one native CLI execution contract

Every CLI route now executes a native operation or projects a typed parsing/
configuration failure through the shared CLI adapter. Aliases delegate once;
metadata help never executes its target. No numeric command implementation is
hidden under an operation, and no command retains its own exit ladder. Applyset
differences are advisory findings; aliases explicitly opt into exit 3, while
rejections retain priority at 2. Raw applyset extent refusals now share the
alias's rejection. Explain uses the canonical outcome without a status override.

finishApplysetVerb is rendering-only: its toolExit parameter and numeric return
are removed, with no overload/shim. Unknown/schema/availability faults use typed
projection; configuration faults are usage diagnostics and root schema paths
render as `/`. PLAYER requests and grant restore now acquire/dispose through the
native invocation lifetime. PLAYER disposal closes only its local request;
notices/events wait for cleanup and survive cleanup failure. Grant artifacts use
the host file port, with typed filesystem failures. The operations guide lists
these observable changes and the exact source signature break. Public process
entry exports and static, user-config/plugin-independent cliReference remain.

Deliberately out of scope: supervised/self-restarting services, rollback of
already applied writes, forceful cleanup after a second interrupt, changing the
daemon protocol, and live-world acceptance. Detached process lifetime remains
explicit. The final installed-consumer proof uses packed artifacts and supplied
operation outcomes offline; it does not claim live-world behavior.

## Amendment (2026-12-11): interactive terminal process port

Login and one-time-password programs need the user's real terminal, which captured
`run` cannot supply. `OperationHost.runInteractive?` inherits stdio, accepts cwd,
replacement env and a required abort signal, kills on abort, and resolves with
exit code/signal without captured output. Capability is presence: the Node host
provides it only when stdin and stdout are TTYs at creation, memory tests may
inject a fake, and Pi/hosted sessions omit it.
