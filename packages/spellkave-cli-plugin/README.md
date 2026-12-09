# @spellkave/cli-plugin

Define command groups that the CLI can load from another workspace.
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

[Generated reference](https://github.com/b4mad-technologies/sk-sdk/blob/main/docs/reference/cli-plugin.md) · [CLI guide](https://github.com/b4mad-technologies/sk-sdk/blob/main/docs/cli/commands.md)
