---
title: "Author content with the CLI"
summary: "Inspect and edit content through CLI file commands and connected author tools."
kind: guide
audience: [author]
quality: unverified
tags: [cli]
---

# Author content with the CLI

Concurrent scratch workspace writers are serialized across CLI, MCP and Pi. A writer
that cannot acquire the workspace lock within five seconds is refused; nothing is written.

Use a local manifest target and scratch workspace for file edits. Connected
inspection, admission questions, applyset operations and live flushes use the
authenticated AUTHOR connection described in [Configuration](configure.md).
File commands resolve before registry tools of the same name; use
`sk tool <registry-name>` for explicit registry dispatch. `sk help` marks
unavailable tools with a leading `!`; `sk --format json list` includes
`available` and an unavailable tool's `reason`.
List current tools and inspect a tool's schema-derived flags before invoking it:

```sh
sk list
sk help place
sk help define_condition
sk help apply_manifest_delta
```

## Inspect and validate files

Use an explicit root to inspect its include closure and validate content:

```sh
sk inspect ./content/manifest.toml --bundle
sk validate ./content/manifest.toml --bundle
sk lint ./content/manifest.toml --strict
```

Without a path, inspect/validate/lint and map inspection use the configured
author target. `--bundle` includes the root's fragments; `--dep` supplies
dependency roots for file validation. The
[authoring corpus](../../packages/spellkave-author-tools/docs/README.md)
contains manifest patterns and validation repairs. Discovery describes facts
and coverage; it does not reserve eligibility for a later write.

## Edit and flush

Registry write tools stage rows in `--workspace`, using `--default-bundle`
when a call omits its bundle. Modifier targets must be defined explicitly
before condition modifiers use them; see the
[authoring payload guide](../guides/build-tools/authoring-tools.md).

Live auto-scaffolding requires the core bundle. In an empty world, first
use `define_bundle --json '{"bundle_id":"foundation","depends_on":[]}'`
in the selected workspace, then author definitions in that bundle. Define
spatial vocabulary explicitly before authoring places, or load core first.
Offline validation includes built-in core vocabulary and does not prove that
those definitions exist live. Apply refusals preserve the server's validation
`details`; a hint identifies refusals that supplied no findings.

`apply_manifest_delta` needs one flush destination:

- `--target` merges into local manifest files. Include-owned changed rows are
  refused with their fragment path; edit that fragment directly and validate.
- `--live` opens a session-owned authenticated world binding for the invocation
  and closes it when the operation settles. It overrides a configured local
  target; passing both `--live` and `--target` as flags is an error.

After staging rows, choose the corresponding flush command:

```sh
sk --target ./content --workspace .local/author-scratch apply_manifest_delta
sk --profile staging --live apply_manifest_delta
```

