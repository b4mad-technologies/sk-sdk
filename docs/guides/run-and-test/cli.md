# Configure and inspect the CLI

For SDK integrators on the Spellkave team and in sibling repositories. Use
this page to inspect the command surface and check which world the CLI
would use. Start with the workspace CLI on your PATH or use the checkout
invocation in the [repository README](../../../README.md#build-and-test).

## Invocation

Place global options before the command. Run `sk help` for command groups
and `sk help <command>` for one command's syntax. Registry tools accept
schema-derived flags or a JSON argument object with `--json`. Their
contracts live in the [tool reference](../../reference/contracts.md).

## Configuration

Run `sk config show` to see effective defaults and their sources. Flags
override environment values. Project settings override global settings.
Run `sk help config` for writable keys.

For example, check the selected authoring connection before comparing an
applyset (a named set of tracked rows) against a world. Both commands below
only display information.

```sh
sk config view
sk help applyset_diff
```

For a directory-based preview, run `sk diff -k ./world` after confirming
the connection and the root manifest. This compares the root and its
includes with the rows tracked for that applyset. The preview sends no
changes. Use the [authoring tool guide](../build-tools/authoring-tools.md)
if a tool caller supplies a manifest as text.

For file validation, follow [Installed CLI workflows](cli-workflows.md).
For player sessions, see the [player loop](../player-and-npc/player-loop.md).

## Plugins

To load a plugin installed in another workspace, set
`SPELLKAVE_PLUGIN_MANIFEST` to that workspace's package.json. Under the
`sk.plugins` key, list its package name and the root group it mounts.
Run `sk plugin list` to inspect the loaded groups, then
`sk help <group> <verb>` for one command. See the [plugin entry point](../../reference/cli-plugin/index.md)
for the plugin contract.

## Global options reference

| Flag | Env fallback | Meaning |
|---|---|---|
| `--format <auto\|human\|jsonl\|toon>` | — | result presentation; default `auto` uses human output only for an interactive stdout TTY (`sk explore` and `sk spire` prefer `toon` while `auto`) |
| `--workspace <dir>` | `$SPELLKAVE_AUTHOR_WORKSPACE` | scratch bundle dir AUTHOR tools author into (default `.local/sk-author-scratch`) |
| `--target <dir>` | `$SPELLKAVE_AUTHOR_LOCAL_TARGET` | local bundle `spellkave_apply_manifest_delta` resolves refs against and flushes into |
| `--no-target` | — | ignore a configured local target for this invocation |
| `--fixtures-root <dir>` | — | sibling-bundle root for `depends_on` resolution (default: parent of `--target`) |
| `--default-bundle <id>` | `$SPELLKAVE_AUTHOR_BUNDLE` | `bundle_id` write verbs fall back to when a call doesn't name one |
| `--no-default-bundle` | — | require write commands to name their bundle explicitly |
| `--live` | — | AUTHOR flush destination: a one-shot connection instead of `--target` (mutually exclusive with `--target`); every live `apply_manifest_delta` is journaled under `.local/live-deltas/` |
| `--actor <id>` | `$SPELLKAVE_ACTOR` | connected actor ID for player tools |
| `--profile <name>` | — | persona profile name (see "Connection resolution" above) |
