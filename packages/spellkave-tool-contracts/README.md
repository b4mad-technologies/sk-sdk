# @spellkave/tool-contracts

Shared tool names, parameter schemas, and admission metadata. Read a tool's
canonical parameter schema by its exported name:

```ts
import { getToolParameters, SPELLKAVE_ORIENT_TOOL } from "@spellkave/tool-contracts";

console.log(getToolParameters(SPELLKAVE_ORIENT_TOOL));
```

## String length limits

Live validation with TypeBox 1.1.38 counts grapheme clusters. The exported JSON
Schema counts Unicode code points. A letter with a combining mark or a joined
emoji sequence can contain several code points in one cluster. Near a limit,
live validation is stricter for minimum lengths, and the exported schema is stricter
for maximum lengths.

[Generated reference](https://github.com/b4mad-technologies/sk-sdk/blob/main/docs/reference/tool-contracts.md) · [Tool schemas](https://github.com/b4mad-technologies/sk-sdk/blob/main/docs/reference/contracts.md) · [Authoring payload guide](https://github.com/b4mad-technologies/sk-sdk/blob/main/docs/guides/build-tools/authoring-tools.md)
