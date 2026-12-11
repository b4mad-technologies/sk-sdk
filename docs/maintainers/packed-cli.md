# Consume packed CLI and player MCP programs

The public release set includes `@spellkave/cli` and `@spellkave/player-mcp`.
After their first registry release, install them with:

```sh
npm install @spellkave/cli @spellkave/player-mcp
npm exec -- sk --help
npm exec -- spellkave-player-mcp --help
```

Run `sk --version` (or `sk version`) to identify the installed CLI. The default
JSON includes `cli.version`, `cli.commit` (the packed source revision),
`docs.revision` (the served corpus identity), the pinned `bindings.version`,
and loaded `plugins`. Use `sk --format human version` for a text summary.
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

## Register a sibling plugin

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
The contract package and other runtime dependencies, such as typebox, must
be installed in the sibling. Set the manifest override when invoking the
installed bin; otherwise the CLI reads its own manifest:

```sh
SPELLKAVE_PLUGIN_MANIFEST="$PWD/package.json" npm exec -- sk example hello --name world
```

The plugin runs in process without a separate build, including type annotations
and extensionless imports of sibling TypeScript modules. Plain JavaScript
plugins are also supported. The loader transpiles TypeScript; run the sibling's
own typecheck separately.

## Pack and publish boundaries

[sdkNpmPublishPackages](../../scripts/lib/sdk-npm-packages.mjs) is the single
ordered list for packing, isolated install checks, bootstrap setup and the
release workflow. It contains twelve libraries plus `cli` and `player-mcp`.
Every packed manifest has public npm publish configuration and versioned
workspace dependencies. No workspace or file dependency specifiers are shipped.
The bootstrap script pairs names with tarballs in this same order; the workflow
publishes the tested pack output as its matrix. Packing itself publishes nothing.
