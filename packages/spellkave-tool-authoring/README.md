# @spellkave/tool-authoring

For tool developers building an authoring host. Use the shared authoring tools to work with world manifests.

```sh
npm install @spellkave/tool-authoring
```

```ts
import { queryDocs } from "@spellkave/tool-authoring";

console.log(queryDocs("container loot", { limit: 1 }));
```

[Generated reference](../../docs/reference/tool-authoring.md) · [Guide](../../docs/guides/build-tools/authoring-tools.md)
