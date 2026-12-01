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
