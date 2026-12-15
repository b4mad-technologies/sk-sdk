/** Node-side owner-mode startup check, before launching an agent process. */
import { openWorldAuthorBinding } from "../world-author-ports.ts";
import { localCredentialLeaseDeadline } from "../node/local-credential.ts";
import { reportConnectionDiagnostic } from "../node/connection-diagnostics.ts";
import { resolvePiProfileAsync, PiProfileError, WorldOwnerRequired } from "./profile.ts";

/**
 * Check the selected profile's world-admin authority without a presence or writes.
 * Closes the connection before returning; the agent must recheck its own lease.
 */
export async function verifyPiOwner(options: {
	profile?: string;
	env: NodeJS.ProcessEnv;
	signal: AbortSignal;
}): Promise<void> {
	options.signal.throwIfAborted();
	const profile = await resolvePiProfileAsync("AUTHOR", options.profile, options.env);
	options.signal.throwIfAborted();
	try {
		const world = await openWorldAuthorBinding({ url: profile.url, db: profile.db }, {
			token: profile.token, leaseExpiresAt: localCredentialLeaseDeadline(profile.token),
			readyTimeoutMs: 20_000, publicVocabularyOnly: true, onDiagnostic: reportConnectionDiagnostic,
		});
		const abort = () => world.close();
		options.signal.addEventListener("abort", abort, { once: true });
		try {
			options.signal.throwIfAborted();
			if (world.session.readsAsWorldAdmin !== true) throw new WorldOwnerRequired();
		} finally {
			options.signal.removeEventListener("abort", abort);
			world.close();
		}
	} catch (error) {
		if (error instanceof WorldOwnerRequired || error instanceof PiProfileError) throw error;
		// Transport errors can contain private configuration; keep the startup refusal safe.
		throw new Error("Cannot verify world ownership; check the selected profile and world connection.");
	}
}
