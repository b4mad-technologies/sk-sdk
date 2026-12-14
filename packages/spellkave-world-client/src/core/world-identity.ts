/*
 * SpacetimeDB world identity preimage (ADR-0102 D-2).
 * Identity = BLAKE3(iss|sub) from the access token handed to withToken().
 * Same iss+sub ⇒ same world identity; a different iss is a different person.
 */

/** A token cannot supply an OIDC world identity preimage. */
export class WorldIdentityError extends Error {
	readonly reason?: "access_token_not_jwt" | "missing_issuer" | "missing_subject";
	constructor(message: string, reason?: WorldIdentityError["reason"]) {
		super(message);
		this.name = "WorldIdentityError";
		this.reason = reason;
	}
}

/** Issuer, subject and the exact preimage hashed by the world. */
export interface WorldIdentity {
	iss: string;
	sub: string;
	/** `${iss}|${sub}` — the BLAKE3 preimage, not the hash. */
	key: string;
}

/** Decode identity labels without verifying the token; the world authenticates it. */
export function worldIdentityFromAccessToken(token: string): WorldIdentity {
	let payload: Record<string, unknown>;
	try {
		const parts = token.split(".");
		if (parts.length !== 3) throw new Error();
		payload = JSON.parse(Buffer.from(parts[1]!, "base64url").toString("utf8"));
		if (!payload || typeof payload !== "object" || Array.isArray(payload)) throw new Error();
	} catch {
		throw new WorldIdentityError("access token is not a JWT", "access_token_not_jwt");
	}
	const iss = typeof payload.iss === "string" ? payload.iss.trim() : "";
	const sub = typeof payload.sub === "string" ? payload.sub.trim() : "";
	if (iss === "") throw new WorldIdentityError("access token missing iss", "missing_issuer");
	if (sub === "") throw new WorldIdentityError("access token missing sub", "missing_subject");
	return { iss, sub, key: `${iss}|${sub}` };
}

/** True when two tokens hash to the same SpacetimeDB Identity. */
export function sameWorldIdentity(left: string, right: string): boolean {
	return worldIdentityFromAccessToken(left).key === worldIdentityFromAccessToken(right).key;
}
