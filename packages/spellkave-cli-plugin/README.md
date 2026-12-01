# @spellkave/cli-plugin

For SDK integrators on the Spellkave team and in sibling repositories. Define command groups that the CLI can load from another workspace.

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

[Generated reference](../../docs/reference/cli-plugin.md) · [Guide](../../docs/guides/run-and-test/cli.md)
