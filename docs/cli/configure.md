---
title: "Configure the CLI and select a world"
summary: "Configure multiple accounts, switch profiles and recover an expired login; select authenticated worlds and verify permissions."
kind: guide
audience: [author, player]
tags: [cli, accounts, profiles, login, expired, renewal]
---

# Configure the CLI and select a world

For multiple accounts, switch profiles explicitly with the
[two-account walkthrough](#two-accounts-and-explicit-profile-selection). For a
login expired message, check [expiry and renewal](#login-expiry-and-renewal).
From installed help, use `sk help login`, `sk help world` and `sk help config`;
open this guide with `sk docs cli/configure` (add `--full` for the whole page).

Selected commands below have an offline regression using simulated provider and
world responses. It does not verify real browser account selection, provider
login lifetimes or released availability; check those in your own authorized
session before relying on them.

## Machine accounts with client credentials

Use one machine application per agent or service. It authenticates without a
browser and receives no role or seat from login. Store its client secret in a
private regular file (`chmod 600`) or have a secret manager bind it to an
environment variable. Pass only the file path or binding name to sk:

```sh
sk login --profile machine-world --client-credentials \
  --issuer https://identity.example.com --client-id machine-application \
  --audience environment-audience --client-secret-file /private/machine-secret
# Alternative: a secret manager supplies MACHINE_CLIENT_SECRET in the environment.
sk login --profile machine-world --client-credentials \
  --issuer https://identity.example.com --client-id machine-application \
  --audience environment-audience --client-secret-env MACHINE_CLIENT_SECRET
```

All IDs and audiences above are placeholders. Obtain the expected audience
from your identity administrator; it need not equal the machine client ID or
world URL. The client ID comes from `--client-id` or the profile. Machine login
requires an explicit client ID and expected audience, even for the hosted
issuer. It never uses the public CLI client's ID as a machine default.

There is no secret-value flag or inline client secret. Do not put secret
values in shell commands, JSON arguments or profile TOML. `--client-secret-env`
is the name of a variable supplied by your secret manager, not an instruction
to type a secret assignment in a shell command. The variable must also reach
any later sk process or daemon that renews this credential. Use an absolute
file path for a service that may start in another working directory. Files
must be regular, private and at most 64 KiB; a final newline is removed.

The profile keeps the reference and public settings; the managed private
credential file keeps the access token and reference, with no secret value:

```toml
[identity]
credential = { kind = "file", path = "/private/sk/state/personas/machine-world/oidc.json" }

[login]
issuer = "https://identity.example.com"
client_id = "machine-application"
audience = "environment-audience"
grant_type = "client_credentials"
client_secret = { kind = "file", path = "/private/machine-secret" }
# Or: client_secret = { kind = "env_var", name = "MACHINE_CLIENT_SECRET" }
```

Later `sk login --profile machine-world` uses those settings. Client credentials
cannot be combined with seed import or browser flags. Existing identity
replacement still requires `--force`. A refused secret reports a redacted
error and preserves the previous token and profile; check the binding or
rotate the secret. Logout removes managed tokens, leaving the secret source
and profile settings in place.

No refresh token is required or saved for this flow. When a command resolves
the credential within 60 seconds of expiry, sk requests a new access token
under the same profile lock. It re-reads the secret reference each time, so
rotation does not require editing the token store. Status inspection does not
renew tokens. No timer renews idle credentials, and existing world connections
are not automatically reconnected. A machine's identity follows its issuer and
subject, which must match the configured application client ID; rotating its
secret leaves that identity unchanged. World admission and grants still apply.

### Separate world and API audiences

`--audience` (profile `login.audience`) is the expected `aud` claim. Optional
`--resource` (profile `login.resource`) is the OAuth resource sent to the token
endpoint. With no resource, the machine grant omits the `resource` field and
validates the returned token against the explicit audience. These two settings
are separate because a provider may issue an environment audience rather than
the requested world URL.

Use a separate profile, for example `machine-api`, with its own audience,
optional resource and token file when an API requires another audience. Both
profiles may refer to the same secret source. Never reuse a world token for an
API merely because the issuer matches. This patch does not prove which API
resource the hosted provider accepts, whether that resource changes `aud`, or
whether a token exchange will be necessary. It implements neither multiple
resources in one grant nor token exchange. Configure a second profile only
when the administrator has established that audience/resource contract.

When deriving a world profile from a machine login, pass the world URL
explicitly, because its audience may be an opaque identifier:

```sh
sk --profile machine-world world add example-world \
  --profile machine-session --url https://world.example.com
```

## Two accounts and explicit profile selection

Use separate login profiles for an owner account and a player account on the
same host. A profile name is a local label: naming it `player-login` does not
select a different browser account or grant a PLAYER role. These examples use
public placeholders. Replace `example-world` and `https://world.example.com`
with the database and URL supplied by the operator. They assume an existing
world; they do not create an account, world, role or seat.

Sign in to each account and inspect the safe JSON login result locally:

```sh
sk --format json login --profile owner-login
sk --format json login --profile player-login --no-browser
```

The provider may reuse the account already signed in to your browser. For the
second login, open the printed verification or authorization URL in a separate
browser profile or private window, and select the intended player account.
`--no-browser` only suppresses automatic browser launch; it does not select an
account or clear cookies. Check the provider's account choice before approving.
Keep device codes and authorization URLs private.

Compare the returned `issuer` and `subject` pairs locally. With the same issuer,
two accounts must have different subjects. Stop if both logins identify the
owner: use the intended browser account and repeat login for `player-login`.
Changing a stored issuer/subject is refused without explicit approval; see
[deliberate identity replacement](#deliberate-identity-replacement). These labels
are decoded from the token; the world verifies the token on connection and
supplies its own hex identity. Do not copy tokens or identity output into reports.

List all local profiles, including login-only profiles, then add two world
profiles backed by the two logins:

```sh
sk config get-contexts
sk --profile owner-login world add example-world --profile owner-world --url https://world.example.com
sk --profile player-login world add example-world --profile player-world --url https://world.example.com
sk config get-contexts
sk world list
```

The two `--profile` positions have different meanings around `world add`:

| Position | Meaning |
| --- | --- |
| Before `world` | Select the source login profile; omitted means `default`. |
| After `world add <database>` | Name the destination world profile; omitted means the database name. |

Use distinct destination names for two accounts in the same database. Adding
again to the same URL/database can replace that destination's credential
reference with the selected login's reference. A different URL/database is
refused. `world add` saves a connection profile; it grants no world permissions.
The destination shares the source login's managed credential file, rather than
receiving a separate copy or a separate login lifetime.

`config get-contexts` includes login profiles with empty world settings.
`world list` tries every profile: login-only profiles may appear unreachable
because they have no URL/database. For connected profiles, check `reachable`
and the world-reported `role` (`owner`, `publisher` or `neither`); world admin authority
is reported for owner or publisher. Expect owner authority on `owner-world` and
`neither` on a player account without administrative grants. A zero exit status
alone proves neither connectivity nor permission: `world add` can save an
unreachable profile and `world list` can report unreachable entries successfully.
If the supposed player has owner/publisher authority, stop and check the account
choice and actual world grants before testing player behavior. `neither` does
not establish a playable seat; use [persona setup](https://sdk.docs.spellkave.com/docs/cli/create-persona) and
[seat guidance](../guides/player-and-npc/persona-routes.md) for the authorized
body and seat flow.

For subsequent calls put the selected world profile before the command:

```sh
sk --profile owner-world config view
sk --profile player-world config view
sk --profile player-world seat held
```

Keep selecting explicitly when switching accounts. Shared login credentials
renew authentication; PLAYER's remembered last-used profile is a separate local
selection convenience. A successful explicit PLAYER selection updates that
pointer. Without `--profile`, a complete environment connection wins before
the remembered profile; AUTHOR uses explicit profile, environment, then current
context and never that PLAYER pointer. A profile role label or an `--actor`
override grants no additional authority.

### Login expiry and renewal

Inspect login status on the source login profile:

```sh
sk --profile owner-login config view
sk --profile player-login config view
```

`login.signed_in` means managed tokens are stored. `login.expires_at` and
`login.expired` describe the access token, not the remaining refresh-grant
lifetime. Login status itself does not renew tokens. A login-only profile can
show a missing-world-settings error alongside valid login status. A derived
world profile points at the source's credential file; its `login.signed_in`
is not a reliable status check for that source login.

When the selected profile's credential cannot be read, `config view` still
shows that profile's `url`, `db` and `profile`, with `credential:
"unavailable"` and the reason in `credential_error`. `error` stays set with
the same text as before; test `credential == "unavailable"` for the new way.
Use it to check which world a profile names before you fix its credential.

CLI, MCP and Pi Node hosts refresh on demand when at most 60 seconds of access
token validity remain. A short access-token lifetime does not mean you must
log in every few minutes. The next credential-using call, including live
queries and `world list`, can renew after idle time while the provider accepts
the refresh grant. No keepalive is needed. The provider controls expiry and
revocation; sk does not promise a fixed login lifetime or extend it.

If renewal is refused because the grant expired or was revoked, sign in again
to the source login profile using the intended browser account:

```sh
sk login --profile player-login --no-browser
sk --profile player-login config view
sk --profile player-world seat held
```

Existing world profiles sharing that credential use the renewed file. Recheck
the returned identity and the world's permissions. Never print or edit the
managed credential file to diagnose expiry. Local logout removes the shared
credential and affects world profiles that reference it; it does not end the
provider's browser session.

### Deliberate identity replacement

Prefer another login profile for another account. If replacing an incorrectly
signed-in account is intentional, first check every world profile sharing its
credential. Then explicitly approve the identity replacement:

```sh
sk --format json login --profile player-login --no-browser --force
```

`--force` permits a changed issuer/subject and reports `replaced_identity`; it
does not select the browser account, grant permissions or bypass token
validation. Compare the new identity locally before using any dependent world
profile. Same-account re-login after expiry normally needs no `--force`.

## Install sk

Requires Node.js 24.22.1 or later in the Node 24 series.

### Default: install for your user

On Linux and macOS, install into your own npm prefix. No root access is needed,
and these commands do not change npm configuration:

```sh
npm install --global --prefix "$HOME/.local" @spellkave/cli@latest
export PATH="$HOME/.local/bin:$PATH"
sk --help
```

Add the `export PATH` line to your shell startup file (`~/.bashrc` for Bash or
`~/.zshrc` for Zsh) so new terminals can find `sk`. npm calls this a global
installation because the command is available outside a project; the explicit
prefix keeps all installed files under your home directory.

Use the same prefix to update:

```sh
npm install --global --prefix "$HOME/.local" @spellkave/cli@latest
sk --version
```

Run the update command when sk's daily [update notice](#update-notices) reports
a newer release.

### Alternative: mise

If you already use [mise](https://mise.jdx.dev/), let it manage Node and the CLI
in your user account instead of using the explicit npm prefix above. With mise
installed and activated in your shell:

```sh
mise use -g node@24.22.1 npm:@spellkave/cli@latest
mise upgrade npm:@spellkave/cli
```

The first command installs; the second updates the CLI. See the
[mise npm backend](https://mise.jdx.dev/dev-tools/backends/npm.html) and
[mise upgrade](https://mise.jdx.dev/cli/upgrade.html) references.

### Project installations and one-off runs

For a project, pin `@spellkave/cli` in its lockfile and configure a dependency
bot such as Dependabot or Renovate to propose updates. Commit the manifest and
lockfile, review updates, and invoke the project's CLI with `npm exec -- sk`:

```sh
npm install --save-exact @spellkave/cli
npm exec -- sk --help
```

For a one-off run, use `npx @spellkave/cli@latest --help`.

### npm install-script warnings

npm 11 can print `install-scripts` warnings about packages not yet covered by
`allowScripts`. This is a dependency lifecycle-script policy notice, not an sk
installation failure. In the tested npm 11.19.1 default install,
unreviewed scripts still ran and npm printed the warning afterward.
`--ignore-scripts` explicitly skips them; other npm versions or policies may
block them. Review npm's
[install-script policy](https://docs.npmjs.com/cli/v11/commands/npm-install/#allow-scripts)
for your npm version.

An isolated install of `@spellkave/cli@0.6.0` with Node 24.22.1 and npm 11.19.1
resolved these paths (`npm ls @google/genai esbuild protobufjs`):

| Package | Why it is installed | Install script |
| --- | --- | --- |
| `@google/genai` | CLI peer `@earendil-works/pi-agent-core` → `@earendil-works/pi-ai` → Google provider SDK | A no-op `preinstall` message. |
| `protobufjs` | `@google/genai` → Protocol Buffers support | A dependency version-scheme check; no code generation. |
| `esbuild` | CLI → `tsx` → TypeScript loader | Sets up and validates the platform executable. npm's optional platform package supplied it in the tested install. |

With all lifecycle scripts disabled using `--ignore-scripts`, the installed CLI
passed `sk --help`, offline manifest validation and a TypeScript plugin load on
Linux x64. These checks require no script approval. Keep optional dependencies
installed so esbuild has its platform executable. This does not verify every
provider, platform or live-world flow; dependency versions may differ in later
installs. No dependency is removed by this documentation change.

### If the install is refused

- **Minimum package age:** mise's npm backend and pnpm's minimumReleaseAge
  can hold back a release and its dependencies during their first days. Wait
  for the configured window to pass, then retry. To allow one reviewed version
  earlier, use [mise's command-scoped age override](https://mise.jdx.dev/security.html#per-tool-cutoffs-and-exclusions):
  `mise use -g --minimum-release-age 0s npm:@spellkave/cli@X.Y.Z`
  (replace `X.Y.Z` with that version).
  For pnpm, add the reviewed package and version (for example,
  `@spellkave/cli@X.Y.Z`) to the [minimumReleaseAgeExclude](https://pnpm.io/settings/dependency-resolution#minimumreleaseageexclude)
  list in `pnpm-workspace.yaml`. Add a separate entry for any dependency version
  named in the error. These exceptions affect the age gate only.

### Update notices

Installed packages check for updates at most once per 24 hours in the background,
with a short timeout. A later invocation can print a one-line notice on stderr,
at most once per 24 hours. Checks and notices require stderr to be a TTY and text
output; stdout TTY status does not matter. They are disabled for
`--format json|jsonl|toon` (including configured output formats), whenever `CI`
is set, and for development checkouts. Set `SPELLKAVE_NO_UPDATE_CHECK=1` to
opt out entirely. Network errors are silent and commands never wait for the
registry result.

For example, the notice reads:

```text
sk 0.4.0 is available (you have 0.3.0): update your project dependency or tool manager; or run npx @spellkave/cli@latest
```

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

For a new explicit persona, see [Create personas for an explicit world](https://sdk.docs.spellkave.com/docs/cli/create-persona).

## Sign in with an OIDC provider

No flags are needed to sign in to the hosted service with its public OAuth
client. No client secret is involved:

```sh
sk login
sk login --profile hosted
sk --profile hosted config view
sk logout --profile hosted
```

The defaults are issuer `https://faithful-century-17.authkit.app`, public client
ID "client_01M9NBEWJH5S2K199EMY2NFKMP" and audience
`https://world.spellkave.com`. Each explicit flag overrides the corresponding
profile `[login]` setting. Hosted defaults apply only when the effective issuer
exactly matches the hosted issuer (including when no issuer is supplied). For
another issuer, both client ID and audience must come from flags or `[login]`;
sk refuses incomplete settings before contacting the provider. To use another
issuer, pass its public client and resource explicitly:

```sh
sk login --profile alternate --issuer https://identity.example.com \
  --client-id <public-client-id> --audience https://world.example.com
```

For these exact hosted defaults, login and refresh also accept the WorkOS environment
audience "client_01M0CQH3F54VM7SK19JP97N2DP": device authorization issues that
audience even when the world resource is requested. This exception requires the
token's `client_id` to equal the pinned CLI client "client_01M9NBEWJH5S2K199EMY2NFKMP";
a missing or different client is refused. Custom login settings do not inherit it.

Both device authorization and browser PKCE request `openid profile email
offline_access`. The offline_access scope requests the refresh token used for
renewing sign-in. The audience is sent as RFC 8707 `resource` on authorization,
token and refresh requests.
A rejection fails visibly; sk never retries without the resource. The SDK has
no cheap world trust-metadata discovery endpoint, so it does not infer a trusted
issuer or audience from a world.

`--profile` defaults to `default` for login/logout. `--no-browser` prints the
instructions without launching a browser. Discovery uses
`<issuer>/.well-known/openid-configuration`. If metadata advertises a device
endpoint, sk prints the verification URL and user code and polls according to
RFC 8628. Otherwise it prints an authorization URL and listens on an ephemeral
`127.0.0.1` port, using state and PKCE S256. The redirect URI is exactly
`http://127.0.0.1:<port>/`; register a native loopback redirect with the provider
if using that fallback. Other paths, including `/callback` and `/favicon.ico`,
return 404 without ending login. Discovery must return an exactly matching
issuer. HTTP is accepted only for
`127.0.0.1` development providers; other OIDC URLs require HTTPS.

Login creates an identity-only profile with no role or body. On an existing
OIDC profile it preserves the connection, role/body labels, defaults and TOML
file mode. Comments are not preserved. Login refuses an existing non-OIDC
credential (including environment, file and inline references); choose another
`--profile` instead. Profiles explicitly configured for OIDC may receive their
first managed credential. Implicit SpacetimeDB-login profiles are refused too. A fresh profile has no world
connection: add `[connection]` `url` and `db` to its TOML before running connected
commands. Missing world settings produce an error naming `connection.url` and
`connection.db`. Login itself does not grant authority or provision a seat; use
the existing persona and world claim flows for those steps.

```toml
[login]
issuer = "https://faithful-century-17.authkit.app"
client_id = "client_01M9NBEWJH5S2K199EMY2NFKMP"
audience = "https://world.spellkave.com"

[identity.credential]
kind = "file"
path = "/absolute/private/state/personas/hosted/oidc.json"
```

### Machine personas

Machine personas use ordinary identity-provider users; creating or obtaining
those users is an operator task. Give each persona its own private
`SPELLKAVE_HOME`. Approve a grant once with `sk login --no-browser`, opening the
device verification URL in a private browser window as that machine user, or
import a refresh-token seed without a browser:

```sh
sk login --profile machine --seed-file /private/machine-seed.json
# Or pipe the seed from a private file or secret store:
sk login --profile machine --seed-file - < /private/machine-seed.json
```

Seed JSON contains `issuer`, `client_id`, `refresh_token` and optional `resource`
(the audience). Keep the seed file private (`chmod 600`); group/other-readable
files are refused on POSIX. Pass only the file path in arguments. Token values
are never accepted as flags or environment variables. Seed input errors are
redacted. No browser, device flow or interactive prompt runs during import. Stdin must
finish within 30 seconds; FIFOs and devices are refused without blocking.

The seed supplies missing profile settings. An omitted resource must come from
the profile's audience or `--audience`. Conflicts with existing issuer, client
ID or audience settings, or explicit flags, are refused before spending the
seed. A change of signed-in issuer/subject is refused unless `--force` is
supplied. Forced replacement reports the old issuer and subject in text and
JSON `replaced_identity`. Discovery checks the exact issuer, and one refresh grant runs under the
profile lock. Both browser and seed login first recover an existing matching
refresh rotation under that lock; an unrecovered refresh is retained and login
refuses to overwrite it. An unfinished login is instead discarded with a notice
when the next explicit login starts. That command starts a new flow and requires
fresh `--force` consent for any identity change. The rotated credential uses the same private journal and mode
0600 as browser login. Existing non-OIDC credentials are still refused.

A successful import consumes the seed's refresh token. Text output says so;
JSON login output additionally contains `seed_consumed: true`. sk never edits
or deletes the input file. Use one seed per persona home; to re-seed, approve a
new grant. If a grant was consumed but credential validation or profile writing
fails, the error says a new grant is needed. Provider `invalid_grant` leaves an
existing working credential untouched. Cancellation or timeout after sending
the token request reports that the seed may be spent in text and the JSON
error message. Run `sk login` again with a fresh grant, or `sk logout` to discard
stored tokens. A cancelled login is never completed by background refresh, and
its force consent is never stored. Profile settings are written only after
validation and credential installation succeed.

Never share one persona home between parallel processes representing different
personas. Hosted access tokens may last only five minutes; the shared host
credential resolver silently refreshes and rotates them for CLI, MCP and Pi.
Login alone grants no world role or seat.

Access-token expiry is different from ending the login grant. After a day or
more without running a command, the next credential-using command refreshes on
demand while the provider still accepts the stored refresh token. A login
profile and a world profile created from it share that managed credential;
direct live queries and world listing renew the same file. No periodic
keepalive is required, and sk does not extend the provider's token lifetimes.
If the refresh grant has expired or been revoked, sign in again with
`sk login --profile <login-profile>`.

The profile is `config/profiles/<name>.toml` under `SPELLKAVE_HOME` (or the
XDG Spellkave configuration directory). Tokens are in the managed private
`state/personas/<name>/oidc.json` under `SPELLKAVE_HOME` (or the XDG Spellkave
state directory). The validated JSON credential contains
`format: "spellkave-oidc-v1"`, `issuer`, `client_id`, `resource`, `access_token`,
`refresh_token` and `expires_at` (Unix milliseconds). The managed format is
identified by its leading format field; it is not a bare bearer-token file.
Keep its serialization managed by sk. Tokens never go into the profile TOML
or command output.

Private files use mode 0600 and new directories 0700. Every successful token
response is immediately saved to a separate private `oidc.pending.json` journal,
before checking expiry, audience or identity. Only successful validation
replaces `oidc.json`; a failed re-login leaves its working credential intact.
The journal includes `pending_response` and a `source` of `login` or `refresh`.
Only refresh journals include the previous credential they replace. Journals
are removed after installation or failed login validation.
Pending-only credentials are signed out with no expiry; an existing working
credential keeps its actual signed-in state and expiry.

A later resolver can finish only a matching `refresh` rotation interrupted
after persistence, with the usual identity continuity check and without
consuming another refresh token. It ignores `login` journals, keeps the current
installed identity and refreshes that credential normally when necessary.
A login-only journal cannot establish a profile through a credential resolver. A deterministically failing pending
refresh grant blocks re-login on that profile too. Use another profile, or
explicitly log out (deleting its stored tokens) before signing in again. Recovery checks
that a refresh journal belongs to the current credential; stale refresh journals
are discarded so normal refresh can proceed. Login journals (including older
unmarked journals) are discarded with a notice by the next explicit login. A network failure before
the successful response is received can still require sign-in again.

Writes use exclusive temporary files, flush the file, rename it and flush the
parent directory where supported. The next write removes temporary files of
dead local writers, plus unidentified temporary files older than 30 minutes.
Login holds no lock while waiting for browser authorization;
it uses short locks to prepare the journal and perform the final private write
and profile update. Logout and refresh
use the same lock. Locks record PID, hostname, creation time and a random owner
token; unlock checks ownership. Dead local writers and locks older than 30
minutes can be recovered automatically. Waiters allow 35 seconds, longer than the 30-second refresh-holder budget;
manual lock deletion is not required. Only the refresh worker installs SIGTERM cleanup to release its own lock.
In-process holders leave host shutdown handling unchanged and rely on stale-PID
recovery if the host exits.

CLI, MCP and Pi Node hosts refresh when at most 60 seconds remain. Valid tokens
use a lock-free fast path; refresh re-reads the credential after taking the lock
so another process's successful rotation is reused. MCP startup/reconnect, Pi
launch and Node connection controllers use asynchronous refresh. The
synchronous compatibility resolver blocks its host event loop during refresh.
Its worker allows up to 35 seconds waiting for the lock and 30 seconds holding
it (10-second discovery and 15-second token-request timeouts), within a
65-second total budget below the 75-second subprocess fail-safe. No tokens
cross worker output streams. Packed SDKs ship a JavaScript worker in dist;
the bundled CLI ships its JavaScript worker beside sk.cjs. The source
compatibility worker uses Node's own type stripper without a new dependency.
The installed launcher also selects the emitted JavaScript worker when its
module loader adds a namespace query to a module URL.

Logout removes the managed `oidc.json` and `oidc.pending.json` token files and keeps the profile, connection,
labels and public client settings. It is local logout; it does not revoke the
provider's browser session. `sk --profile hosted config view` includes
`login.signed_in`, `login.expires_at`, and, for stored tokens, `login.expired`,
without secrets. `signed_in` means tokens are stored, not a world grant.

Commands print text by default. `--format json` emits a result record with
`kind`, `profile`, `signed_in` and `expires_at`; successful login also includes
`issuer`, `subject` and `identity_source: "world_handshake"`. Browser instructions
go to stderr. Issuer and subject are decoded identity labels, not locally
verified JWT claims. They use the existing `iss|sub` identity helper. The world
verifies the original access token and supplies the hex BLAKE3 identity during
a later authenticated handshake.

### WorkOS compatibility checked

The [WorkOS CLI Auth guide](https://workos.com/docs/authkit/cli-auth) documents
RFC 8628 device authorization for public Connect clients without a client
secret, and refresh-token rotation. The
[Connect device endpoint reference](https://workos.com/docs/reference/workos-connect/cli-auth/authorize-device)
lists `client_id` and `scope`, but does **not** document `resource` there.
[Connect token claims](https://workos.com/docs/authkit/connect/token-claims)
describes resource-based audiences for user tokens, including device grants.
Support for explicitly requesting `resource` on the device endpoint remains an
assumption to verify with the configured provider. No production sign-in was
performed; the tests use an offline local fake provider.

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
[environment reference](https://sdk.docs.spellkave.com/docs/reference/cli/commands#environment).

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
See the [plugin contract version rules](https://github.com/b4mad-technologies/sk-sdk/blob/main/packages/spellkave-cli-plugin/README.md#plugin-contract-versions).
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

Use the [plugin API](https://sdk.docs.spellkave.com/docs/reference/cli-plugin/) to define groups and
typed verbs. The [command reference](https://sdk.docs.spellkave.com/docs/reference/cli/commands#plugins) describes
discovery; plugin flags depend on the active manifest.

## Hosted worlds and machines

Sign in once per environment using the world issuer, CLI client and world
audience. For a hosted person on test, use the test issuer and CLI client
with `--audience https://world.spellkave.com`. This applies to seed import too.
An environment client ID can appear on the initial device grant but fails
as a refresh resource. When AuthKit returns that initial audience, the CLI
refreshes for the world URL before installing the login. Sign in again with the world URL if refresh is refused.
The first API command silently requests the API origin as the
refresh grant's resource. Both access tokens share one rotating refresh
grant under the profile lock. A world-only token cannot authorize API calls.
The default API origin is `https://api.spellkave.com`. For test, add
`api_url = "https://api-test.spellkave.com"` under `[login]` in the selected
profile or pass `--api-url https://api-test.spellkave.com` after the verb.
The flag overrides the profile. Machine profiles can only use the production
and test origins. A person can select another trusted HTTPS origin by also
passing `--allow-custom-api` on that invocation.

```sh
sk --profile developer world list --hosted
sk --profile developer world create dev-garden-1 --owner <user-id> --server-version <vX.Y.Z>
sk --profile developer world show dev-garden-1
sk --profile admin world owner set dev-garden-1 --owner <user-id>
sk --profile admin world readers set dev-garden-1 --file readers.json --confirm <identity>
sk --profile admin world withdraw dev-garden-1 --confirm <identity>
sk --profile admin world restore dev-garden-1 --confirm <identity>
```

Ask for the installed server release tag. Omit the creation name for an
assigned name. A developer can create for their own subject and see their
own development worlds. The API checks roles, protected worlds and quota.
Use `--owner none --confirm <identity>` to clear ownership. When assigning
an owner, you can also pass `--confirm <identity>`. With either form of
confirmation, the CLI checks the current identity before each update and
sends it with the owner change. This requires a world API built from ops
0.15.5 or later. Older versions reject the extra field with HTTP 400
`invalid_request`. The CLI reports the refusal and does not retry.

The readers file holds the complete
JSON array of public reader scopes. Confirm the full lowercase database
identity from `world show`. After withdrawal and the retention period,
`sk world delete <name> --confirm <identity>` permanently deletes the world.
Restoring cancels withdrawal. Use `sk world list` for saved profiles and
`sk world list --hosted` for the API inventory. In JSON output, local
records carry `"kind": "world_list"` and hosted records carry
`"kind": "hosted_world_list"`.

Machine management requires administrative rights. For an authorized
machine, use `sk login --client-credentials --issuer <issuer> --client-id
<admin-client> --audience <environment-audience> --client-secret-file <path>`.
The API verifies the environment audience and administrator client together.

```sh
sk machine list
sk machine create publisher --secret-file ./publisher.private
sk machine secret add <application> --secret-file ./replacement.private
sk machine secret retire <application> <old-secret-id> --confirm <old-secret-id>
sk machine remove <application> --confirm <application>
```

Choose a new file in a private directory outside the checkout. The CLI
creates it with mode 0600. Update consumers before retiring the old secret.
Removal leaves world grants in place. Check and revoke them separately.

Writes accept `--request-id` with 32 lowercase hex digits. Save this ID
before critical writes or use the generated ID in the result. Retry an
uncertain write with the same ID and arguments. A replay cannot return
a secret again. Check `machine list` and add a replacement if needed.
HTTP 401 calls for signing in again. HTTP 403 means access was denied.
The CLI retries HTTP 429 twice with backoff and the same request ID.

An administrator reads what the World API recorded:

```sh
sk audit list
sk audit list --before <id>
sk audit notices
```

`audit list` prints the journal: every write and the newest refusals.
`audit notices` prints the notices that the API recorded for withdrawals
and deletions. When the delivery state in its result is "not_configured",
no mail is sent and the rows stay pending. Each call reads one page of at
most 100 rows, newest first. Pass the lowest row ID of a full page as
`--before` to read the next one. The API refuses anyone who is not an
administrator with HTTP 403.

A journal row also holds the client address of the caller. That is
personal data, so the CLI leaves it out, in text and in JSON output, and
says so. Pass `--show-addresses` only when you need the addresses, and do
not paste them into reports or issue trackers.
