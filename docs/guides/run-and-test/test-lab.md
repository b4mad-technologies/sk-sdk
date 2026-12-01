# Set up a live test with test-lab

For SDK integrators on the Spellkave team and in sibling repositories. Use
this guide to give a live test its own scene. Start with a disposable world,
test credentials, and the authority manifest your suite needs.

1. Connect the test harness to the disposable world and load any authority
   your scene needs.
2. Create a scene with a fresh prefix so parallel tests have distinct scene
   keys.
3. Run the action under test and check its effect. Use the provider's test
   barrier when you need to synchronize a subscription before reading.

```ts
import { newScenePrefix, scene } from "@spellkave/test-lab";

export function createTestScene(world: Parameters<typeof scene>[0]) {
  return scene(world, newScenePrefix());
}
```

See the [test-lab reference](../../reference/test-lab.md) for connections,
fixtures and synchronization helpers.
