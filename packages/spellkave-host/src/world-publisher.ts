import { createPublisherSqlReader } from "@spellkave/world-client";
import type { WorldBinding, WorldTarget } from "./world-binding";

/** Same PR #37 publisher check and exchanged-token preference for every host.
 * Keep the actual query promise pending until HTTP settles: map build capacity
 * counts dispatched work even after its caller expires. Hosts wrap the whole
 * read in world.run(); fetch itself is cancelled by the owner's lifetime. */
export function createWorldPublisherSqlReader(world: WorldBinding, options: WorldTarget & {
	token: string;
	reader?: typeof createPublisherSqlReader;
}) {
	function check(): void {
		world.assertOpen();
		if (world.session.readsAsPublisher !== true) throw new Error("publisher inspection unavailable: publisher access required");
	}
	check();
	const query = (options.reader ?? createPublisherSqlReader)({
		url: options.url, db: options.db, token: world.session.authenticatedToken ?? options.token,
		fetch: (input, init) => globalThis.fetch(input, {
			...init, signal: init?.signal ? AbortSignal.any([world.signal, init.signal]) : world.signal,
		}),
	});
	return async (sql: string): Promise<Record<string, unknown>[]> => {
		check();
		const rows = await query(sql);
		check();
		return rows;
	};
}
