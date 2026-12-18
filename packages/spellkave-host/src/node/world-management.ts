import { requestWorld } from "./request-world.ts";
import { existsSync, statSync } from "node:fs";
import { OperationError, type OperationHost } from "@spellkave/tool-contracts/operation";
import { checkedProfileFile, resetWorld, WorldResetTransactionError, parseReducerRefusal, type PersonaProfile } from "@spellkave/world-client";
import { listProfileNames, loadProfileFromDisk, resolveCliPaths, resolveCredentialAsync, resolveSpacetimeLoginToken, writePrivateFileAtomically } from "@spellkave/world-client/node";
import { serializePersonaProfile } from "@spellkave/world-client/profiles";
import { OidcNetworkError, OidcError, readOidcCredential } from "@spellkave/world-client/oidc";
import { WorldRefreshRefused, WorldResetRefused, assertWorldDestination, type WorldManagementServices, type WorldResetResult } from "../world-operations.ts";
import { openWorldBinding, type WorldBinding } from "../world-binding.ts";
import { localCredentialLeaseDeadline } from "./local-credential.ts";

/** No private values or arbitrary server text cross this boundary. */
export function worldResetFailure(error: unknown): OperationError | WorldResetRefused {
	if (error instanceof WorldResetTransactionError) return new WorldResetRefused("reset_transaction_aborted", error.message);
	const refusal = parseReducerRefusal(error);
	if (refusal?.code === "AUTH-DIRECT-001") return new WorldResetRefused("not_world_admin", "you do not own this world");
	if (refusal) {
		// These are the documented reset errors; do not echo arbitrary server text (which may contain secrets).
		const code = /^[A-Z][A-Z0-9-]{0,63}$/.test(refusal.code) ? refusal.code : "unknown refusal";
		const detail = refusal.code === "REDUCER-ERROR-001" ? "check world configuration and reset counter with the operator" : "ask the operator to check the world";
		return new WorldResetRefused("reset_refused", `${code}: reset refused; ${detail}; nothing was changed`);
	}
	return new OperationError("connection", "Cannot confirm the reset result; inspect the world before retrying.");
}
function resetMetadata(world: WorldBinding) {
	const row = [...(world.snapshot().config?.iter() ?? [])][0];
	if (!row || typeof row.resetCount !== "bigint") throw new OperationError("connection", "World reset metadata is unavailable; ask the operator to upgrade the world.");
	const timestamp = row.lastResetAt as { toDate(): Date } | undefined;
	return { count: row.resetCount, last_reset_at: timestamp?.toDate().toISOString() ?? null };
}
/** Node effects for personal world management; tests inject the connection factory. */
export function createNodeWorldServices(host: OperationHost, loginName = "default", open: typeof openWorldBinding = openWorldBinding): WorldManagementServices {
	const paths = resolveCliPaths({ env: host.env });
	function read(name: string) {
		try {
			const file = checkedProfileFile(paths, name);
			return host.exists(file) ? loadProfileFromDisk(file) : undefined;
		} catch { throw new OperationError("configuration", `Cannot read profile '${name}'; repair it or choose another name.`); }
	}
	async function withWorld<T>(name: string, signal: AbortSignal, work: (world: WorldBinding) => Promise<T>, expected?: { url: string; db: string }): Promise<T> {
		const profile = read(name);
		if (!profile?.connection.url || !profile.connection.db)
			throw new OperationError("configuration", "Profile needs a world URL and database; run sk world list and check the profile");
		if (expected) assertWorldDestination(name, profile, expected);
		let world: WorldBinding | undefined;
		let closed = false;
		const close = () => { if (world && !closed) { closed = true; world.close(); } };
		signal.addEventListener("abort", close, { once: true });
		try {
			const token = profile.identity.credential === undefined
				? resolveSpacetimeLoginToken({ env: host.env, home: host.env.HOME })
				: await resolveCredentialAsync(profile.identity.credential, { env: host.env });
			signal.throwIfAborted();
			world = await open(profile.connection, { token, leaseExpiresAt: localCredentialLeaseDeadline(token), readerManifests: [], readyTimeoutMs: 20_000 });
			signal.throwIfAborted();
			return await work(world);
		} catch (error) {
			if (signal.aborted) throw new OperationError("aborted", "Operation cancelled.");
			if (error instanceof OidcNetworkError) throw new WorldRefreshRefused("network");
			if (error instanceof OidcError) {
				const legacy = !profile.login?.grant_type && profile.login?.audience.startsWith("client_");
				throw new WorldRefreshRefused(error.code === "invalid_grant" ? "revoked" :
					error.code === "invalid_target" || legacy ? "target" : "other");
			}
			if (error instanceof OperationError || error instanceof WorldResetRefused) throw error;
			throw new OperationError("connection", "Cannot connect to the world; check the profile, login and exact database name with the operator.");
		} finally { signal.removeEventListener("abort", close); close(); }
	}
	return {
		read,
		requestWorld(signal) { return requestWorld(host, this.login(), signal); },
		names: () => listProfileNames(paths),
		login() {
			const profile = read(loginName);
			const credential = profile?.identity.credential;
			if (!profile?.login || credential?.kind !== "file" || !host.exists(credential.path)) return undefined;
			try {
				const stored = readOidcCredential(credential.path);
				if (stored.pending_response || stored.issuer !== profile.login.issuer || stored.client_id !== profile.login.client_id || stored.resource !== profile.login.audience) return undefined;
				return { url: profile.login.audience, identity: { credential }, login: profile.login };
			} catch { throw new OperationError("configuration", "Cannot read the current login credential; sign in first: sk login"); }
		},
		write(name, profile: PersonaProfile) {
			const file = checkedProfileFile(paths, name), current = read(name);
			assertWorldDestination(name, current, profile.connection);
			try {
				if (!current) host.writeFile(file, serializePersonaProfile(profile), { exclusive: true, mode: 0o600 });
				else writePrivateFileAtomically(file, serializePersonaProfile(profile), existsSync(file) ? statSync(file).mode & 0o7777 : 0o600);
			} catch { throw new OperationError("filesystem", "Cannot save world profile; check the destination before retrying."); }
		},
		inspect: (name, signal) => withWorld(name, signal, async world => world.session.readsAsPublisher ? "publisher" : world.session.readsAsWorldAdmin ? "owner" : "neither"),
		reset: (name, expected, signal) => withWorld(name, signal, async world => {
			if (!world.session.readsAsWorldAdmin) throw new WorldResetRefused("not_world_admin", "you do not own this world");
			const before = resetMetadata(world);
			try { await world.run(() => resetWorld(world.session)); }
			catch (error) { throw worldResetFailure(error); }
			// The reducer acknowledgement may precede the subscription update. Wait only for metadata, never retry a reset.
			const deadline = host.now() + 5_000;
			let after = resetMetadata(world);
			while (after.count === before.count) {
				if (host.now() >= deadline) throw new OperationError("connection", "Reset completed, but updated reset metadata was not observed; inspect the world before retrying.");
				await host.sleep(20, signal);
				after = resetMetadata(world);
			}
			const matches = after.count === before.count + 1n;
			return { previous_reset_count: before.count.toString(), reset_count: after.count.toString(), last_reset_at: after.last_reset_at, reset_count_matches_expected: matches,
				...(!matches ? { message: "Reset completed, but reset_count did not increase by exactly one; another reset may have occurred. Inspect the world before retrying." } : {}) } satisfies WorldResetResult;
		}, expected),
	};
}
