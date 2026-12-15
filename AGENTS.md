# Working in sk-sdk

Use the Node version in `.node-version` (currently 24.22.1). Run repository
commands through `direnv exec .` when an `.envrc` supplies that toolchain. If a
fresh worktree has no `.envrc`, use a tool manager that reads `.node-version`:

```sh
mise exec node@$(cat .node-version) -- pnpm install --frozen-lockfile
mise exec node@$(cat .node-version) -- pnpm prepare:corpus
```

## CLI and local worlds

Use the installed `sk` command when available. Check the installation before
starting a world:

```sh
command -v sk
sk plugin list
sk help config
```

The checkout entry point is
`direnv exec . node packages/spellkave-cli/bin/sk.js`. Prefer an installed bin or
a development launcher over copying `sk.js`; its package dependencies must remain
available. Installation and external plugin registration are documented in
[the packed CLI guide](docs/maintainers/packed-cli.md).

`sk node` comes from the external `@spellkave/world-node` plugin, not the SDK's
default plugin list. Use world-node >= 4.3.0; older releases collide with the core
`sk world` noun. If it is missing, inspect the launcher and plugin registration
before proceeding. Plugin registration belongs to the CLI installation, not an
ad hoc agent session. Follow the packed CLI guide rather than depending on a
launcher or plugin path that only exists on another developer’s machine.

Once the plugin is registered, its lifecycle commands are:

```sh
sk node start <name>
sk node publish <name>
sk node status <name>
sk node stop <name>
```

Use `sk config path` to locate configuration files and `sk help config` to discover
the loaded plugins' settings. Persist settings with `sk config set --project` or
`--global`; choose the scope deliberately. The world plugin declares
`world.local.root`, `world.local.spacetime`, and `world.local.ready-timeout-ms`.
It uses `spacetime` from PATH unless configured otherwise and checks the required
version before starting a node.

The world plugin creates and maintains `world.json` and `process.json`. Do not
hand-author them or use a skill to generate them. With default paths, world data
uses the platform state directory (`$XDG_STATE_HOME/spellkave/worlds/<name>/`
on XDG-based setups); XDG settings,
`SPELLKAVE_HOME`, or `world.local.root` can change this location. Preserve an
existing world's root when inspecting it; the same name under another root does
not identify the same stored world.

Keep credentials in their managed private files; never print bearer values.
Stop worlds through the plugin's process-ownership checks, not process-name
matching. Do not start, republish, stop, or relocate another session's world just
to verify CLI setup.

For owner-driven DM/player sessions, follow
[the pi roles guide](docs/guides/run-and-test/pi-roles.md).

## Git commits

Every agent-created commit must include an `Assisted-by` trailer identifying the
harness and exact model ID when known, for example `Assisted-by: codex:<model>`.
If the model ID is unavailable, use `Assisted-by: codex` without guessing. Do not
use `Co-authored-by` or add an agent `Signed-off-by` trailer.
