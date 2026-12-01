# Render a world manifest

For world authors working in TypeScript. Use this guide to turn content into a
manifest, the TOML document that describes rows to load into a Spellkave world.
Start with a bundle ID. A bundle groups content that you want to load together.

1. Give the bundle a header. The example creates an empty workshop bundle.
2. Render it to TOML and save the output as a manifest file.
3. Add rows using a pattern from the [authoring corpus](../../../packages/spellkave-world-author/docs/index.md).
   Follow [Seed a world](../run-and-test/seed.md) to load it into a test world.

```ts
import { renderManifest } from "@spellkave/world-author";

const toml = renderManifest({
  header: {
    bundleId: "workshop",
    displayName: "Workshop",
    description: "A starting bundle for the workshop.",

    author: "Example author",
    version: "1.0.0",
    dependsOn: [],
  },
});
console.log(toml);
```

Rendering serializes your content. Use the authoring validator to check it
before attempting to load it. See the [world author reference](../../reference/world-author.md)
for bundle loading and manifest types.
