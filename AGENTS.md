# Working in sk-sdk

Use the Node version in `.node-version` (currently 24.22.1). Run repository
commands through `direnv exec .` when an `.envrc` supplies that toolchain. If a
fresh worktree has no `.envrc`, use a tool manager that reads `.node-version`:

```sh
mise exec node@$(cat .node-version) -- pnpm install --frozen-lockfile
mise exec node@$(cat .node-version) -- pnpm prepare:corpus
```

## CLI and local worlds

Run plain `sk` first. It prints the agent skill: which command fits which task,
the topic areas with loaded plugins, and the check-and-fix loops. `sk area node`
covers local worlds once the world plugin is registered; `sk help config` lists
its settings.

Use the installed `sk` when available. The checkout entry point is
`direnv exec . node packages/spellkave-cli/bin/sk.js`; prefer an installed bin or
a development launcher over copying `sk.js`, whose package dependencies must
remain available. Plugin registration belongs to the CLI installation, not an
ad hoc agent session: follow [the packed CLI guide](docs/maintainers/packed-cli.md)
rather than a launcher or plugin path from another developer's machine.

Rules for worlds and credentials:

- Choose `sk config set --project` or `--global` deliberately.
- The world plugin creates and maintains `world.json` and `process.json`. Do not
  hand-author them or use a skill to generate them.
- Preserve an existing world's root when inspecting it; the same name under
  another root does not identify the same stored world.
- Keep credentials in their managed private files; never print bearer values.
- Stop worlds through the plugin's process-ownership checks, not process-name
  matching.
- Do not start, republish, stop, or relocate another session's world just to
  verify CLI setup.

For owner-driven DM/player sessions, follow
[the pi roles guide](docs/guides/run-and-test/pi-roles.md).

## Git commits

Every agent-created commit must include an `Assisted-by` trailer identifying the
harness and exact model ID when known, for example `Assisted-by: codex:<model>`.
If the model ID is unavailable, use `Assisted-by: codex` without guessing. Do not
use `Co-authored-by` or add an agent `Signed-off-by` trailer.
