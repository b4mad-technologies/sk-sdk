# @spellkave/world-map

For map tool developers. Render a map from the graph rows returned by the player map graph tool.

```sh
npm install @spellkave/world-map
```

```ts
import { buildSpatialGraphSvgView } from "@spellkave/world-map/svg";

export function mapSvg(rows: Parameters<typeof buildSpatialGraphSvgView>[0]) {
  return buildSpatialGraphSvgView(rows).svg;
}
```

[Generated reference](../../docs/reference/world-map.md) · [Guide](../../docs/guides/build-tools/world-map.md)
