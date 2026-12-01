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

## Bundle loading

`loadBundleChainDetailed({ rootManifestPath, resolveDependency })` loads an
explicitly named root and its dependency closure. It returns the familiar merged
row projection in `manifest` plus dependency-before-dependent `sources`; each
source preserves its absolute root path, declared bundle IDs, root
`schema_version`, `[metadata]`, and direct include paths. Its `fragments`
envelope retains each direct include's path, resolved path, and local
`[metadata]` tree in declaration order; the merged `manifest` remains a
row-only projection, so include metadata never becomes a second root. Direct
includes do not nest. `resolveDependency`
maps an authored dependency ID to its root TOML path. The legacy
`loadBundleChain(dir, fixturesRoot)` remains available for sibling
`<fixturesRoot>/<bundleId>/manifest.toml` layouts and returns only the merged
manifest.

## Metadata values

`[metadata]` is an open JSON-compatible tree: strings, booleans, finite
numbers within JavaScript's safe integer range, arrays, and nested tables are
preserved through TOML → WASM JSON → TOML. TOML datetimes, `nan`/`inf`, JSON
`null`, and numbers outside ±9,007,199,254,740,991 are rejected rather than
silently changed.

Existing validator-control keys (`profile`, `entity_ids`, `fk_refs`, and their
related legacy CSV keys) remain strings. Supplying a structured value for one
is a fatal validation error; use a distinct open metadata key for new data.
