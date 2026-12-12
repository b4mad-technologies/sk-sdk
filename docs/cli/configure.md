# Configure the CLI and select a world

## Install sk

Use Node.js 24.22.1 or later in the Node 24 series. Two supported installation
patterns keep CLI hosts current:

- **Project installation:** pin `@spellkave/cli` in the project's lockfile and
  configure a dependency bot such as Dependabot or Renovate to propose updates.
  Commit the manifest and lockfile, review the bot's updates, and invoke the
  project's CLI with `npm exec -- sk`.
- **Host installation:** manage a global `sk` with a tool manager and keep its
  selected version current, or use `npx @spellkave/cli@latest` for the latest
  release. For example, `npx @spellkave/cli@latest --help`.

```sh
npm install --save-exact @spellkave/cli
npm exec -- sk --help
```

Installed packages check for updates at most once per 24 hours in the background,
with a short timeout. A later invocation can print a one-line notice on stderr,
at most once per 24 hours. Checks and notices require stderr to be a TTY and text
output; stdout TTY status does not matter. They are disabled for
`--format json|jsonl|toon` (including configured output formats), whenever `CI`
is set, and for development checkouts. Set `SPELLKAVE_NO_UPDATE_CHECK=1` to
opt out entirely. Network errors are silent and commands never wait for the
registry result.

The single `cli-update.json` file lives under the existing Spellkave state root:
`$SPELLKAVE_HOME/state` when overridden, otherwise
`${XDG_STATE_HOME:-$HOME/.local/state}/spellkave` on all supported platforms.
The check uses `npm_config_registry` or `NPM_CONFIG_REGISTRY` when present,
otherwise `https://registry.npmjs.org`; it does not invoke npm or read `.npmrc`.

## Install sk from a checkout

Checkout launchers are for SDK development only. Use an installed release for
regular host and project use so dependency updates can keep it current.

Use Node.js 24.22.1 or later in the Node 24 series and pnpm 11.13.1
(the versions required by the checkout):

```sh
git clone https://github.com/b4mad-technologies/sk-sdk.git
cd sk-sdk
pnpm install
```

Copy this launcher into a file named `sk` in a directory you already use for
commands. Replace both absolute paths with your Node executable and checkout:

```sh
#!/bin/sh
# Use the checkout's required Node version in every new shell.
exec /absolute/path/to/node /absolute/path/to/sk-sdk/packages/spellkave-cli/bin/sk.js "$@"
```

Make your file executable with `chmod +x /absolute/path/to/sk`, then run
`sk help`. You choose where to put it; no installer changes PATH or shell profiles.
For released packages, use one of the installation patterns above.

Inspect the effective configuration before changing files or connecting:

```sh
sk config show
sk config path
sk config view
```

Settings resolve through flags, environment, project config, global config,
then built-ins. Project config is the nearest ancestor's gitignored
`.spellkave/config.toml`. Use the reported paths for the global configuration.
Project paths resolve from the project root; relative global dependency and plugin manifest paths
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
sk config set --global output.format text
sk config unset --project author.target
sk config path
```

`set` requires a project or global scope and preserves unrelated settings.
Local target settings select files; they do not supply world credentials.

`author.tool-loading` chooses how `sk agent dm` presents AUTHOR tools to pi:
`all` (the default) offers every tool the caller may use; `on-demand` starts
with the `core` tool group and a loader tool for the other groups.
`SPELLKAVE_AUTHOR_TOOL_LOADING` overrides it:

```sh
sk config set --project author.tool-loading on-demand
```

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
sk --format json config view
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

### Register a plugin

Register a workspace's `package.json` once:

```sh
sk config set --global plugins.manifest /absolute/path/to/package.json
sk plugin list
sk help <group>
```

The manifest's `sk.plugins` entries name a package and its command group;
packages resolve relative to that manifest. Use `--project` instead of
`--global` for a project-specific registration. Selection is
`SPELLKAVE_PLUGIN_MANIFEST` environment override, project `plugins.manifest`,
global `plugins.manifest`, then the CLI's own manifest. An empty environment
variable falls through to configuration. Relative environment paths resolve
from the invocation directory, project paths from the project root, and global
paths from the global config directory. Literal `~`-prefixed configured paths
are rejected; use an absolute path instead.

`sk config show` reports the effective manifest path and source.
`sk plugin list` reports them even when the manifest has no plugins, in human
and record output. It also reports each plugin’s contract version and warns
about mismatched or unstamped plugins. A stamped mismatch blocks that plugin’s
commands; an unstamped plugin is still attempted with a warning on stderr.
See the [plugin contract version rules](../../packages/spellkave-cli-plugin/README.md#plugin-contract-versions).
A missing or unreadable configured manifest is a usage error
naming its path and configuration scope. There is no PATH scan. Root-name
collisions fail before importing a plugin.

### Configure a plugin

Plugins declare their settings as `configKeys`. Set a declared key with the
same configuration commands, using the plugin's documented key and value:

```sh
sk config set --global example.endpoint https://service.example
sk config set --project example.endpoint https://project.example
sk config show
sk help example
```

Here `example` is a neutral example group; available keys and accepted values
depend on the registered plugin. Project values override global values.
Plugin-generated runtime state files are not configuration and should not be
registered as config keys or manifests.

Use the [plugin API](../reference/cli-plugin/index.md) to define groups and
typed verbs. The [command reference](../reference/cli/commands.md#plugins) describes
discovery; plugin flags depend on the active manifest.
