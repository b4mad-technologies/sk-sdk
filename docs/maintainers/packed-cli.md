---
title: "Consume packed CLI and player MCP programs"
summary: "Install and verify packed CLI and player MCP program candidates."
kind: guide
audience: [maintainer]
quality: unverified
tags: [packaging]
---

# Consume packed CLI and player MCP programs

The public release set includes `@spellkave/cli` and `@spellkave/player-mcp`.
For regular use on Linux and macOS, install released programs for your user
without root access:

```sh
npm install --global --prefix "$HOME/.local" @spellkave/cli@latest @spellkave/player-mcp@latest
export PATH="$HOME/.local/bin:$PATH"
sk --help
spellkave-player-mcp --help
```

Add the PATH line to `~/.bashrc` (Bash) or `~/.zshrc` (Zsh); repeat the same
install command to update.
Requires Node.js 24.22.1 or later in the Node 24 series. See
[Install sk](../cli/configure.md#install-sk) for the mise alternative,
project installs pinned in a lockfile, and
[npm install-script warnings](../cli/configure.md#npm-install-script-warnings).
`npx @spellkave/cli@latest` also runs the latest release. Launchers pointing
at an SDK checkout are for SDK development only; they do not follow npm releases.

Installed text-mode CLI runs check for updates at most once per 24 hours without
waiting for a registry result. A later run may print a one-line notice on stderr,
also at most once per 24 hours. Checks and notices require a TTY on stderr and
are disabled in CI, for JSON/JSONL/TOON output and development checkouts.
Set `SPELLKAVE_NO_UPDATE_CHECK=1` to disable them. The cache respects
`SPELLKAVE_HOME` and XDG state overrides; see [Install sk](../cli/configure.md#install-sk)
for paths and registry selection.

Run `sk --version` (or `sk version`) to identify the installed CLI. It prints
text by default. `sk version --format json` includes `cli.version`,
`cli.commit` (the packed source revision), `docs.revision` (the served corpus
identity), the pinned `bindings.version`, and loaded `plugins`.
Packed manifests carry their build revision in the gitHead manifest field; checkout runs use Git
metadata when no packed revision is present.

Local tarballs let consumers test the same packages before a release. Nothing is
published by these commands. Run them in an SDK checkout with Node 24 and
pnpm 11.13.1 after installing its locked dependencies:

```sh
pnpm install --frozen-lockfile
pnpm build
node scripts/pack-sdk-npm.mjs 0.0.0-ci /tmp/sk-sdk-tarballs
node scripts/check-packed-sdk-npm.mjs /tmp/sk-sdk-tarballs
```

Use a fresh output directory for each version. The packer stages compiled ESM,
declarations and package assets. The installed `sk` launcher uses the same
tsx loading as the checkout launcher, targeting emitted CLI JavaScript
while supporting external TypeScript plugin sources. No source manifest or
version is changed by packing.
`sk authoring prepare` remains a checkout-only maintainer command; installed
packages already contain the generated authoring corpus.

In the sibling checkout, add the tarballs together so npm can resolve all
not-yet-published workspace dependencies at the same version:

```sh
npm install --save /tmp/sk-sdk-tarballs/*.tgz
npm exec -- sk --help
```

This records `file:` dependencies in the sibling's `package.json`, including:

```json
{
  "dependencies": {
    "@spellkave/cli": "file:/tmp/sk-sdk-tarballs/spellkave-cli-0.0.0-ci.tgz",
    "@spellkave/cli-plugin": "file:/tmp/sk-sdk-tarballs/spellkave-cli-plugin-0.0.0-ci.tgz"
  }
}
```

The other packed dependencies must remain available too. Keep the tarballs at
the recorded paths, or copy them into the sibling checkout and use relative
`file:./vendor/...tgz` paths. Do not copy SDK workspace source directories.
This bridge is temporary; replace the file dependencies with released versions
when those are available.

Public third-party dependencies still come from npm. After their metadata and
archives have been cached, `npm install --offline --save /tmp/sk-sdk-tarballs/*.tgz`
can install without fetching. An empty cache cannot do this. The consumer check
first warms that cache through isolated registry installs, then installs the
entire publish set from tarballs into a second temporary
project with `--offline`. It runs all three player MCP bins with `--help`,
loads their runtime imports without starting a gateway or connecting to a world,
and runs the installed `sk --help` and validates a
minimal manifest through the installed bin, without a world or a server. It
also invokes sibling JavaScript and unbuilt TypeScript plugins outside
node_modules, including a TypeScript helper imported without its extension.
An additional offline check packs a fake plugin with SDK peer ranges, installs
it beside the already installed CLI, and asserts host/plugin runtime identity
while loading it. This reuses the consumer install without registry access.
Both tarball and `--published VERSION` verification use a temporary npm cache,
with empty npm configuration files and no caller npm credentials. The plugin
check keeps its own clean home and reuses that warmed cache: npm still needs
cached registry metadata when validating the installed host's dependencies.
Registry dependencies are saved at their exact installed versions so later
offline checks keep the requested release. Plugin peer ranges remain intact;
the checks do not use `--force` or `--legacy-peer-deps`.

## Register a sibling plugin

Published external plugins declare shared SDK packages as `peerDependencies`
with a compatible minor range, never exact SDK pins or regular dependencies:

```json config
{
  "peerDependencies": {
    "@spellkave/cli-plugin": ">=0.7.0 <0.8.0",
    "@spellkave/tool-contracts": ">=0.7.0 <0.8.0"
  }
}
```

Install the plugin beside a CLI whose SDK satisfies those peers. Pre-1.0 patch
releases within a minor series preserve the public plugin/operation contract; raise the
lower bound when using an API introduced in a later patch. Development-only SDK
pins are fine. Keep SDK packages out of `bundledDependencies` and external to
JavaScript bundles so the host and plugin use one runtime copy for `instanceof`
and contract checks. See the [plugin dependency contract](../cli-plugin/index.md).

In particular, bundling another package with SDK peers while pinning SDK regular
dependencies can make npm mark missing nested SDK copies `inBundle: true`.
With a different host patch version, npm can leave empty package directories
instead of fetching them. A missing `@spellkave/tool-contracts/operation` import
then reflects the absent nested package, even when the SDK tarball's export map
is correct. Equal versions or a different install order can hide this through
deduplication. Repack with SDK peer ranges and test the tarball after installing
the CLI first; do not bypass the export map with `dist/` imports.

In the sibling's own `package.json`, register a plugin directory relative to
that manifest and choose its root command group:

```json config
{
  "sk": {
    "plugins": [{ "package": "./tools/plugin", "group": "example" }]
  }
}
```

The `tools/plugin/package.json` entry can point directly at TypeScript:

```json config
{ "name": "example-plugin", "type": "module", "main": "./index.ts" }
```

Its default export uses the `@spellkave/cli-plugin` contract, with the plugin's
package field set to "./tools/plugin" and its root group name set to "example".
The host-provided SDK peers and other runtime dependencies, such as typebox,
must be resolvable from the sibling. A packaged plugin can use its npm package
name instead of `./tools/plugin` in both registration and its exported package
field. Set the manifest override when invoking the
installed bin; otherwise the CLI reads its own manifest:

```sh
SPELLKAVE_PLUGIN_MANIFEST="$PWD/package.json" npm exec -- sk example hello --name world
```

The plugin runs in process without a separate build, including type annotations
and extensionless imports of sibling TypeScript modules. Plain JavaScript
plugins are also supported. The loader transpiles TypeScript; run the sibling's
own typecheck separately.

## Local nodes and the core world noun

`sk world add <database> [--profile <name>]`, `sk world list --local`, and
`sk world reset <profile> --confirm <database>` are core commands. Hosted users
sign in with `sk login` before adding the operator's exact database name. Add
uses the login audience as its hosted URL and shares its private credential file;
an existing profile pointing elsewhere is refused. Reset works on local and
hosted worlds, requires world admin authority, and reports the previous and new
reset counters plus the last reset time. Existing connections remain open;
clients must re-seat after content is loaded again.

Local lifecycle commands require external `@spellkave/world-node` >= 4.3.0,
registered under root group `node` in the installation's plugin manifest:

```json config
{ "sk": { "plugins": [{ "package": "@spellkave/world-node", "group": "node" }] } }
```

Keep the installation's other plugin entries. Older versions that claim
`sk world` are refused. For a development installation with the plugin
and its server prerequisites available, select the manifest in the
project where you will run the workshop.

```sh
sk config set --project plugins.manifest /absolute/path/to/package.json
sk plugin list
sk help node
sk node start <world-name>
sk node publish <world-name>
sk node status <world-name>
```

Use a new name. The first start waits for an HTTP ping. Wait for publish
to finish and status to report ready before authoring. If publish reports
a connection error, wait until status reports ready before retrying.
Use **Profile → Name** from the publish output as the author profile.
Keep the same configuration and world root. When finished, stop only
the node you created.

```sh
sk node stop <world-name>
```

## Pack and publish boundaries

[sdkNpmPublishPackages](../../scripts/lib/sdk-npm-packages.mjs) is the single
ordered list for packing, isolated install checks, bootstrap setup and the
release workflow. It contains twelve libraries plus `cli` and `player-mcp`.
Every packed manifest has public npm publish configuration and versioned
workspace dependencies. No workspace or file dependency specifiers are shipped.
The bootstrap script pairs names with tarballs in this same order; the workflow
publishes the tested pack output as its matrix. Packing itself publishes nothing.

## Manual DM orientation benchmark

After changing orientation or docs, run these two prompts in one fresh DM
session: `what can we do here?`, then `create a minimal place`. The manual
runner sends the second immediately after the first settles, avoiding an owner
pause across the model's five-minute cache TTL:

```sh
direnv exec . node --import tsx scripts/benchmark-dm-orientation.mjs --model anthropic/claude-opus-4-6 --output orientation.json
```

Prepare the checkout dependencies and run `pnpm prepare:corpus`. You need an
installed `sk` with the local world plugin already registered, pi **1.9 or later**
with RPC settled-run notifications and current context usage support, the plugin's
pinned SpacetimeDB on PATH, and its normal Rust/Cargo/Wasm build prerequisites.
Set `SPELLKAVE_PLUGIN_MANIFEST` to the **already registered** plugin manifest so
the isolated configuration can discover it; follow the
[CLI installation guide](#register-a-sibling-plugin)
and your world plugin's documentation to set up registration beforehand. Model
credentials must already be in the provider's environment variables. The runner
uses an empty pi agent directory, so it does not read or copy your saved model
authentication. It installs no tooling and never runs in CI.

To validate local tooling without pi or model credentials, run only the lifecycle
preflight. It starts, publishes, wipes, verifies zero places, and stops its own
world, then emits a separate preflight JSON result without calling a model:

```sh
direnv exec . node --import tsx scripts/benchmark-dm-orientation.mjs --preflight
```

Each invocation creates private temporary Spellkave config/state and pi agent
directories through `SPELLKAVE_HOME` and pi's agent directory setting. It redirects
XDG config, state and cache roots, and preserves XDG_DATA_HOME so SpacetimeDB
can locate its installed runtime. It starts a uniquely named world with
`--backend local`, publishes it, and wipes it through
`sk node wipe <name> --confirm <name>`. It uses that
world's managed publisher profile, owner mode, on-demand tools, and
`--sk-metrics`. It queries `place_node` before the prompts to confirm zero places,
and again afterwards to check whether a place is live. It then stops its node
through the plugin and removes its temporary files. It does not reuse any other
session's world. If stop fails, it retains the private state directory and
reports its location for operator recovery. Do not remove it before stopping
that node through the plugin with the same isolated home and world root.

The JSON goes to stdout, or to a new file with `--output`; the short table goes
to stderr. A result includes the repository commit and dirty status, pinned
bindings version, resolved model/provider, thinking level, pi version and UTC
date. Context tokens are pi's **current context estimate after the answer**,
including cached context, not cumulative billed tokens. Each question's tool
calls and result characters are separate from the previous question. Calls
include failed calls and the on-demand loader. Ordinary result character counts
come from the sizes-only metrics JSONL; the loader is outside that adapter, so
its matching `{content, details}` envelope is measured from RPC in memory.
Question boundaries and context snapshots are appended to that temporary JSONL.
Only aggregate numbers are retained; responses and tool contents are not saved.
Missing context usage or disagreement between RPC calls and metrics is an error.
A result flagged as compacted should be compared with care because context was
compacted during the session.

Targets are advisory: Q1 context <=20,000 tokens, Q2 <=30,000, and <=8 tool
calls per question. Exceeding them, or finding no live place, still exits zero
and is visible in the JSON/table. Setup, model, metrics or verification errors
exit nonzero. The approximate 2026-12-11 baseline was Q1 16k context / 1 call;
Q2 37.5k context / 21 calls / 77k result characters. That run used equivalent
German prompts, so treat it as orientation evidence, not an identical replay.
On command failure, the runner prints the CLI's structured error messages from
stdout; raw command arguments and stderr remain private.
Compare two saved results, including their provenance and live-place checks:

```sh
jq -s 'map({date, repoCommit, dirty, bindingsVersion, model, piVersion, compacted, questions, world})' old.json orientation.json
```

The offline reducer test uses a small hand-made sizes fixture only:

```sh
direnv exec . node --test scripts/__tests__/dm-orientation-result.test.mjs
```
