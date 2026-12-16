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

`sk world add <database> [--profile <name>]`, `sk world list`, and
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

Keep the installation's other plugin entries. Then use `sk help node`,
`sk node start <name>`, `sk node publish <name>`, `sk node status <name>`,
and `sk node stop <name>`. Older world-node releases still claim `sk world` and
are refused with upgrade instructions. Profile management and reset are CLI
management operations; they are not advertised as MCP or Pi agent tools.

## Pack and publish boundaries

[sdkNpmPublishPackages](../../scripts/lib/sdk-npm-packages.mjs) is the single
ordered list for packing, isolated install checks, bootstrap setup and the
release workflow. It contains twelve libraries plus `cli` and `player-mcp`.
Every packed manifest has public npm publish configuration and versioned
workspace dependencies. No workspace or file dependency specifiers are shipped.
The bootstrap script pairs names with tarballs in this same order; the workflow
publishes the tested pack output as its matrix. Packing itself publishes nothing.