Live delta journaling is controlled by the existing
[environment settings](../reference/cli/commands.md#environment).
For a client-supplied payload instead of host files, use the
[shared authoring input](../guides/build-tools/authoring-tools.md).

`remove_entity` immediately edits a local root and its scratch rows; it does
not flush other staged content. Include-owned entities or references and
surviving references are refused without changing the files. See
`sk help remove_entity` before removing a placed entity.

## Compare and apply an applyset

To compare a candidate manifest with a saved live-world export, use the
candidate as the left file and the export as the right file:

```sh
sk diff ./candidate.toml ./live-export.toml
```

This offline comparison matches rows by identity and ignores row order. Rows
only on the left are candidate additions; rows only on the right exist only in
the export. `--only changed` focuses on differing fields of shared rows, and
`--map-key old/prefix=new/prefix` aligns renamed keys on both sides. A saved
export may be stale; preview against the connected world before applying.

For apply, put `applyset = "my-content"` at the top level of the root manifest,
before any table headers. Only the root declares `applyset`; included fragments
must omit it or the include loader rejects them. Apply compares the root's rows
and includes with the world's applyset memory and current readable observations:

```sh
sk apply -k ./content --dry-run
sk apply -k ./content --dry-run --prune
sk apply -k ./content
```

Dry-run reports the difference without sending it. A committed
apply sends its built delta and part lists together and waits for the seal.
`sk diff <left> <right>` is an offline two-file comparison.

Rows can be created, adopted, configured, moved, pruned or unchanged. An
`adopt` row already exists live but is absent from memory: agreeing
comparable values record ownership and hashes without an upsert; conflicting
values require a decision. Memory stores hashes rather than previous content,
so unreadable values have no historical content diff; inspect the named file
with `git diff`. Rows this applyset never owned are not independently pruned;
entity deletion can still remove associated rows through its closure.
Root paths are relative to the containing git worktree (absolute outside one).
Keep them consistent: moving a root can require explicit takeover.
`sk apply -k` refuses known conflicts before sending, exits `2`, and keeps
memory; unchanged drifting rows remain informational.

Review conflicts and coverage before using `--force` or `--prune`:

- Force resolves known world-change conflicts, root takeover and supported
  world-added-row decisions. It cannot supply unreadable comparison state.
- Ordinary scoped writes need fresh complete comparable observations and a
  known baseline; known authorized bundle absence can admit creation.
- Entity-prune content inspection and full-world export require publisher
  closure. Caller-scoped entity prune is refused even with force.
- Reconfiguring an authored row can replace play-time state, including live
  placement or object state. Preview carefully before applying to a played world.
- Validation, unsupported retractions, stale generations and concurrent world
  changes can still refuse an apply. Re-read rather than retrying uncertainty.

`--dep` loads a dependency root for validation; its rows are not sent.
Without explicit dependencies, the configured dependency map resolves the
root's closure. `SK_EXTERNAL_DIFF` selects an external viewer; see the
[environment reference](../reference/cli/commands.md#environment) for its arguments.
The comparison and pruning rules below supplement the
[tool reference](../../packages/spellkave-world-manifest/docs/tool-reference.md)
and [installed workflow](../guides/run-and-test/cli-workflows.md).

### Prune inspection and limits

`sk apply -k <root> --dry-run --prune` lists extra live rows on each entity candidate as
`world_added_rows`. The expected set subtracts recorded rows and definition
seeds from the publisher snapshot:

| Observation | Expected set |
| --- | --- |
| Place and actor position | Reconstructed live placement compared with the recorded hash; containment suppresses ground placement |
| Containment, content side | Recorded container or its definition seed |
| Containment, container side | Recorded contents plus definition seeds, counted as a multiset by definition/authored key and seed quantity |
| Object state and capabilities | Recorded IDs plus definition seeds |
| Actor identity | Recorded bindings; `$sender` means the applying publisher |
| Equipment, wearer side | Recorded slots plus definition seeds |
| Equipment, item side | Recorded `(wearer, slot)` identities; the memory key carries no item |
| Target conditions | Definition-seeded condition IDs |

An item swap within an authored slot is invisible on that slot row. Moving
an item to another wearer can expose it on the content side; swapping items
already contained by the same wearer can escape this check.
`taken` names extra rows classified with the entity closure; `left_behind`
names conditions and container occupants in the inspection report. Those
headings are not a cleanup guarantee: current server deletion removes entity
tags and target conditions (including seeded conditions), and grounds contained
children when it can resolve a place. Spawned child entities survive.
Metadata attachments, autonomy jobs and edge affordances naming the removed
entity remain outside that cleanup; these kinds have no supported retraction.

| Entity-prune connection/observation | Without `--force` | With `--force` |
| --- | --- | --- |
| Publisher, no world-added rows | Sends | Sends |
| Publisher, extra rows | Refuses, exit `2`, lists rows | Sends and reports rows |
| Publisher, missing snapshot, authored mapping, seed tables or comparable placement | Refuses: cannot look | Allows the prune despite that uncertainty |
| Caller-scoped connection | Refuses: publisher closure required | Same refusal |

Other validation and admission checks still apply to every sending case.
Scoped comparison can admit supported writes with complete observations and a
known baseline; force cannot replace missing coverage.

### Diagnostics and unchecked comparisons

| Diagnostic | Meaning or repair |
| --- | --- |
| `MF-APPLYSET-DUPLICATE` | Last row in include order wins; review the named files |
| `MF-APPLYSET-SPLIT-SET` | One `consequence_frame_writes` template spans files; all blocks are assembled and hashed in ordinal order |
| `MF-APPLYSET-ADOPT` | Initial memory seal can adopt existing comparable rows |
| `MF-APPLYSET-UNTRACKABLE` | Rows without a registered identity are counted by kind, neither compared nor sent |
| `MF-APPLYSET-PRUNE-UNKNOWN` | Pruning requires a known applyset base |
| `MF-APPLY-030` | Stale generation: another apply landed; dry-run again |
| `MF-APPLY-031` | Another root owns the name; review root-path takeover before forcing |
| `MF-APPLY-013` | Another manifest apply is still draining |
| `MF-VAL-293` | Unsupported retraction kind; validation refuses the built delta |

`not_checked` means unknown, not unchanged: export/reader unavailable (including
publisher-only export), bundle not exported (for example the 8,000-row export
guard), a kind the export cannot reconstruct, unread live placement, unread
applying identity, or no recorded comparable hash. Scoped reads also report
coverage reasons such as `outside_read_scope`, `unsupported_kind`,
`reader_unavailable` and a missing baseline. Read those reasons before acting;
`--force` cannot repair an unchecked scoped write.

## Inspect a connected world

`sk get <kind> [<key>]` and `sk describe <key>` connect on the AUTHOR
path without requiring `--live`. Ordinary callers use admitted caller-scoped
instance projections. Publisher inspection uses detached HTTP SQL reads of
raw tables; these are not subscriptions or an atomic snapshot across tables.
Incomplete or unavailable coverage is explicit and is not proof of absence.

Live `sk explore` uses the same explicit publisher admission: a publisher needs
no authored graph or role binding to explore a fresh world. Empty results are
valid; instance coverage still reports the authored-entity projection limit.
Ordinary callers continue to require an authorized read scope. Publisher reads
use HTTP SQL, not an atomic snapshot across tables. An unavailable exploration
includes a bounded `cause` alongside `reader_unavailable` in every output format.
Publisher causes retain the reader diagnosis. Ordinary callers receive only fixed
infrastructure diagnostics; unknown failures cannot expose inaccessible row text.
A failed scoped family remains incomplete while other families can still answer.

```sh
sk --profile staging get entities
sk --profile staging describe <authored-key>
```

Binding-backed entity `quantity` values use decimal strings in JSONL to keep
all u64 digits. Select `--fields entity_key,quantity` to include quantity in
compact `get entities` listings; keyed `get` and `describe` include it directly.

`sk query --kind entities` reads the local workspace/target without connecting
unless `--live` is selected. `sk get` presents authored keys with the
`{bundle}:` prefix stripped; use the entity key and `--bundle` to disambiguate.
See [Reading a world](../../packages/spellkave-author-tools/docs/reading-a-world.md)
for the supported kinds and disclosure limits. `sk can-i` asks about current
admission; the answer does not authorize a later action. See
[Can I?](../../packages/spellkave-author-tools/docs/can-i.md).

## Evaluate a rule offline

`sk eval` runs the production DSL evaluator with supplied facts and dice:

```sh
sk eval "1d20 + actor.stat('demo/bonus') >= target.stat('demo/threshold')" \
  --kind predicate \
  --facts '{"actor":{"stat":{"demo/bonus":3}},"target":{"stat":{"demo/threshold":15}}}' \
  --dice 12
```

Use [Rule bench](../../packages/spellkave-author-tools/docs/rule-bench.md)
for trace interpretation, and [Seed a world](seed.md) for loading roots.
Before a content delta, `sk delta inspect <delta.toml> --against <roots...>`
checks authored context offline; it cannot establish live progress or ownership.

To keep what a session wrote as a file, export the scratch workspace instead of
copying it:

```sh
sk delta export --out chapter-2.toml --against world/manifest.toml
```

The write tools put a `[[bundles]]` header into the scratch for each bundle they
write to, also when the target defines that bundle. In a copied file that header
replaces the target's own bundle row, with its `depends_on` and default extent,
when the file is merged as a dependency or sent with
`sk apply_manifest_delta --toml`. `sk delta export` leaves those headers out
and keeps every other row; `sk delta inspect` names them. Applying the scratch
itself is not affected.
