# `sk` — the registry-driven Spellkave CLI

The CLI is part of the public npm release set. Install a project copy:

```sh
npm install --save-exact @spellkave/cli
npm exec -- sk --help
```

Commit the lockfile and use a dependency bot to propose updates. For host use,
keep a global `sk` current through a tool manager, or run
`npx @spellkave/cli@latest`. Checkout launchers are for SDK development only.
Installed text-mode runs check for updates daily in the background and can
notify on stderr on a later run. Set `SPELLKAVE_NO_UPDATE_CHECK=1` to opt out;
CI, structured output, non-TTY stderr and checkouts disable checks and notices.
See [installation and cache details](../../docs/cli/configure.md#install-sk).

For an unreleased revision, use the [packed program install guide](../../docs/maintainers/packed-cli.md).

`sk` is a command-line surface over the shared role contracts and their
session/authoring implementations. Registry tool commands, flags, and
schema-derived help come from that registry at runtime.

Every command defaults to text, on terminals and pipes.
Tool verbs print real `content` prose; JSON dumps of details use the readable
projection instead. MCP and Pi content stays unchanged. Use `--format json` (`jsonl` alias) or `--format toon`
before or after the verb for structure. `output.format` config accepts the same
values; `text` is the default and `human` remains its alias. Help is always text.

```sh
pnpm install --frozen-lockfile
pnpm build
```

[Guide](https://github.com/b4mad-technologies/sk-sdk/blob/main/docs/guides/run-and-test/cli-workflows.md) · [CLI plugin reference](https://github.com/b4mad-technologies/sk-sdk/blob/main/docs/reference/cli-plugin.md)

[From an empty world to DM and player agents](../../docs/guides/run-and-test/first-world.md)
walks through local or hosted profiles, DM authoring, player setup and TOML export.
