/** Node-only OIDC public-client and client-credentials transport and managed credential storage. */
import { createHash, randomBytes } from "node:crypto";
import { closeSync, constants, fstatSync, existsSync, lstatSync, mkdirSync, openSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { dirname } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { createServer } from "node:http";
import { privateWriterDead, syncPrivateDirectory, writePrivateFileAtomically } from "./private-file.ts";
import { WorldIdentityError, worldIdentityFromAccessToken } from "./world-identity.ts";

import type { ClientSecretRef } from "./profile.ts";

/** Managed credential discriminator; ordinary bearer files remain unchanged. */
export const OIDC_FILE_PREFIX = '{"format":"spellkave-oidc-v1",';
/** Public OAuth client and resource configuration. */
export interface OidcSettings {
	issuer: string; client_id: string; resource: string;
	grant_type?: "client_credentials";
	client_secret?: ClientSecretRef;
	/** Resource sent to the token endpoint for M2M; resource above is the expected audience. */
	token_resource?: string;
	/** Additional audiences accepted only together with their exact token client_id. */
	audience_client_pairs?: readonly { audience: string; client_id: string }[];
}
/** Hosted login policy; issuer, requesting client and resource must all match. */
export const HOSTED_OIDC_LOGIN = {
	issuer: "https://faithful-century-17.authkit.app",
	client_id: "client_01M9NBEWJH5S2K199EMY2NFKMP",
	resource: "https://world.spellkave.com",
	audience_client_pairs: [{ audience: "client_01M0CQH3F54VM7SK19JP97N2DP", client_id: "client_01M9NBEWJH5S2K199EMY2NFKMP" }],
} as const satisfies OidcSettings;
function audienceClientPairs(settings: OidcSettings) {
	return settings.audience_client_pairs ?? (
		settings.issuer === HOSTED_OIDC_LOGIN.issuer && settings.client_id === HOSTED_OIDC_LOGIN.client_id && settings.resource === HOSTED_OIDC_LOGIN.resource
			? HOSTED_OIDC_LOGIN.audience_client_pairs : []);
}
/** Private token record; never render or put in profile TOML. */
export interface OidcCredential extends OidcSettings {
	/** API-only access is replaced with the profile under the same lock. */
	api_resource?: string;
	api?: { resource: string; access_token: string; expires_at: number };
	format: "spellkave-oidc-v1"; access_token: string; refresh_token: string; expires_at: number;
	/** Successful grant saved before validation; never use its access token yet. */
	pending_response?: Record<string, unknown>;
	/** Refresh credential replaced by this journal; private rotation recovery anchor. */
	previous_refresh_token?: string;
	/** Only refresh journals may be recovered by background credential resolution. */
	source?: "login" | "refresh";
}
/** Provider endpoints read from issuer-checked OIDC discovery. */
export interface Discovery { issuer: string; token_endpoint: string; authorization_endpoint?: string; device_authorization_endpoint?: string }
/** Require TLS except for explicitly selected loopback development providers. */
export function oidcUrl(value: string): string {
	const u = new URL(value);
	if (u.username || u.password || u.hash || (u.protocol !== "https:" && !(u.protocol === "http:" && u.hostname === "127.0.0.1")))
		throw new Error("OIDC URLs require HTTPS (HTTP is allowed only on 127.0.0.1).");
	return u.href;
}
/** Fetch discovery without redirects and require an exact issuer match. */
export async function discoverOidc(issuer: string, signal?: AbortSignal): Promise<Discovery> {
	oidcUrl(issuer);
	const data = await requestJson(`${issuer.replace(/\/$/, "")}/.well-known/openid-configuration`, undefined, signal, 10_000);
	if (data.issuer !== issuer) throw new Error("OIDC discovery issuer mismatch.");
	const token_endpoint = oidcUrl(required(data, "token_endpoint"));
	return { issuer, token_endpoint,
		...(data.authorization_endpoint === undefined ? {} : { authorization_endpoint: oidcUrl(required(data, "authorization_endpoint")) }),
		...(data.device_authorization_endpoint === undefined ? {} : { device_authorization_endpoint: oidcUrl(required(data, "device_authorization_endpoint")) }) };
}
/** Network failure distinct from an OAuth rejection. */
export class OidcNetworkError extends Error {
	constructor() { super("OIDC endpoint unreachable or request timed out."); }
}
/** Redacted OAuth error carrying only a bounded protocol error code. */
export class OidcError extends Error {
	readonly code: string;
	constructor(code: string) { super(`OIDC provider refused the request (${code}).`); this.code = code; }
}
const validationReasons = {
	missing_access_token: "the response has no access token",
	access_token_not_jwt: "the access token is not a readable JWT",
	missing_issuer: "the access token has no issuer",
	missing_subject: "the access token has no subject",
	issuer_mismatch: "the access token issuer does not match the configured issuer",
	identity_changed: "the refreshed access token identity differs from the previous identity",
	audience_mismatch: "the access token audience does not match the configured audience",
	audience_client_mismatch: "the token audience is the identity environment, but the token was issued to another client",
	missing_expiry: "the access token has no finite numeric expiry",
	expired: "the access token has expired",
	missing_refresh_token: "the response has no refresh token; check that offline_access was granted",
	client_mismatch: "the machine token subject or client ID differs from the configured application",
} as const;
/** Fixed reasons describe only existing validation checks, never private token values. */
export type OidcValidationReason = keyof typeof validationReasons;
/** Redacted validation error shared by login and refresh callers. */
export class OidcValidationError extends Error {
	override readonly name = "OidcValidationError";
	readonly description: string;
	readonly reason: OidcValidationReason;
	constructor(reason: OidcValidationReason, grantedScopes?: string, mismatch?: { actual: string; expected: string; client_id?: string; expected_client_id?: string }) {
		const label = reason === "issuer_mismatch" ? "issuer" : (reason === "audience_mismatch" || reason === "audience_client_mismatch") ? "audience" : undefined;
		const description = `${reason}: ${validationReasons[reason]}` +
			(label && mismatch ? `; token ${label} ${mismatch.actual}, expected ${mismatch.expected}` : "") +
			(reason === "audience_client_mismatch" && mismatch ? `; token client_id ${mismatch.client_id}, expected ${mismatch.expected_client_id}` : "") +
			(reason === "missing_refresh_token" && grantedScopes !== undefined ? `; granted scopes: ${grantedScopes || "(no displayable scope names)"}` : "");
		super(description);
		this.description = description;
		this.reason = reason;
	}
}
/** Only typed, redacted diagnostics may cross the operation boundary. */
export function oidcValidationDescription(error: unknown): string {
	return error instanceof OidcValidationError ? ` (${error.description})` : "";
}
function tokenIdentity(token: string) {
	try { return worldIdentityFromAccessToken(token); }
	catch (error) {
		if (error instanceof WorldIdentityError && error.reason) throw new OidcValidationError(error.reason);
		throw error;
	}
}
// Display only bounded public configuration labels, never arbitrary claim objects or private values.
function publicOidcValue(value: unknown, privateValues: readonly string[]): string {
	const hidden = "(not displayable)";
	const display = (item: unknown): string => {
		if (typeof item !== "string" || !item || item.length > 200 || /[^\x21-\x7e]/.test(item)
			|| privateValues.some(secret => item.includes(secret))) return hidden;
		// Encoded claim payloads can resemble simple identifiers; they are never public labels.
		try {
			const parts = item.split(".");
			const decoded = JSON.parse(Buffer.from(parts.length === 3 ? parts[1]! : item, "base64url").toString("utf8"));
			if (decoded && typeof decoded === "object") return hidden;
		} catch {}
		if (/^[a-zA-Z0-9][a-zA-Z0-9_.:-]*$/.test(item)) return item;
		try {
			const url = new URL(item);
			if (/^https?:\/\//.test(item) && !url.username && !url.password) return item;
		} catch {}
		return hidden;
	};
	// Bound the entire list as well as each member. Do not recurse into claim objects.
	if (!Array.isArray(value)) return display(value);
	if (!value.length || value.length > 10) return hidden;
	const list = `[${value.map(display).join(", ")}]`;
	return list.length <= 200 ? list : hidden;
}
function required(data: Record<string, unknown>, key: string): string {
	const value = data[key];
	if (typeof value !== "string" || !value) throw new Error(`OIDC response missing ${key}.`);
	return value;
}
async function requestJson(url: string, form?: URLSearchParams, signal?: AbortSignal, timeoutMs = 15_000): Promise<Record<string, unknown>> {
	let response: Response;
	try {
		response = await fetch(oidcUrl(url), { redirect: "error", signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs),
			...(form === undefined ? {} : { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: form }) });
	} catch { throw new OidcNetworkError(); }
	let data: Record<string, unknown>;
	try { data = await response.json() as Record<string, unknown>; if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error(); }
	catch { throw new Error("OIDC endpoint returned an invalid response."); }
	if (!response.ok) {
		// Provider descriptions may echo credentials; expose only registered OAuth codes.
		const codes = ["invalid_request", "invalid_client", "invalid_grant", "unauthorized_client", "unsupported_grant_type", "invalid_scope", "invalid_target", "access_denied", "authorization_pending", "slow_down", "expired_token", "server_error", "temporarily_unavailable"];
		const code = typeof data.error === "string" && codes.includes(data.error) ? data.error : "request_failed";
		throw new OidcError(code);
	}
	return data;
}
/** Validate a saved grant before its access token can be returned to a caller. */
export function credentialFromTokens(settings: OidcSettings, data: Record<string, unknown>, previous?: OidcCredential): OidcCredential {
	try { return validateTokens(settings, data, previous); }
	catch (error) {
		// A hostile endpoint can echo the client secret into any claim. M2M diagnostics
		// expose fixed reasons only, including after the secret has left scope.
		if (settings.grant_type === "client_credentials") {
			if (error instanceof OidcValidationError) throw new OidcValidationError(error.reason);
			throw new Error("Client credentials token validation failed.");
		}
		throw error;
	}
}
function validateTokens(settings: OidcSettings, data: Record<string, unknown>, previous?: OidcCredential): OidcCredential {
	const access_token = data.access_token;
	if (typeof access_token !== "string" || !access_token) throw new OidcValidationError("missing_access_token");
	const identity = tokenIdentity(access_token);
	const claims = JSON.parse(Buffer.from(access_token.split(".")[1]!, "base64url").toString("utf8"));
	const privateValues = [access_token, ...access_token.split("."), data.refresh_token, previous?.refresh_token,
		previous?.access_token, ...(previous?.access_token.split(".") ?? []),
		...Object.entries(claims).filter(([key]) => !["iss", "aud", "client_id", "exp"].includes(key)).map(([, value]) => value)]
		.filter((value): value is string => typeof value === "string" && value.length > 0);
	if (identity.iss !== settings.issuer) throw new OidcValidationError("issuer_mismatch", undefined,
		{ actual: publicOidcValue(claims.iss, privateValues), expected: publicOidcValue(settings.issuer, privateValues) });
	if (settings.grant_type === "client_credentials" && (claims.sub !== settings.client_id || claims.client_id !== settings.client_id)) throw new OidcValidationError("client_mismatch");
	if (previous && tokenIdentity(previous.access_token).key !== identity.key) throw new OidcValidationError("identity_changed");
	const hasAudience = (audience: string) => claims.aud === audience || (Array.isArray(claims.aud) && claims.aud.includes(audience));
	if (!hasAudience(settings.resource)) {
		const pairs = audienceClientPairs(settings).filter(pair => hasAudience(pair.audience));
		if (!pairs.some(pair => claims.client_id === pair.client_id)) {
			if (pairs.length) throw new OidcValidationError("audience_client_mismatch", undefined, {
				actual: publicOidcValue(claims.aud, privateValues), expected: publicOidcValue(pairs.map(pair => pair.audience), privateValues),
				client_id: publicOidcValue(claims.client_id, privateValues), expected_client_id: publicOidcValue(pairs.map(pair => pair.client_id), privateValues),
			});
			throw new OidcValidationError("audience_mismatch", undefined,
				{ actual: publicOidcValue(claims.aud, privateValues), expected: publicOidcValue(settings.resource, privateValues) });
		}
	}
	if (typeof claims.exp !== "number" || !Number.isFinite(claims.exp)) throw new OidcValidationError("missing_expiry");
	if (claims.exp * 1000 <= Date.now()) throw new OidcValidationError("expired");
	const refresh_token = data.refresh_token === undefined && previous ? previous.refresh_token : data.refresh_token;
	if (settings.grant_type !== "client_credentials" && (typeof refresh_token !== "string" || !refresh_token)) {
		// Scope names only: omit malformed values and private values echoed by a provider.
		const scopes = typeof data.scope === "string" ? data.scope.split(/\s+/).filter(scope =>
			/^[a-zA-Z][a-zA-Z0-9:_/-]{0,79}$/.test(scope) && !privateValues.some(value => value.includes(scope) || scope.includes(value))).join(" ") : undefined;
		throw new OidcValidationError("missing_refresh_token", scopes);
	}
	return { format: "spellkave-oidc-v1", issuer: settings.issuer, client_id: settings.client_id, resource: settings.resource,
		...(settings.audience_client_pairs ? { audience_client_pairs: settings.audience_client_pairs } : {}), ...machineSettings(settings), access_token, refresh_token: settings.grant_type === "client_credentials" ? "" : refresh_token as string, expires_at: claims.exp * 1000 };
}
/** Read a managed private record, reporting no file contents on failure. */
export function readOidcCredential(path: string): OidcCredential {
	try {
		const raw = readFileSync(path, "utf8");
		if (!raw.startsWith(OIDC_FILE_PREFIX)) throw new Error();
		const data = JSON.parse(raw);
		for (const key of ["issuer", "client_id", "resource"]) required(data, key);
		if (data.audience_client_pairs !== undefined) {
			if (!Array.isArray(data.audience_client_pairs)) throw new Error();
			for (const pair of data.audience_client_pairs) {
				if (!pair || typeof pair !== "object" || Array.isArray(pair)) throw new Error();
				required(pair, "audience"); required(pair, "client_id");
			}
		}
		if (data.pending_response) {
			if (typeof data.access_token !== "string" || typeof data.refresh_token !== "string") throw new Error();
		} else { required(data, "access_token"); if (data.grant_type !== "client_credentials") required(data, "refresh_token"); }
		if (data.grant_type !== undefined) {
			if (data.grant_type !== "client_credentials" || !validSecretRef(data.client_secret)) throw new Error();
			if (data.token_resource !== undefined && typeof data.token_resource !== "string") throw new Error();
		}
		if (typeof data.expires_at !== "number" || !Number.isFinite(data.expires_at)) throw new Error();
		return data;
	} catch { throw new Error("Managed OIDC credential is missing or invalid; run sk login."); }
}
/** Caller holds the per-file lock. Temp file is exclusive, private and flushed before rename. */
export function writeOidcCredential(path: string, record: OidcCredential): void {
	writePrivateFileAtomically(path, JSON.stringify(record) + "\n");
}
/** Private journal path, kept separate from the last validated credential. */
export function oidcPendingFile(path: string): string {
	return `${path.endsWith(".json") ? path.slice(0, -5) : path}.pending.json`;
}
/** Remove an installed, rejected login or stale private journal, or clear it on logout. */
export function discardOidcPending(path: string): void {
	const pending = oidcPendingFile(path);
	try { unlinkSync(pending); syncPrivateDirectory(pending); }
	catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
}
/** Under the profile lock, journal a successful response before inspecting claims or replacing credentials. */
export function persistOidcResponse(path: string, settings: OidcSettings, response: Record<string, unknown>, previous?: OidcCredential, source: "login" | "refresh" = "login", apiResource?: string): OidcCredential {
	const anchor = source === "refresh" ? previous : undefined;
	const pending: OidcCredential = { format: "spellkave-oidc-v1", issuer: settings.issuer, client_id: settings.client_id, resource: settings.resource,
		...(settings.audience_client_pairs ? { audience_client_pairs: settings.audience_client_pairs } : {}),
		access_token: anchor?.access_token ?? "", refresh_token: typeof response.refresh_token === "string" ? response.refresh_token : anchor?.refresh_token ?? "",
		...machineSettings(settings), expires_at: 0, ...(apiResource ? { api_resource: apiResource } : {}), pending_response: response, source, ...(anchor ? { previous_refresh_token: anchor.refresh_token } : {}) };
	writeOidcCredential(oidcPendingFile(path), pending);
	return pending;
}
/** Under the profile lock, install only a validated response; invalid grants remain in the private journal. */
export function validateOidcResponse(path: string, pending: OidcCredential, previous?: OidcCredential): OidcCredential {
	try {
		let validated: OidcCredential;
		if (pending.api_resource && previous && pending.source === "refresh") {
			const api = validateApiAccess(previous, pending.api_resource, pending.pending_response!);
			validated = { ...previous, refresh_token: api.refresh_token,
				api: { resource: api.resource, access_token: api.access_token, expires_at: api.expires_at } };
		} else {
			validated = credentialFromTokens(pending, pending.pending_response!, previous);
			if (pending.source === "refresh" && previous?.api) validated.api = previous.api;
		}
		writeOidcCredential(path, validated);
		discardOidcPending(path);
		return validated;
	} catch (error) {
		const message = `OIDC response validation failed${oidcValidationDescription(error)}; newest refresh token retained privately. Resolve the pending grant or use another --profile.`;
		if (error instanceof OidcValidationError) {
			error.message = message;
			throw error;
		}
		throw new Error(message);
	}
}
/** Under the profile lock, recover only a refresh rotation of the current credential. Login journals are ignored. */
export function recoverOidcPending(path: string, refuseStale = false): OidcCredential | undefined {
	const record = existsSync(path) ? readOidcCredential(path) : undefined;
	const pendingPath = oidcPendingFile(path);
	const pending = existsSync(pendingPath) ? readOidcCredential(pendingPath) : undefined;
	if (pending?.source !== "refresh") return undefined;
	if (record && !record.pending_response && pending.refresh_token === record.refresh_token &&
		(pending.pending_response?.access_token === (pending.api_resource ? record.api?.access_token : record.access_token) ||
			(pending.previous_refresh_token !== record.refresh_token && pending.access_token === record.access_token &&
				pending.issuer === record.issuer && pending.client_id === record.client_id && pending.resource === record.resource))) {
		discardOidcPending(path); return undefined;
	}
	if (record && !record.pending_response && pending.access_token === record.access_token && pending.previous_refresh_token === record.refresh_token
		&& pending.issuer === record.issuer && pending.client_id === record.client_id && pending.resource === record.resource) {
		try { return validateOidcResponse(path, pending, record); }
		catch (error) {
			// A crash can outlast the new access token. Keep the rotation, never the expired access.
			if (!(error instanceof OidcValidationError) || error.reason !== "expired" || !pending.refresh_token ||
				typeof pending.pending_response?.refresh_token !== "string" || pending.pending_response.refresh_token !== pending.refresh_token) throw error;
			const recovered = { ...record, refresh_token: pending.refresh_token };
			if (pending.api_resource) delete recovered.api;
			else recovered.expires_at = 0;
			writeOidcCredential(path, recovered);
			discardOidcPending(path);
			return recovered;
		}
	}
	if (refuseStale) throw new Error("Unrecovered OIDC refresh retained privately. Run sk login with another --profile or sk logout before signing in again.");
	discardOidcPending(path); return undefined;
}
const LOCK_MAX_AGE_MS = 30 * 60_000;
interface LockOwner { pid: number; host: string; owner: string; created_at: number }
function lockOwner(path: string): LockOwner | undefined {
	try { const data = JSON.parse(readFileSync(path, "utf8")); return data && typeof data.owner === "string" && typeof data.host === "string" && Number.isSafeInteger(data.pid) && data.pid > 0 && Number.isFinite(data.created_at) ? data : undefined; } catch { return undefined; }
}
function removeOwnedLock(path: string, owner: string) {
	if (lockOwner(path)?.owner === owner) { try { unlinkSync(path); } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; } }
}
/** Short write/refresh lock, bounded wait, owner-checked unlock and stale-writer recovery. */
export async function withOidcLock<T>(path: string, work: () => Promise<T>, signal?: AbortSignal): Promise<T> {
	mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
	const lock = `${path}.lock`, deadline = Date.now() + 35_000;
	const owner: LockOwner = { pid: process.pid, host: hostname(), owner: randomBytes(24).toString("hex"), created_at: Date.now() };
	for (;;) {
		signal?.throwIfAborted();
		try {
			const fd = openSync(lock, "wx", 0o600);
			try { writeFileSync(fd, JSON.stringify(owner)); } finally { closeSync(fd); }
			break;
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw new Error("Cannot acquire OIDC credential lock.");
			// Serialize stale-lock reapers so two waiters cannot evict each other's new lock.
			const reaper = `${lock}.reap`;
			try {
				const fd = openSync(reaper, "wx", 0o600);
				try {
					writeFileSync(fd, JSON.stringify(owner));
					const held = lockOwner(lock);
					if (held && ((held.host === hostname() && Number.isSafeInteger(held.pid) && held.pid > 0 && privateWriterDead(held.pid)) || Date.now() - held.created_at > LOCK_MAX_AGE_MS)) removeOwnedLock(lock, held.owner);
					else if (!held) { try { if (Date.now() - lstatSync(lock).mtimeMs > LOCK_MAX_AGE_MS) unlinkSync(lock); } catch {} }
				} finally { closeSync(fd); removeOwnedLock(reaper, owner.owner); }
			} catch (error) {
				if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
				const held = lockOwner(reaper);
				if (held && ((held.host === hostname() && privateWriterDead(held.pid)) || Date.now() - held.created_at > LOCK_MAX_AGE_MS)) removeOwnedLock(reaper, held.owner);
				else if (!held) { try { if (Date.now() - lstatSync(reaper).mtimeMs > LOCK_MAX_AGE_MS) unlinkSync(reaper); } catch {} }
			}
			if (Date.now() >= deadline) throw new Error("OIDC credential is in use; retry after the current refresh finishes.");
			await sleep(50, undefined, signal ? { signal } : undefined);
		}
	}
	try { return await work(); }
	finally { removeOwnedLock(lock, owner.owner); }
}
function validSecretRef(ref: unknown): ref is ClientSecretRef {
	if (!ref || typeof ref !== "object") return false;
	const r = ref as Record<string, unknown>;
	return (r.kind === "file" && typeof r.path === "string" && !!r.path && Object.keys(r).every(k => ["kind", "path"].includes(k)))
		|| (r.kind === "env_var" && typeof r.name === "string" && /^[A-Za-z_][A-Za-z0-9_]*$/.test(r.name) && Object.keys(r).every(k => ["kind", "name"].includes(k)));
}
function machineSettings(settings: OidcSettings): Partial<OidcSettings> {
	return settings.grant_type === "client_credentials" ? { grant_type: settings.grant_type, client_secret: settings.client_secret,
		...(settings.token_resource !== undefined ? { token_resource: settings.token_resource } : {}) } : {};
}
function readClientSecret(ref: ClientSecretRef | undefined, env: NodeJS.ProcessEnv): string {
	if (!validSecretRef(ref)) throw new Error("Client credentials require a secret file or environment binding reference.");
	let value: string | undefined;
	try {
		if (ref.kind === "env_var") value = env[ref.name];
		else {
			const fd = openSync(ref.path, constants.O_RDONLY | constants.O_NONBLOCK);
			try {
				const info = fstatSync(fd);
				if (!info.isFile() || info.size > 64 * 1024) throw new Error();
				if (process.platform !== "win32" && (info.mode & 0o077)) throw new Error();
				value = readFileSync(fd, "utf8").replace(/\r?\n$/, "");
			} finally { closeSync(fd); }
		}
		if (!value || value.length > 64 * 1024 || /[\r\n\0]/.test(value)) throw new Error();
		return value;
	} catch { throw new Error("Cannot read client secret. Supply a nonempty private regular file (chmod 600) or an available environment binding."); }
}
/** Fixed refusal type lets the silent synchronous bridge return safe recovery guidance. */
export class ClientCredentialsRefusedError extends Error {
	constructor(code: string) { super(`Client credentials refused (${code}); check the client ID and secret binding, or rotate the secret.`); }
}
/** Client secret travels only in the HTTPS form body, never arguments or diagnostics. */
export async function requestClientCredentials(settings: OidcSettings, env: NodeJS.ProcessEnv = process.env, signal?: AbortSignal): Promise<Record<string, unknown>> {
	const secret = readClientSecret(settings.client_secret, env);
	try {
		const metadata = await discoverOidc(settings.issuer, signal);
		signal?.throwIfAborted();
		return await requestJson(metadata.token_endpoint, new URLSearchParams({ grant_type: "client_credentials", client_id: settings.client_id, client_secret: secret,
			...(settings.token_resource !== undefined ? { resource: settings.token_resource } : {}) }), signal);
	} catch (error) {
		if (error instanceof OidcError) throw new ClientCredentialsRefusedError(error.code);
		throw new Error("Client credentials endpoint unavailable or returned invalid discovery/response. Check the issuer and retry.");
	}
}
/** Request one refresh grant; caller must immediately journal the private response before validation. */
export async function requestOidcRefresh(settings: OidcSettings, refreshToken: string, signal?: AbortSignal, onRequest?: () => void): Promise<Record<string, unknown>> {
	const metadata = await discoverOidc(settings.issuer, signal);
	signal?.throwIfAborted(); onRequest?.();
	return requestJson(metadata.token_endpoint, new URLSearchParams({ grant_type: "refresh_token", refresh_token: refreshToken, client_id: settings.client_id, resource: settings.resource }), signal, 15_000);
}
function validateApiAccess(previous: OidcCredential, resource: string, response: Record<string, unknown>) {
	const api = credentialFromTokens({ ...previous, resource, audience_client_pairs: [] }, response, previous);
	const claims = JSON.parse(Buffer.from(api.access_token.split(".")[1]!, "base64url").toString("utf8"));
	if (claims.client_id !== previous.client_id || claims.aud !== resource) throw new Error("Invalid API audience or client.");
	return api;
}

