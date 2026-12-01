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

## Interpret recorded metrics

The worker-thread host samples memory independently of gameplay completion.
Host samples are taken every ten seconds with at most one pending read. A
failed read omits unavailable cgroup fields; it does not report zero bytes.
The host stops sampling on close and discards a pending result after close.
The implementation is [node-memory.ts](../../../packages/spellkave-agent-observability/src/node-memory.ts); lifecycle and projection checks
are in [node-memory.test.ts](../../../packages/spellkave-agent-observability/src/__tests__/node-memory.test.ts).

Metrics use the `spellkave.world_actor.` prefix, world/revision resource
attributes, and bytes (`By`) unless stated otherwise:

| Suffix | Scope and interpretation |
| --- | --- |
| `process_rss_bytes` | Whole Node process, including all worker threads. Never sum this per worker. |
| `main_heap_used_bytes`, `main_heap_total_bytes` | Calling main isolate, not total process memory. |
| `main_external_bytes`, `main_array_buffers_bytes` | Main-isolate external allocations; array buffers are included in external, not additive. |
| `cgroup_current_bytes`, `cgroup_peak_bytes`, `cgroup_limit_bytes` | Container cgroup v2, when available. `max`, missing files, and invalid values are omitted. |
| `worker_heap_bytes`, `worker_heap_total_bytes` | Per-seat worker isolate; existing used-heap name is preserved. |
| `worker_external_bytes`, `worker_array_buffers_bytes` | Per-seat external allocations with the same subset relationship as above. |
| `worker_memory_sample_age_ms` | Age since the parent received the worker sample. A blocked worker can leave old values; check this age before interpreting them. |

For an OOM investigation, retain a bounded UTC window and exact deployment
revision. Compare cgroup use/limit with process RSS, then main and worker
heap/external values. These categories do not sum exactly: allocator overhead,
native memory, stacks and cgroup accounting differ. Compare Kubernetes
termination reason and restart time; counters in a new container do not prove
the previous container avoided OOM. A low post-restart snapshot is not a peak.

No gameplay reducers, content, world state or credentials are changed by this
sampler. Missing telemetry remains missing evidence. Package-only tests prove
sampling and projection contracts, not sustained hosted memory stability.

## Log transport pressure

The log sink admits at most 64 concurrent requests by default (configurable
with `maxPendingExports`). While a slot is free and nothing is buffered, a
record is sent at once. When admission is full, records are buffered and sent in
batches of up to `maxBatchRecords` (100) when a slot frees or after
`flushIntervalMs` (2 s). Only at `maxBufferedRecords` (10 000) are records
dropped, with one non-fatal error callback ("OTLP logs export queue is
saturated") per saturation period (`src/otel.ts`). A failed request is not
retried. This changes overload delivery behavior, not actor outcomes.
Every admitted request receives an abort signal after ten seconds by default
(`requestTimeoutMs`); response bodies are cancelled before releasing admission.

An injected transport that ignores abort remains charged against the limit
until it settles. Releasing that slot merely because time elapsed would permit
unbounded underlying work. Consequently `close()` still drains actual requests:
it is not an unconditional shutdown deadline for a non-cooperative transport.
Existing host-level bounded shutdown remains necessary. Tests in
`src/__tests__/otel-backpressure.test.ts` cover overload, response release,
abort/recovery and non-cooperative transport admission.

The metrics and trace exporters (`src/metrics.ts`, `src/traces.ts`) take the
same `requestTimeoutMs` (default ten seconds) .
Tests: `metrics.test.ts` and
`traces.test.ts` "aborts a hung export".

Export failures reach the console through `describeExportError`
(`src/node-resource.ts`): name and message, plus the cause's `code` in
brackets when it is a bare error-code token, for example
`TypeError: fetch failed [UND_ERR_CONNECT_TIMEOUT]`. `TypeError: fetch failed`
is Node's report for any network-level failure, not a code defect; the code
says which one. The cause message and the stack are never printed, because they
can carry a request URL. Exporter requests can time out while a busy host starts multiple seats.
