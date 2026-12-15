---
title: "CLI plugin dependency contract"
summary: "Share the host SDK through peer dependencies when publishing a CLI plugin."
kind: guide
audience: [developer]
quality: unverified
tags: [cli, packaging]
---

# CLI plugin dependency contract

External CLI plugins run inside the host CLI process. Declare every SDK package
the plugin imports as a `peerDependencies` entry covering the compatible minor
series. Never use exact SDK pins, regular `dependencies`, or bundled SDK copies
in a published plugin:

```json config
{
  "peerDependencies": {
    "@spellkave/cli-plugin": ">=0.7.0 <0.8.0",
    "@spellkave/tool-contracts": ">=0.7.0 <0.8.0"
  },
  "devDependencies": {
    "@spellkave/cli-plugin": "0.7.0",
    "@spellkave/tool-contracts": "0.7.0"
  }
}
```

Development dependencies can pin the oldest supported SDK for building and
testing; they are not installed with the published plugin. Use the same peer
policy for other shared SDK packages the plugin imports. Ordinary dependencies
remain appropriate for unrelated libraries owned by the plugin. Do not bundle
SDK code into the emitted JavaScript either: keep SDK imports external to your
bundler.

## One SDK copy in the process

Install the CLI and plugin into the same npm project or installation prefix,
with a host SDK version satisfying the plugin's peers. The plugin and host must
resolve shared SDK imports to the same module instances. Separate copies have
different constructor identities: an error created by one copy can fail an
`instanceof` check in another. Shared runtime values and contract checks also
need consistent SDK definitions. Matching package versions alone do not prove
module identity when packages are installed in different directories.

For the pre-1.0 SDK, patch releases preserve public CLI plugin descriptors,
operation APIs and their runtime expectations within a minor series. A plugin
using the 0.7.0 API can therefore run on a 0.7.1 host with `>=0.7.0 <0.8.0` peers.
If the plugin uses an API added in 0.7.1, raise the lower bound to 0.7.1. Test
against that lower bound and the latest supported patch. Before 1.0, a new minor
series can break plugin compatibility; test and update the peer range before
opting in.

`PLUGIN_CONTRACT_VERSION` is an independent integer revision stamped by
`definePlugin`. Breaking descriptor or operation changes require a revision
bump and a new compatible SDK series; additive changes keep the revision.
Keep the SDK-generated stamp. Editing it cannot make an incompatible plugin
compatible. See the [package API and version rules](../../packages/spellkave-cli-plugin/README.md#plugin-contract-versions)
and [generated API reference](../reference/cli-plugin/index.md).

## The npm bundling trap

Exact regular SDK dependencies can also fail before any contract check. With a
plugin that bundles another package whose SDK requirements are peers, npm can
mark the plugin's exact SDK dependencies `inBundle: true` even though its tarball
contains only the explicitly bundled package. If CLI 0.7.1 is already installed
and the plugin requires SDK 0.7.0, npm nests those dependencies under the plugin
but skips fetching them as they are marked bundled. The resulting directories
are empty, including the missing `package.json` and export map.

The plugin then fails to import `@spellkave/tool-contracts/operation`, and even
`sk --version` can exit 1 during plugin discovery. Node may suggest
`dist/operation.js`; this is not evidence that the published SDK export map is
wrong. Installing equal versions can deduplicate to a populated host copy and
hide the packaging problem. Installing both packages together can also choose
a different hoisting layout and hide it.

Move shared SDK requirements to peer ranges, rebuild and repack the plugin,
then verify a clean install with the CLI installed first. Do not work around the
failure with private `dist/` imports or extra nested SDK copies. Inspect both
`npm pack --dry-run --json` and the installed dependency tree; a lockfile entry
alone does not prove that the package files exist.

## Verify the published shape

Test a tarball rather than a source symlink. In a scratch prefix with temporary
HOME, XDG and `SPELLKAVE_HOME` directories, install a supported CLI version
first, then the plugin tarball. Register its package name in `sk.plugins` and
set `SPELLKAVE_PLUGIN_MANIFEST` to that manifest, as shown in the
[packed CLI guide](../maintainers/packed-cli.md#register-a-sibling-plugin).
Run `sk --version` and a plugin command without starting a world. Repeat with
the oldest and latest supported patch versions and assert that host and plugin
resolve shared SDK imports to identical runtime exports in one process.

The packed SDK consumer check also packs a fake plugin with peer ranges,
installs it offline beside the packed CLI, and checks runtime identity during
plugin loading. It reuses the already installed SDK; it does not add a live or
network-dependent suite.
