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

## Find existing content before editing

Start with the bundle you intend to change. Inspect its root and includes
with `sk inspect ./world/manifest.toml --bundle`. The output gives each
populated row kind. Use `sk inspect --kind <row-kind>` to list rows in a
configured target, and add `--id <row-id>` to read one row and its references.
Use `sk query --schema --kind <row-kind>` when you need its schema.

Use exploration when you know a name but need the key or its relationships.

```sh
sk --target ./world/manifest.toml explore search "workshop" --kind place_graphs
```

Open the matching graph with the printed detail command, then follow its
neighbors to rooms and linked graphs. A reference step needs the same source
and source ID. Reuse the printed command to carry both forward. Read
completeness before interpreting an empty answer. Counts refer to rows in
the selected source. An actor row and its entity can describe one being.
Definitions describe blueprints. Instances describe placed objects. Live
exploration can only show rows available to the connected reader.

## Edit, validate, and recover

Patch a single file with `sk patch <manifest.toml> --op <operation> --json <payload> --output <file>`.
To render a new file from a complete schema-shaped JSON document, use
`sk render --input <manifest.json> --output <manifest.toml>`. The registry
write tools use a scratch workspace. Flush that scratch with
`sk apply_manifest_delta` into the selected destination. See
[CLI authoring](cli-authoring.md) for rule evaluation, applyset preview,
and local and live apply decisions.

Use the diagnostic code, path, and message to locate the failure. Run
validation again after the correction. Use strict lint when root-bundle
findings should fail the command. See the [exit code table](cli-output.md#exit-codes).
If a supported edit is missing or produces unclear diagnostics, record
the smallest input that reproduces it and the exact command and result.

## Verify a change in a connected world

You need a test world, permission to load the content, and a connected
actor who can exercise it. Record the original behaviour, apply the
change, then repeat the same actor action. Check the observed state or
event your change is meant to affect. Inspect the evaluation record
when the attempt provides a provenance ID.

```sh
sk self_states --kind evaluation --provenance-id <id>
```

Use the [player session guide](cli-player.md) for connection reuse and
observability. The daemon keeps its logging configuration until it
restarts. Use `sk session list` to see which mode is active.

The CLI ships its own authoring and player guides. Run `sk skill path`
to find the installed skill file.
