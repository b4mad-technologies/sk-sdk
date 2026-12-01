# Render a world map in a client

For developers building a map tool. Use this guide to render a map as SVG,
a text format for vector graphics. Start with the graph rows returned by
the map graph tool. Those rows describe places and their connections within
the view available to the caller.

1. Pass the rows into the SVG builder.
2. Display the returned SVG if there is a layout. If the builder returns no
   SVG, show an empty map state.

```ts
import { buildSpatialGraphSvgView } from "@spellkave/world-map/svg";

export function renderMap(rows: Parameters<typeof buildSpatialGraphSvgView>[0]) {
  const view = buildSpatialGraphSvgView(rows);
  return view.svg ?? null;
}
```

See the [world map reference](../../reference/world-map.md) for exports for
tile maps, geographic formats and Node raster output. See the
[player tool reference](../../reference/player-tools.md) for the graph request.

## SVG class hooks

A host that inlines the spatial-graph SVG restyles or hides parts by class; it
does not parse label text.

- `text.label` — a place label. Its text node is the plain place name.
- `tspan.label-floor` — the floor part of that label (`(z=-3)`), a child of
  `text.label`. The separating space stays in the parent's text node, because
  resvg drops a space that leads a `tspan`. The renderer emits the element on
  an `elevation_band` or `metric` slice for a node off the ground floor; a
  floor-panel (`all_floors_offset`) or world (H3) map has none, because the
  panel title already names the floor. The drawn text, `textContent` and the
  PNG/JPG raster still read `Cellar (z=-3)`; a host that says the floor
  elsewhere hides the element (`display: none`). Pinned by
  `src/svg/__tests__/spatial-graph.test.ts`.

## Export from the CLI

Use the package export command to create geographical output from a bundle
in an SDK checkout.

```sh
pnpm --filter @spellkave/world-map exec tsx src/cli.ts export ./world \
  --xml out.osm --json out.json --backdrops backdrops.json --manifest manifest.json
```

See the [CLI entry point](../../reference/world-map/cli.md) and
[package reference](../../reference/world-map.md) for map products. The
package builds map data and renderings. An HTTP host supplies routing and
authentication.

## Test a change

Run `pnpm --filter @spellkave/world-map test` for the package tests and
`pnpm --filter @spellkave/world-map test:behaviour` for offline CLI scenarios.
