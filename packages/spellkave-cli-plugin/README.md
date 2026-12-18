# @spellkave/cli-plugin

Define command groups that the CLI can load from another workspace.
Published plugins must declare shared SDK packages as peer dependencies with a
compatible minor range, for example `>=0.9.0 <0.10.0`, rather than exact pins or
regular dependencies. The host and plugin need one runtime copy for constructor
identity and contract checks. See the
[plugin dependency contract](../../docs/cli-plugin/index.md) for the manifest,
pre-1.0 patch compatibility promise, and npm bundling trap.

This example declares an empty group to populate with verbs:

```ts
import { defineGroup, definePlugin } from "@spellkave/cli-plugin";

export default definePlugin({
  package: "example-commands",
  root: defineGroup({
    name: "example",
    description: "Example command group",
    children: [],
  }),
});
```

## Plugin contract versions

`definePlugin` stamps the exported value with `contractVersion`, using this
SDK's `PLUGIN_CONTRACT_VERSION`. This integer revision is independent of the
npm package version. Keep the stamp supplied by the SDK you built against.

**Bump `PLUGIN_CONTRACT_VERSION` for every breaking descriptor or operation
change**, including changes to required fields, operation invocation or host
expectations. Additive changes that preserve existing plugins keep the revision.
Rebuild plugins with the matching SDK after a bump; do not just edit the stamp
on an incompatible descriptor.

`sk plugin list` reports each plugin’s contract version, the CLI’s contract
version, and a warning for mismatched or unstamped plugins in both record and
human output.
A stamped mismatch refuses the plugin's commands (and group help) before
validating its descriptor, with both versions in the error. Other plugins and
core commands remain available. A missing stamp identifies an older plugin:
the CLI warns on stderr when its command runs and still attempts normal
validation and execution. Rebuild that plugin with the current SDK to stamp it.

[Generated reference](https://github.com/b4mad-technologies/sk-sdk/blob/main/docs/reference/cli-plugin.md) · [CLI guide](https://github.com/b4mad-technologies/sk-sdk/blob/main/docs/cli/commands.md)
