import { enqueueAndWaitManifestApply } from "@spellkave/sdk";
import type { WorldBinding } from "./world-binding";

/** Observe an apply inside its owning lease. Closing wakes the observer, whose
 * guarded handles reject and remove the watchdog/listeners; no polling survives.
 * Rejection after dispatch does not prove that the write was not applied. */
export function createWorldManifestApplyPort(world: WorldBinding): typeof enqueueAndWaitManifestApply {
	return (args) => world.run(() => enqueueAndWaitManifestApply({
		...args,
		digestHandle: { iter: () => { world.assertOpen(); return args.digestHandle?.iter() ?? []; } },
		outcomeHandle: { iter: () => { world.assertOpen(); return args.outcomeHandle?.iter() ?? []; } },
		enqueue: () => { world.assertOpen(); return args.enqueue(); },
		onUpdate: (listener) => {
			const unsubscribe = world.onUpdate(listener);
			const abort = () => listener();
			world.signal.addEventListener("abort", abort, { once: true });
			return () => { unsubscribe(); world.signal.removeEventListener("abort", abort); };
		},
	}));
}
