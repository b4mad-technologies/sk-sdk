import { credentialDeadline, credentialExpiry, requireSessionCredential } from "../world-binding";

/** Local CLI/stdio host lease for credentials without exp: one hour. */
export const LOCAL_CREDENTIAL_LEASE_MS = 60 * 60 * 1000;

/** Hosts never parse JWTs: exp-bearing credentials keep their own deadline. */
export function localCredentialLeaseDeadline(token: string | undefined, now = Date.now()): number | undefined {
	return credentialExpiry(requireSessionCredential(token)) === undefined ? now + LOCAL_CREDENTIAL_LEASE_MS : undefined;
}

/** Validate an explicit local credential; OAuth gateway callers must use their verified exp instead. */
export function validateLocalCredential(token: string | undefined, now = Date.now()): string {
	const explicit = requireSessionCredential(token);
	credentialDeadline(explicit, localCredentialLeaseDeadline(explicit, now), now);
	return explicit;
}
