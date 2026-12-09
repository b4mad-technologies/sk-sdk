import { enqueueAndWaitManifestApply, applyWorldManifestReducer, manifestApplyHandles, subscribeLiveManifestApplyWait } from "@spellkave/world-client";
import { guardWorldPort } from "./world-ports";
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

/** Observed manifest verdict, including refusal details or the newly sealed digest. */
export type WorldManifestApplyResult = Awaited<ReturnType<typeof enqueueAndWaitManifestApply>>;
export interface SeedApplyOptions { label: string; tolerateAlreadyApplied: boolean; }

/** Add digest/outcome/export observation within the authenticated owner's lease. */
export function observeWorldManifestApply(world: WorldBinding): Promise<void> {
	return world.run(() => subscribeLiveManifestApplyWait(world.session.conn));
}

/** The slice of a connected session that seeding uses. */
export interface SeedSession {
	conn: {
		reducers: { rApplyWorldManifest(args: { toml: string }): Promise<unknown> };
		db: unknown;
	};
	disconnect(): void;
}

/**
 * Build the seed target over a connected session whose cache already follows
 * the apply digest and outcome tables. The reducer only enqueues the apply;
 * the verdict is the new digest row (sealed) or the new outcome row (refused).
 */
export function seedTargetFromSession(session: SeedSession, apply = enqueueAndWaitManifestApply) {
	return {
		applyWorldManifest: (toml: string, options: SeedApplyOptions) =>
			apply({
				...manifestApplyHandles(session.conn),
				enqueue: async () => {
					await applyWorldManifestReducer(session.conn, { toml });
				},
				label: options.label,
				tolerateAlreadyApplied: options.tolerateAlreadyApplied,
			}),
		close: () => session.disconnect(),
	};
}


/** Whole-manifest apply over an actorless owner's guarded cache and update stream. */
export async function createWorldSeedPort(world: WorldBinding) {
	await observeWorldManifestApply(world);
	return guardWorldPort(world, seedTargetFromSession({
		conn: world.session.conn, disconnect: () => world.close(),
	}, createWorldManifestApplyPort(world)));
}
