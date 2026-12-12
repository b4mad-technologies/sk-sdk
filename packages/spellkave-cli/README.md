# `sk` — the registry-driven Spellkave CLI

The CLI is part of the public npm release set. After its first registry release:

```sh
npm install @spellkave/cli
npm exec -- sk --help
```

For an unreleased revision, use the [packed program install guide](../../docs/maintainers/packed-cli.md).

`sk` is a command-line surface over the shared role contracts and their
session/authoring implementations. Registry tool commands, flags, and
schema-derived help come from that registry at runtime.

Every command defaults to text, on terminals and pipes. Tool verbs print real `content` prose; JSON dumps of details use the readable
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
