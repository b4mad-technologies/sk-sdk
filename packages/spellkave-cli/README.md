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

```sh
pnpm install --frozen-lockfile
pnpm build
```

[Guide](https://github.com/b4mad-technologies/sk-sdk/blob/main/docs/guides/run-and-test/cli-workflows.md) · [CLI plugin reference](https://github.com/b4mad-technologies/sk-sdk/blob/main/docs/reference/cli-plugin.md)

[From an empty world to DM and player agents](../../docs/guides/run-and-test/first-world.md)
walks through local or hosted profiles, DM authoring, player setup and TOML export.
