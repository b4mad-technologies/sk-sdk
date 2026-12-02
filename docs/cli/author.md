# Author content with the CLI

For world authors working with a local manifest or a connected test world.
Use this guide to evaluate rules, change files, and preview an applyset.
Start with `sk` and a manifest. For connected commands, select a world where
your identity can read or apply the content.

AUTHOR tools edit manifest content. File commands such as `sk validate`,
`sk lint`, `sk patch` and `sk render` take a path. See
[Installed CLI workflows](../guides/run-and-test/cli-workflows.md) for inspecting and validating a
bundle. Run `sk help delta` for offline comparison against dependency roots.

## Offline rule evaluation bench: `sk eval`

`sk eval` (projected from the AUTHOR tool `spellkave_eval`) runs the production
DSL evaluator offline against author-supplied facts and predetermined dice,
without a running node or database connection:

```bash
sk eval "1d20 + actor.stat('demo/bonus') >= target.stat('demo/threshold')" \
  --kind predicate \
  --facts '{"actor":{"stat":{"demo/bonus":3}},"target":{"stat":{"demo/threshold":15}}}' \
  --dice 12
```

- **Exit codes:** `0` on successful evaluation (predicates returning `true` or `false` both exit `0`), `2` on in-world rejection (missing facts, exhausted dice, bounds exceeded), and `1` on invalid arguments.
- **Trace inspection:** `--format human` renders a tabular AST trace showing child-first completion order, node IDs, intermediate values, stochastic draws, and highlighted failure points.
- **Full guide:** See `sk docs rule-bench` (`packages/spellkave-world-author/docs/rule-bench.md`).

## Remove a placed entity from author files

`sk --target <root> --workspace <scratch.toml> remove_entity --entity-key demo/torch`
immediately edits the local root and scratch. It removes the entity and its owned
instance rows, including containment, tags, object state, equipment references
and entity metadata. The result reports row counts separately for each file.
Other staged content stays in scratch; this command does not flush it. Clearing
the matching scratch rows prevents a later flush from restoring the removed item.
An absent key is an unchanged success.

The command refuses an include-owned entity or reference and names its fragment;
edit that fragment explicitly. It also refuses surviving rows that place another entity inside the removed
entity, assign ownership to it, or otherwise reference it. Remove its contents or
revise those references first. A refusal leaves both files unchanged. Persistence
failures attempt to restore the original bytes and report any restoration error.
[Local adapter regression tests](../../packages/spellkave-tool-authoring/src/node/__tests__/remove-entity.test.ts)
cover both write-failure paths.

This command requires a local target and sends nothing to the world. For a root
with applyset memory, inspect the proposed retraction with
`sk apply -k <root> --prune --dry-run`, then use
`sk apply -k <root> --prune` when the report is acceptable. World-added rows and
other prune admission rules still apply.

## Ask the world: `sk can-i`

`sk can-i <action> --as <body> --target <target>` asks whether that body may
perform the action now, and which check decides. It connects on its own.
An answered question exits 0, including a refusal. `--expect refused` exits
2 when the answer differs. No reachable world exits 1. See
[Can I](../../packages/spellkave-world-author/docs/can-i.md).

## Read authored instances: `sk get` / `sk describe`

`sk get <kind> [<key>]` lists or fetches authored instance rows. Use
`sk describe entities <key>` to read one entity and its admitted belonging
and place. Both use the author connection and connect on their own. They
use publisher closure when admitted or caller-scoped reads with coverage.
The row keys omit the stored bundle prefix. Pass `--bundle` when the same
authored key appears in several bundles.

A row or listing exits 0, including an empty listing. An unknown or
out-of-scope key, ambiguous bundle, or unavailable reader exits 2.
Usage errors and unreachable worlds exit 1. See
[Reading a world](../../packages/spellkave-world-author/docs/reading-a-world.md)
for the supported kinds and limits.

## Applyset diff and apply: `sk diff -k` / `sk apply -k`

`sk diff -k <dir>` and `sk apply -k <dir>` compare a root manifest and its
includes with what the world remembers applying from that root (the
**applyset memory**, ADR-0145), the way `kubectl diff -k` / `kubectl apply -k`
compare a kustomization with the cluster. They are projections of the
registry tools `spellkave_applyset_diff` and `spellkave_applyset_apply`, so a
Pi or chat author gets the same result through the tools. Both connect on
their own (no `--live` needed) through the [author connection](configure.md#author-flush-destinations). `<dir>` is the
directory holding `manifest.toml` or the root file itself; the root must name
its applyset (`applyset = "<name>"`). Plain `sk diff <left> <right>` is still
the offline two-file diff.

| Classification | What the comparison found |
| --- | --- |
| Create | Absent from memory and a complete readable live observation |
| Adopt | Absent from memory and already present in the world |
| Configure | The tracked content changed |
| Move | The same content moved to another tracked file |
| Prune | Previously tracked content is absent from the files |
| Unchanged | The same content remains in the same file |

Live-only rows remain outside the applyset. A readable live row that diverged
from its stored comparison hash is drift. An unchanged drifting row stays
informational. A drift conflict on a configured or adopted row requires an
explicit force decision. A missing comparison is reported separately from
confirmed equality.

Run the preview first. A diff requires a readable baseline and sends no
changes. It reports file changes separately from drift in the world. The
publisher can read the stored applyset; scoped comparisons require readable
instance data. If a reader is unavailable, choose an authorized connection and
diff again. For the parameter contracts, see the [tool schemas](../reference/contracts.md).

```sh
sk diff -k ./world --prune
sk apply -k ./world --prune --dry-run
```

The two commands need a running world. Supply `--dep` for dependencies to
validate against. Without it, the CLI tries the configured dependency map.
Dependency rows are used for validation and are outside the sent delta.
Diff exits 3 for changes. A dry-run apply reports the plan without sending it.
Read the plan before applying. An apply can refuse invalid retractions,
unreadable entity contents, conflicts or a stale applyset generation.

Apply sends the planned delta and changed part lists with the generation it
read, then waits for the seal. A move without content changes can update
tracked parts with an empty delta. If nothing changed, there is nothing to
send. An applyset name already owned by another root requires a takeover
decision.

With prune enabled, check which live rows would be taken with a removed
entity and which would remain. Entity-content inspection uses the publisher
view. The apply tool can require force for world changes, root takeover, or
retaining the decision to prune despite discovered world-added rows. Force
cannot provide a missing baseline. Configuring a row can overwrite live
values because the delta sends the authored row. Applyset memory stores
hashes, so an unavailable live value cannot produce a field-by-field diff.

Set `SK_EXTERNAL_DIFF` to a comparator if you need a custom view. It receives
temporary directories containing the live and file row values. See the
[applyset tool tests](../../packages/spellkave-tool-authoring/src/__tests__/applyset-tools.test.ts)
for coverage of preview, classification and refusal paths.
