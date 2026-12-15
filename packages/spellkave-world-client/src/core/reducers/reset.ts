import { InternalError } from "spacetimedb";
import type { SpellkaveSession } from "../../connection";
import { rethrowReducerRefusal } from "../../provenance";

/** A host-aborted reducer transaction rolled back all of the reset's writes. */
export class WorldResetTransactionError extends Error {
	constructor(cause: unknown) {
		super("the reset did not fit in one transaction; nothing was changed", { cause });
		this.name = "WorldResetTransactionError";
	}
}
/** Invoke once. Never infer a host abort from transport errors or server prose. */
export async function resetWorld(session: SpellkaveSession): Promise<void> {
	try { await session.conn.reducers.rResetWorld({}); }
	catch (error) {
		if (error instanceof InternalError) throw new WorldResetTransactionError(error);
		rethrowReducerRefusal(error);
	}
}
