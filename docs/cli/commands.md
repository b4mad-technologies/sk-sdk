# Configure and inspect the CLI

For SDK integrators on the Spellkave team and in sibling repositories. Use
this page to inspect the command surface and check which world the CLI
would use. Start with the workspace CLI on your PATH or use the checkout
invocation in the [repository README](../../README.md#build-and-test).

## Invocation

Place global options before the command. Run `sk help` for command groups
and `sk help <command>` for one command's syntax. Registry tools accept
schema-derived flags or a JSON argument object with `--json`. Their
contracts live in the [tool reference](../reference/contracts.md).

## Tasks

1. [Configure the CLI and select a world](configure.md).
2. [Author content with the CLI](author.md).
3. [Play through a CLI session](play.md).
4. [Read output and exit codes](output.md).

AUTHOR commands edit world content. PLAYER commands perceive and act as
one connected actor. File commands operate on manifests. Run `sk list` to
inspect registry availability, and `sk help` to see the command groups.

```sh
sk help
sk help validate
sk --format jsonl list
```

## Plugins

To load a plugin installed in another workspace, set
`SPELLKAVE_PLUGIN_MANIFEST` to that workspace's package.json. Under the
`sk.plugins` key, list its package name and the root group it mounts.
Run `sk plugin list` to inspect the loaded groups, then
`sk help <group> <verb>` for one command. See the [plugin entry point](../reference/cli-plugin/index.md)
for the plugin contract.

## Prepare and test the CLI in a checkout

Run `sk authoring prepare` to refresh the packaged corpus after installing
workspace dependencies. Run `pnpm --filter @spellkave/cli test` for the
CLI tests and `pnpm --filter @spellkave/cli typecheck` for TypeScript checking.
Live tests need the connection and fixtures specified by their test files.

To verify a portable build outside a checkout, package it and run its
portable proof script. The pack step creates an archive and receipt.
The proof starts the executable with isolated configuration and records
the tested interactions.

```sh
pnpm --filter @spellkave/cli run pack:portable /tmp/cli.tar.gz
pnpm --filter @spellkave/cli run test:portable /tmp/cli.tar.gz /tmp/cli-proof.json
```

The optional portable bundle script collects a clean candidate, proof,
installation steps and checksums for handoff. Its inputs and checks live in
[the bundle script](../../packages/spellkave-cli/scripts/bundle-portable.mjs).

## Global options reference

See the [generated global options](../reference/cli/commands.md#global-options) for flags and their environment fallbacks.
