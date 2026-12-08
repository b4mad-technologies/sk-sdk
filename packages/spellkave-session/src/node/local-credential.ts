import { credentialDeadline, requireSessionCredential } from "../world-binding";

/** Local CLI/stdio host lease for credentials without exp: one hour, never renewed implicitly. */
export const LOCAL_CREDENTIAL_LEASE_MS = 60 * 60 * 1000;
export function localCredentialLeaseDeadline(now = Date.now()): number {
	return now + LOCAL_CREDENTIAL_LEASE_MS;
}

/** Validate an explicit local credential; OAuth gateway callers must use their verified exp instead. */
export function validateLocalCredential(token: string | undefined, now = Date.now()): string {
	const explicit = requireSessionCredential(token);
	credentialDeadline(explicit, localCredentialLeaseDeadline(now), now);
	return explicit;
}
