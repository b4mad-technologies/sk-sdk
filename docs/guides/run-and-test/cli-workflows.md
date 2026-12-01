# Installed CLI workflows

For world authors using an installed CLI. Use this guide to find an authoring
pattern and check a world manifest before loading it. Start with `sk` on your
PATH and a local manifest file. These steps run offline.

## Loop

1. Search the packaged docs for the content you want to add.
2. Open one result by its document ID. Adapt the pattern in your manifest.
3. Validate the manifest and fix any fatal diagnostics. Run lint to find
   additional issues before loading it into a test world.

```sh
sk docs --query "container loot"
sk docs patterns/container-with-loot
sk validate ./manifest.toml --bundle
sk lint ./manifest.toml --bundle
```

If your bundle depends on another bundle, pass its manifest with
`--dep` so cross-row checks can see the dependency. Run `sk help validate`
and `sk help lint` for current options.

Continue with [Seed a world](seed.md) once your manifest is ready to test.
For connected gameplay, follow the [player loop](../player-and-npc/player-loop.md).
