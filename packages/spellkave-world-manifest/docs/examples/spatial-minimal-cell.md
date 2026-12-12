---
title: "Minimal spatial cell"
summary: "Add the smallest valid spatial cell with one graph and one node."
kind: recipe
tags: [example, examples, spatial, place_graph, place_node]
audience: author
example: spatial-minimal-cell.toml
---

# Example — minimal spatial cell

The [complete manifest](https://github.com/b4mad-technologies/sk-sdk/blob/main/packages/spellkave-world-manifest/docs/examples/spatial-minimal-cell.toml) defines its own coordinate
kind, outdoor substrate, elevation pose component, cube and sphere shapes,
bundle extent, graph and two disconnected nodes. It has `depends_on = []`.
No content is loaded by publishing a world.

## What's required, what's optional

Define the coordinate kind before its substrate. A graph names that substrate;
every node needs an extent, either explicit or from the bundle default.
Inline node elevations require a registered graph elevation component.
`parameter_schema_json` maps parameter names to types, for example
`{"radius_m":"f32"}`; the node's parameters then supply `{"radius_m":1.0}`.

The example's cube supports axis half-extents and its sphere supports axis
radii. Supplied dimensions must be finite and positive. Position and elevation
presence flags distinguish authored values from absent coordinates.

## How to verify

```bash
sk validate packages/spellkave-world-manifest/docs/examples/spatial-minimal-cell.toml
```

This checks the complete manifest against the validator. It does not prove a
live player journey. There are no edges or actors in this geometry example.
For a playable graph with walking and an action, follow
[your first place](../../../spellkave-author-tools/docs/first-place.md).

## Why this scores `fits`

Typed coordinates, a substrate and authored extents describe a discrete cell
without game-specific attributes. Add rules only when your world needs them.
