# @spellkave/tool-contracts

For SDK integrators on the Spellkave team and in sibling repositories. Read the shared tool schemas and use the runtime to bind tools to host capabilities.

```sh
npm install @spellkave/tool-contracts
```

```ts
import { getToolParameters, SPELLKAVE_ORIENT_TOOL } from "@spellkave/tool-contracts";

console.log(getToolParameters(SPELLKAVE_ORIENT_TOOL));
```

[Generated reference](../../docs/reference/tool-contracts.md) · [Guide](../../docs/guides/build-tools/node-adapters.md)
