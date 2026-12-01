# @spellkave/behaviour

For SDK integrators on the Spellkave team and in sibling repositories. Use these helpers to run behaviour suites against real command or HTTP entry points.

```ts
import { startEndpointProcess } from "@spellkave/behaviour/endpoint";

export async function inspectEndpoint(command: string, args: string[]) {
  const endpoint = await startEndpointProcess({
    command,
    args,
    ready: /^Listening on (\d+)$/m,
    readyWithinMs: 5_000,
  });
  try {
    console.log(endpoint.url);
  } finally {
    await endpoint.stop();
  }
}
```

[Generated reference](../../docs/reference/behaviour.md) · [Guide](../../docs/guides/run-and-test/test-lab.md)
