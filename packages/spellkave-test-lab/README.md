# @spellkave/test-lab

For SDK integrators on the Spellkave team and in sibling repositories. Set up isolated scenes in a disposable test world.

```ts
import { newScenePrefix, scene } from "@spellkave/test-lab";

export function createTestScene(world: Parameters<typeof scene>[0]) {
  return scene(world, newScenePrefix());
}
```

[Generated reference](../../docs/reference/test-lab.md) · [Guide](../../docs/guides/run-and-test/test-lab.md)
