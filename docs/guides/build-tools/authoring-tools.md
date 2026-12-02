# Send manifest content to an authoring tool

For developers building tools for world authors. Use this guide to preview a
manifest change from a client that sends its inputs as text. Start with a
root manifest and the text of each file it includes. An applyset is a named
set of rows tracked together when applying changes to a world.

1. Give the root a logical path in the payload. Resolve include paths
   relative to that path and supply each included file as a fragment.
2. Call the applyset diff tool with the payload to preview the changes.
3. Review the diff before applying. Reuse the root path for later updates to
   the same applyset.

```ts
import { APPLYSET_DIFF_TOOL } from "@spellkave/tool-contracts/schemas";

export function previewWorkshop(rootToml: string, actorsToml: string) {
  return {
    name: APPLYSET_DIFF_TOOL,
    arguments: {
      source: {
        root_path: "workshop/manifest.toml",
        root_toml: rootToml,
        fragments: [{ path: "workshop/actors.toml", toml: actorsToml }],
      },
    },
  };
}
```

Supply a root that includes `actors.toml` for this example. The tool resolves
that include from the payload. A local host with a filesystem port can instead
supply a directory. See the [tool schemas](../../reference/contracts.md) for
both input forms and the [authority matrix](../../../packages/spellkave-tool-authoring/docs/authority-surface-matrix.md)
for permissions and host requirements.
