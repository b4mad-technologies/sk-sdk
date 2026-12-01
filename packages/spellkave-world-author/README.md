# @spellkave/world-author

For world authors working in TypeScript. Render bundle content as a TOML world manifest.

```sh
npm install @spellkave/world-author
```

```ts
import { renderManifest } from "@spellkave/world-author";

console.log(renderManifest({
  header: {
    bundleId: "workshop",
    displayName: "Workshop",
    description: "A starting bundle for the workshop.",

    author: "Example author",
    version: "1.0.0",
    dependsOn: [],
  },
}));
```

[Generated reference](../../docs/reference/world-author.md) · [Guide](../../docs/guides/write-worlds/world-author.md)
