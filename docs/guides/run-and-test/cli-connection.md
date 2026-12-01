# Configure the CLI and select a world

For SDK integrators on the Spellkave team and in sibling repositories. Use
this guide to configure a source checkout and see which connection each
command uses. Start with `sk` and the manifest path or world credentials
your task needs.

## Configuration

`sk config` (or the explicit `sk config show`) answers “what will this command
use?” by listing every effective value and its source. In a human terminal it
also shows copyable examples for using another bundle once, making it the
project default, changing the global output mode, and locating the config
files. `sk config path` prints the exact files:

- project (optional, gitignored): nearest ancestor `.spellkave/config.toml`;
- global (XDG): `$SPELLKAVE_HOME/config/config.toml`, or
  `${XDG_CONFIG_HOME:-~/.config}/spellkave/config.toml`
  (`sk config path` prints both).

The global file is the existing Spellkave app config used for
`default_profile`; `sk` adds `[author]` and `[output]` tables to that same
contract. Project paths resolve from the project root. Precedence is:

```
flags > environment > project config > global config > built-ins
```

```sh
sk config set --project author.target ./world/manifest.toml
sk config show
sk config path
```

`author.dependencies.<bundle-id>` maps each `depends_on` ID to its manifest,
including transitive dependencies. The tracked `.spellkave/defaults.toml` supplies
this checkout's `srd` and `dm` mappings as the lowest layer (below global and
project config; `author.dependencies` only, repository-relative paths). Local registry reads (`query`, `explore`,
`map_graph`) use these mappings before the conventional
`<fixtures-root>/<bundle-id>/manifest.toml` layout. An explicit global
`--fixtures-root` flag overrides configured mappings for that invocation;
when mappings are present, a one-line stderr warning makes that override explicit.
File commands such as `validate` still take explicit `--dep` inputs;
`map-inspect` and `map-render` draw the target's include closure.

Project target and dependency paths resolve from the project root, including from
a subdirectory. Global dependency paths resolve from the global config file's
directory. A relative global `author.target` instead resolves from the invocation's
working directory; use an absolute global target to keep it stable across directories.
Literal `~`-prefixed dependency paths are rejected; use an absolute path or the
appropriate project/config-relative path. Project mappings
override global mappings per bundle ID, retaining other global mappings.
`sk config show` lists each effective mapping and its source.

```bash
sk config set --global output.format auto
sk config unset --project author.dependencies.srd  # reveal the global mapping, if any
sk config path
```

`set` requires an explicit scope and preserves unrelated settings. Choose project
configuration for checkout-specific manifests and global defaults for shared local
installations. The configured target is explicit configuration, with no
last-authored-bundle state. An explicit `--live` overrides a configured target;
passing both `--live` and `--target` as flags remains an error. Connection profiles
(`--profile`, `sk config use-context`) continue to select live worlds; local
dependency mappings do not change credentials or live authority.

## AUTHOR flush destinations

`spellkave_apply_manifest_delta` needs a place to commit an authored delta.
Exactly one of two mutually exclusive destinations:

- **`--target <dir>`** — a local bundle directory (a `manifest.toml` plus
  its `[[include]]` fragments). The delta merges into the root file;
  nothing leaves the local filesystem. An unchanged row already owned by
  an include stays there. A changed row whose natural key belongs to an include is refused with its
  fragment path; edit that file and validate the bundle before applying.
  Refusal leaves both the root and fragments unchanged. The
  [session regression tests](../../../packages/spellkave-session/src/player-tools/__tests__/author-target.test.ts)
  prove this ownership rule across both files.
- **`--live`** — a one-shot SDK connection, opened for this one `sk`
  invocation and closed once the tool's result is in hand. The PLAYER
  daemon keeps its connection across commands.

`--live`'s own connection ladder, the **author path** (independent of
PLAYER's, see below):

1. `--profile <name>`, if given, supplies `url`/`db`/token outright — the
   same "explicit flag beats ambient env" precedence PLAYER's binding
   resolution uses.
2. Otherwise, the plain env chain: `$SPELLKAVE_URL` and `$SPELLKAVE_DB`
   (default `spellkave-dev`).
3. Otherwise, the **current context**: the profile this worktree selected
   with `sk config use-context <name>`. It is announced on stderr
   (`sk: using context 'staging' (--live)`).
4. Nothing resolvable — a usage error naming `--profile`,
   `sk config use-context` and the environment variables.

When the environment and the current context name different worlds, the
environment wins and `sk` prints **one** warning on stderr naming both
(`sk: environment wins over context 'staging' (...)`); `sk config view`
shows the same decision without connecting. A current context that names a
deleted profile is an error, unless the environment already supplies the
target, in which case it is only reported.

The current context is per git worktree
(`$SPELLKAVE_HOME/state/current_context/by_worktree/<hash>`), separate from
`last_used_profile` on purpose: player invocations with an explicit profile move the
last-used pointer, and an apply target must not move with them. There is
**no `last_used_profile` fallback on the author path**. An AUTHOR flush's
identity is fixed (`sk-live-author`) regardless of which profile supplied the
connection.

For environment-selected connections, resolve the token through the override,
the credential file for that URL and database, then the SpacetimeDB client
config. A profile can supply its own credential reference. Inspect the
[profile API](../../reference/sdk/profiles.md) for credential resolution.

## Player connection resolution

Every PLAYER tool needs a `url`/`db`/`actor`/token. (`--live` on the
AUTHOR side has its own ladder with the current context instead of the
last-used profile — see "AUTHOR flush destinations" above.) `sk` resolves
PLAYER connections in this order:

1. **Explicit flags** — `--actor <id>` for PLAYER's actor field (checked
   independently of `--profile`, so the two can be mixed: `--profile kira
   --actor scout-2` uses the named profile’s connection with a different actor).
2. **`--profile <name>`** — resolves `url`/`db`/`actor`/token through
   `@spellkave/sdk`'s shared persona-profile chain (`loadProfileFromDisk` /
   `resolveConnection` / `CredentialRef`).
3. **The plain env chain** — `$SPELLKAVE_URL` / `$SPELLKAVE_DB` /
   `$SPELLKAVE_ACTOR`, with no profile-chain filesystem reads at all when
   this alone already resolves everything a call needs (so a script that
   sets these three has zero profile-related I/O in its way).
4. **The remembered `last_used_profile`** — a bare invocation with neither
   an explicit `--profile` nor a resolvable env chain falls back to
   whichever profile was last successfully used, **announced on stderr**
   (`sk: using profile 'kira' (last used)`) so ambient state is never
   silent. A script that must not depend on machine state should pass
   `--profile`/the env vars explicitly instead of relying on this fallback.
5. **Nothing resolvable** — a loud usage error naming every remedy,
   `--profile` included.

A successful, **explicitly-named** `--profile` becomes the new
`last_used_profile` afterward (a convenience-state write; failure to write
it is never fatal to the tool call that triggered it).

### Persona profiles

A persona profile is one TOML file, `profiles/<name>.toml`, under the
Spellkave XDG config root (`$SPELLKAVE_HOME/config`, or
`${XDG_CONFIG_HOME:-~/.config}/spellkave` when `SPELLKAVE_HOME` is unset):

```toml
[connection]
url = "https://world.example"
db = "my-world"

[identity]
role = "player"
in_world_self = "scout-01"       # the exact durable actor identifier

[identity.credential]            # omit entirely to use the `spacetime login` token
kind = "env_var"                 # "env_var" | "file" | "inline"
name = "SPELLKAVE_TOKEN"
```

A local-node profile can select a loopback world for this worktree. When its
name, URL and database match the local-node configuration, the resolver can
read the local client token. See the [profile API](../../reference/sdk/profiles.md)
for the profile and credential types.

`identity.in_world_self` is passed to PLAYER tools **unchanged** as the
actor id; if no live actor row matches it, the tool fails closed rather than
guessing. `sk` never accepts a raw credential value as a CLI flag — only a
credential *reference*.

## Environment variables reference

| Variable | Used by | Meaning |
|---|---|---|
| `SPELLKAVE_URL` | `--live`, PLAYER | world connection URL — required unless `--profile` (or, for `--live`, the current context) supplies one; beats the current context with a stderr warning |
| `SPELLKAVE_DB` | `--live`, PLAYER | database name (default `spellkave-dev`) |
| `SPELLKAVE_ACTOR` | PLAYER | connected actor id, when not given via `--actor`/`--profile` |
| `SPELLKAVE_CONNECT_TOKEN` | `--live`, PLAYER | explicit connection token for environment-selected connections and local-node profiles without their own credential |
| `SPACETIME_CONFIG_PATH` | `--live`, PLAYER | path to a `spacetimedb_token`-carrying TOML file. The environment route checks the credential file first. A local-node profile without its own credential checks this path before discovering the node configuration. |
| `SPELLKAVE_AUTHOR_WORKSPACE` | AUTHOR | see `--workspace` above |
| `SPELLKAVE_AUTHOR_LOCAL_TARGET` | AUTHOR | see `--target` above |
| `SPELLKAVE_AUTHOR_BUNDLE` | AUTHOR write verbs | see `--default-bundle` above |
| `SPELLKAVE_LIVE_DELTA_JOURNAL` | `--live apply_manifest_delta` | `0` switches the delta journal off (default on: the applied TOML as `.local/live-deltas/NNN-<utc>.toml` plus a line in `journal.jsonl`, failures included) |
| `SPELLKAVE_LIVE_DELTA_JOURNAL_DIR` | `--live apply_manifest_delta` | journal directory (default `.local/live-deltas` under the cwd) |
| `SK_EXTERNAL_DIFF` | `sk diff -k` | program run on two directories of live and file row values instead of the built-in unified diff (like `KUBECTL_EXTERNAL_DIFF`) |
| `SPELLKAVE_HOME` | profiles, session runtime state | overrides the whole XDG root (`$SPELLKAVE_HOME/{config,state,cache}`) instead of the platform default |
| `SPELLKAVE_RUN_EVENTS` | PLAYER (session daemon) | `off\|jsonl\|otlp\|jsonl+otlp` — observability master switch, default `jsonl`; captured at daemon **spawn** time, so changing it needs `sk session stop` + the next call respawning |
| `SPELLKAVE_AGENT_OBS_OTLP_ENDPOINT` | PLAYER (session daemon), OTLP export modes | OTLP logs endpoint for run-event export |
| `SPELLKAVE_SESSION_IDLE_TIMEOUT_MS` | PLAYER (session daemon) | override the daemon's idle-shutdown timeout (default 10 minutes); read at daemon **spawn** time from whatever is exported when `sk` first spawns it |
| `CAMPAIGN_ARTIFACTS_ROOT` | PLAYER (session daemon) | when set, JSONL run-events land under `<root>/experiments/sk-daemon/runs/<run-id>/agent-run-events.jsonl` instead of the daemon's own runtime dir |
| `XDG_RUNTIME_DIR` | PLAYER (session daemon) | session-daemon socket/log runtime root (`$XDG_RUNTIME_DIR/spellkave/`); falls back to `~/.spellkave/run/` when unset |
