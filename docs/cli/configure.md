# Configure the CLI and select a world

Inspect the effective configuration before changing files or connecting:

```sh
sk config show
sk config path
sk config view
```

Settings resolve through flags, environment, project config, global config,
then built-ins. Project config is the nearest ancestor's gitignored
`.spellkave/config.toml`. Use the reported paths for the global configuration.
Project paths resolve from the project root; relative global dependency paths
resolve from the global config directory. A relative global author target
instead resolves from the invocation directory; use an absolute global target
when it must stay stable across directories.

## Local authoring defaults

Set a local target, scratch directory and default bundle for your own content:

```sh
sk config set --project author.target ./content/manifest.toml
sk config set --project author.workspace .local/author-scratch
sk config set --project author.default-bundle workshop
sk config show
```

`author.dependencies.<bundle-id>` maps dependency IDs to their manifests.
Project mappings override global mappings per ID. Tracked
`.spellkave/defaults.toml` is the lowest layer, accepts only
`author.dependencies`, and requires paths relative to the repository root.
Literal `~`-prefixed dependency paths are rejected; use an absolute path in
project/global configuration instead. Local registry reads try the dependency
map before `<fixtures-root>/<bundle-id>/manifest.toml`. An explicit `--fixtures-root`
overrides configured mappings for that call and is announced on stderr.
File validation uses explicit `--dep` inputs. Use `--no-target` or
`--no-default-bundle` to ignore the respective configured default once.

```sh
sk config set --global output.format auto
sk config unset --project author.target
sk config path
```

`set` requires a project or global scope and preserves unrelated settings.
Local target settings select files; they do not supply world credentials.

For a new explicit persona, see [Create personas for an explicit world](create-persona.md).

## Select an authenticated world

Connected operations reach the world through `@spellkave/host` with an
explicit bearer. Missing credentials fail closed. Local CLI adapters supply
a bounded host lease for credentials without JWT expiry; expiring credentials
retain their own deadline. A profile's role label is not a world grant.

The AUTHOR connection path selects an explicit `--profile`, then the
`SPELLKAVE_URL` / `SPELLKAVE_DB` environment, then the current worktree context.
It never uses PLAYER's last-used-profile fallback. A current context naming
a deleted profile is an error unless the environment already supplies the
connection (or an explicit profile is selected). Inspect the decision before
a write; environment overrides of a context are announced on stderr.

```sh
sk config get-contexts
sk config use-context staging
sk config current-context
sk --format jsonl config view
```

PLAYER resolves its actor with an explicit `--actor` override, the selected
profile, or `SPELLKAVE_ACTOR`. An explicit profile selects its connection.
Without one, a complete environment connection wins; a remembered last-used
profile can supply the fallback and is announced on stderr. A successful
explicit profile selection updates that convenience pointer.

A persona profile is `profiles/<name>.toml` under the Spellkave config root.
Replace the connection and controlled-body values with the operator's values:

```toml
[connection]
url = "https://your-world.example"
db = "your-world"

[identity]
role = "player"
in_world_self = "<controlled-body-id-or-alias>"

[identity.credential]
kind = "env_var"
name = "SPELLKAVE_TOKEN"
```

Credential references support environment variables, files and inline values.
Omitting the reference uses the SpacetimeDB login lookup. Matching local-node
profiles also support the worktree-specific credential discovery; explicit
token/config-path choices take precedence there. Actor selection does not
create a body or authenticate the caller. See the
[environment reference](../reference/cli/commands.md#environment).

## Plugins

`SPELLKAVE_PLUGIN_MANIFEST` selects another workspace's `package.json`.
Its `sk.plugins` entries name a package and its command group; packages resolve
relative to that manifest. Without it, the CLI uses its own manifest. There
is no PATH scan. Root-name collisions fail before importing a plugin.

```sh
sk plugin list
sk help <group>
sk help <group> <verb>
```

Use the [plugin API](../reference/cli-plugin/index.md) to define groups and
typed verbs. The [command reference](../reference/cli/commands.md#plugins) describes
discovery; plugin flags depend on the active manifest.