/** One rotating grant per profile. Journal API rotations against the installed world record. */
export async function resolveApiAccess(path: string, expected: OidcSettings, resource: string, signal: AbortSignal): Promise<string> {
	if (expected.grant_type === "client_credentials") await refreshOidcCredential(path, signal);
	return withOidcLock(path, async () => {
		const current = recoverOidcPending(path, true) ?? readOidcCredential(path);
		if (current.pending_response || current.issuer !== expected.issuer || current.client_id !== expected.client_id ||
			current.resource !== expected.resource || current.grant_type !== expected.grant_type) throw new Error("Login changed.");
		if (current.grant_type === "client_credentials")
			return validateApiAccess(current, current.resource, { ...current }).access_token;
		if (resource === current.resource) throw new Error("API and world audiences must differ.");
		if (current.api?.resource === resource && current.api.expires_at > Date.now() + 60_000)
			return validateApiAccess(current, resource, { ...current.api }).access_token;
		const response = await requestOidcRefresh({ ...current, resource }, current.refresh_token, signal);
		const pending = persistOidcResponse(path, current, response, current, "refresh", resource);
		return validateOidcResponse(path, pending, current).api!.access_token;
	}, signal);
}
/** Fast-path valid credentials; re-read under lock and recover pending grants before refreshing. */
export async function refreshOidcCredential(path: string, signal?: AbortSignal): Promise<void> {
	const current = existsSync(path) ? readOidcCredential(path) : undefined;
	if (current && !current.pending_response && current.expires_at > Date.now() + 60_000) return;
	// Waiting and held-lock budgets are separate: every waiter can outlast a normal holder.
	const total = signal ? AbortSignal.any([signal, AbortSignal.timeout(65_000)]) : AbortSignal.timeout(65_000);
	await withOidcLock(path, async () => {
		const budget = AbortSignal.any([total, AbortSignal.timeout(30_000)]);
		let record = existsSync(path) ? readOidcCredential(path) : undefined;
		if (record && !record.pending_response && record.expires_at > Date.now() + 60_000) return;
		const recovered = recoverOidcPending(path);
		if (recovered && recovered.expires_at > Date.now() + 60_000) return;
		record = recovered ?? record;
		if (!record || record.pending_response) throw new Error("No installed OIDC credential; run sk login again or sk logout.");
		if (record.grant_type === "client_credentials") {
			const data = await requestClientCredentials(record, process.env, budget);
			budget.throwIfAborted();
			// This grant has no rotating refresh token to journal or recover.
			writeOidcCredential(path, credentialFromTokens(record, data, record));
			return;
		}
		const data = await requestOidcRefresh(record, record.refresh_token, budget);
		const saved = persistOidcResponse(path, record, data, record, "refresh");
		budget.throwIfAborted();
		validateOidcResponse(path, saved, record);
	}, total);
}
/** Browser and progress ports supplied only by an interactive CLI host. */
export interface OidcLoginPorts {
	signal?: AbortSignal;
	/** Save each successful grant before token validation. */
	persistResponse?(response: Record<string, unknown>): Promise<OidcCredential>;
	notice(message: { verification_uri: string; user_code?: string }): void;
	openBrowser?(url: string): void;
	/** Injectable clock/wait for offline RFC 8628 polling tests. */
	now?: () => number;
	wait?: (ms: number) => Promise<void>;
}
/** Prefer device authorization; fall back to loopback PKCE only when absent in discovery. */
export async function authorizeOidc(settings: OidcSettings, ports: OidcLoginPorts): Promise<OidcCredential> {
	const metadata = await discoverOidc(settings.issuer, ports.signal);
	const accept = async (data: Record<string, unknown>) => ports.persistResponse ? ports.persistResponse(data) : credentialFromTokens(settings, data);
	if (metadata.device_authorization_endpoint) {
		const data = await requestJson(metadata.device_authorization_endpoint, new URLSearchParams({ client_id: settings.client_id, resource: settings.resource, scope: "openid profile email offline_access" }), ports.signal);
		const device = required(data, "device_code"), user_code = required(data, "user_code"), verification_uri = oidcUrl(required(data, "verification_uri"));
		const now = ports.now ?? Date.now, wait = ports.wait ?? sleep;
		if (typeof data.expires_in !== "number" || data.expires_in <= 0) throw new Error("Invalid OIDC device expiry.");
		let interval = typeof data.interval === "number" && data.interval > 0 ? data.interval : 5;
		const deadline = now() + data.expires_in * 1000;
		ports.notice({ verification_uri, user_code });
		ports.openBrowser?.(data.verification_uri_complete ? oidcUrl(required(data, "verification_uri_complete")) : verification_uri);
		while (now() < deadline) {
			ports.signal?.throwIfAborted();
			await (ports.wait ? wait(interval * 1000) : sleep(interval * 1000, undefined, ports.signal ? { signal: ports.signal } : undefined));
			ports.signal?.throwIfAborted();
			if (now() >= deadline) break;
			try {
				return await accept(await requestJson(metadata.token_endpoint, new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:device_code", device_code: device, client_id: settings.client_id, resource: settings.resource }), ports.signal ? AbortSignal.any([ports.signal, AbortSignal.timeout(Math.max(1, Math.min(15_000, deadline - now())))]) : AbortSignal.timeout(Math.max(1, Math.min(15_000, deadline - now())))));
			} catch (error) {
				if (error instanceof OidcError && error.code === "authorization_pending") continue;
				if (error instanceof OidcError && error.code === "slow_down") { interval += 5; continue; }
				throw error;
			}
		}
		throw new OidcError("expired_token");
	}
	if (!metadata.authorization_endpoint) throw new Error("OIDC provider offers neither device nor browser authorization.");
	return loopback(settings, metadata, ports);
}
async function loopback(settings: OidcSettings, metadata: Discovery, ports: OidcLoginPorts): Promise<OidcCredential> {
	const verifier = randomBytes(32).toString("base64url"), state = randomBytes(32).toString("base64url");
	let succeed!: (code: string) => void, fail!: (error: Error) => void;
	const callback = new Promise<string>((resolve, reject) => { succeed = resolve; fail = reject; });
	const server = createServer((req, res) => {
		const u = new URL(req.url ?? "/", "http://127.0.0.1");
		res.setHeader("Content-Type", "text/plain"); res.setHeader("Cache-Control", "no-store");
		if (u.pathname !== "/") { res.writeHead(404).end("Not found."); return; }
		if (req.method !== "GET" || u.searchParams.get("state") !== state) { res.writeHead(400).end("Invalid callback."); return; }
		if (u.searchParams.has("error")) { res.end("Sign-in refused. Return to the terminal."); fail(new Error("Browser authorization refused.")); return; }
		const code = u.searchParams.get("code");
		if (!code) { res.writeHead(400).end("Missing authorization code."); return; }
		res.end("Sign-in received. Return to the terminal."); succeed(code);
	});
	await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
	const timer = setTimeout(() => fail(new Error("Browser sign-in timed out.")), 300_000);
	const abort = () => fail(new Error("Browser sign-in cancelled."));
	ports.signal?.addEventListener("abort", abort, { once: true });
	if (ports.signal?.aborted) abort();
	try {
		const address = server.address();
		if (!address || typeof address === "string") throw new Error("Cannot open loopback callback.");
		const redirect_uri = `http://127.0.0.1:${address.port}/`, url = new URL(metadata.authorization_endpoint!);
		for (const [k,v] of Object.entries({ response_type: "code", client_id: settings.client_id, redirect_uri, scope: "openid profile email offline_access", resource: settings.resource, state, code_challenge_method: "S256", code_challenge: createHash("sha256").update(verifier).digest("base64url") })) url.searchParams.set(k,v);
		ports.notice({ verification_uri: url.href }); ports.openBrowser?.(url.href);
		const code = await callback;
		const data = await requestJson(metadata.token_endpoint, new URLSearchParams({ grant_type: "authorization_code", client_id: settings.client_id, resource: settings.resource, code, redirect_uri, code_verifier: verifier }), ports.signal);
		return ports.persistResponse ? await ports.persistResponse(data) : credentialFromTokens(settings, data);
	} finally { ports.signal?.removeEventListener("abort", abort); clearTimeout(timer); server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); }
}
