# @spellkave/agent-observability

Helpers for recording agent run events and inspecting host memory and metrics.
The Node entry provides the host-memory sampler:

```ts
import { sampleHostMemory } from "@spellkave/agent-observability/node";

console.log(await sampleHostMemory());
```

[Generated reference](https://github.com/b4mad-technologies/sk-sdk/blob/main/docs/reference/agent-observability.md) · [Memory diagnosis guide](https://github.com/b4mad-technologies/sk-sdk/blob/main/docs/sdk/npc-memory.md)
