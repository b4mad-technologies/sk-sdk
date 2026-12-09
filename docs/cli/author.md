# Author content with the CLI

Use a local manifest target and scratch workspace for file edits. Connected
inspection, admission questions, applyset operations and live flushes use the
authenticated AUTHOR connection described in [Configuration](configure.md).
List current tools and inspect a tool's schema-derived flags before invoking it:

```sh
sk list
sk help place_entity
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
[authoring corpus](../../packages/spellkave-world-author/docs/index.md)
contains manifest patterns and validation repairs. Discovery describes facts
and coverage; it does not reserve eligibility for a later write.

## Edit and flush

Registry write tools stage rows in `--workspace`, using `--default-bundle`
when a call omits its bundle. Modifier targets must be defined explicitly
before condition modifiers use them; see the
[authoring payload guide](../guides/build-tools/authoring-tools.md).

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
[environment settings](commands.md#environment-variables-reference).
For a client-supplied payload instead of host files, use the
[shared authoring input](../guides/build-tools/authoring-tools.md).

`remove_entity` immediately edits a local root and its scratch rows; it does
not flush other staged content. Include-owned entities or references and
surviving references are refused without changing the files. See
`sk help remove_entity` before removing a placed entity.

## Compare and apply an applyset

The root names an applyset. Diff compares its rows and includes with the
world's applyset memory and current readable observations:

```sh
sk diff -k ./content
sk diff -k ./content --prune
sk apply -k ./content --dry-run
sk apply -k ./content
```

Diff sends nothing. Dry-run reports a plan without sending it. A committed
apply sends its built delta and part lists together and waits for the seal.
Plain `sk diff <left> <right>` remains an offline two-file comparison.

Rows can be created, adopted, configured, moved, pruned or unchanged. Memory
stores hashes rather than previous content. Rows this applyset never owned
are left alone. Root paths must stay consistent across updates; moving the
root can require an explicit takeover decision.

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
root's closure. `SK_EXTERNAL_DIFF` selects an external viewer over temporary
live/file JSON directories. The
[tool reference](../../packages/spellkave-world-author/docs/tool-reference.md)
and [installed workflow](../guides/run-and-test/cli-workflows.md) carry the
full comparison, pruning and refusal contracts.

## Inspect a connected world

`sk get <kind> [<key>]` and `sk describe entities <key>` connect on the AUTHOR
path without requiring `--live`. Ordinary callers use admitted caller-scoped
instance projections. Publisher inspection uses detached HTTP SQL reads of
raw tables; these are not subscriptions or an atomic snapshot across tables.
Incomplete or unavailable coverage is explicit and is not proof of absence.

```sh
sk --profile staging get entities
sk --profile staging describe entities <authored-key>
```

Authored keys use the entity key, with `--bundle` to disambiguate bundles.
See [Reading a world](../../packages/spellkave-world-author/docs/reading-a-world.md)
for the supported kinds and disclosure limits. `sk can-i` asks about current
admission; the answer does not authorize a later action. See
[Can I?](../../packages/spellkave-world-author/docs/can-i.md).

## Evaluate a rule offline

`sk eval` runs the production DSL evaluator with supplied facts and dice:

```sh
sk eval "1d20 + actor.stat('demo/bonus') >= target.stat('demo/threshold')" \
  --kind predicate \
  --facts '{"actor":{"stat":{"demo/bonus":3}},"target":{"stat":{"demo/threshold":15}}}' \
  --dice 12
```

Use [Rule bench](../../packages/spellkave-world-author/docs/rule-bench.md)
for trace interpretation, and [Seed a world](seed.md) for loading roots.
Before a content delta, `sk delta inspect <delta.toml> --against <roots...>`
checks authored context offline; it cannot establish live progress or ownership.
