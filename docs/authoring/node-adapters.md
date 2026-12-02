# Supply a filesystem adapter from Node

For SDK integrators on the Spellkave team and in sibling repositories. Use
this guide when a Node host needs to provide filesystem access to authoring
tools. Start with a local manifest path the host can read.

A port is an interface that lets a host provide a capability. Import the Node
filesystem implementation and use it to read the file. The same object can
serve as the filesystem port when the host binds a tool that needs local files.

```ts
import { nodeFilesystem } from "@spellkave/tool-authoring/node";

export function readAuthoringManifest(path: string) {
  return nodeFilesystem.readText(path);
}
```

See the [Node adapter reference](../reference/tool-authoring/node.md) for the
available ports. For callers that send text directly, see the
[authoring payload workflow](../guides/build-tools/authoring-tools.md).
