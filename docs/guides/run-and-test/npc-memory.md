# Diagnose memory in a Node NPC host

For SDK integrators on the Spellkave team and in sibling repositories. Use
this guide to compare process and container memory in a worker-thread host
running non-player characters (NPCs). Start with a sample from the affected
Node process or a time range from that process's metrics.

1. Look at process RSS, the memory resident across the process and its
   workers. If the Linux container exposes cgroup v2 memory files, compare
   its reported use and limit over the same time range.
2. Use the main and worker heap samples to see where JavaScript memory
   grew. Array-buffer memory is included in external memory.
3. Check the age of worker samples before comparing them. The exporter
   reports the time since it received each worker's latest sample.

Run this example inside the affected process to collect one host sample.
Unavailable cgroup values are absent from the sample.

```ts
import { sampleHostMemory } from "@spellkave/agent-observability/node";

console.log(await sampleHostMemory());
```

See the [Node observability reference](../../reference/agent-observability/node.md)
for the sampler and exporter APIs.
