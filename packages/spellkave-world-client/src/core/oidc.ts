/** Node-only public-client OIDC transport and managed credential storage. */
import { createHash, randomBytes } from "node:crypto";
import { closeSync, mkdirSync, openSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { createServer } from "node:http";
import { writePrivateFileAtomically } from "./private-file.ts";
import { worldIdentityFromAccessToken } from "./world-identity.ts";

/** Managed credential discriminator; ordinary bearer files remain unchanged. */
export const OIDC_FILE_PREFIX = '{"format":"spellkave-oidc-v1",';
/** Public OAuth client and resource configuration. */
export interface OidcSettings { issuer: string; client_id: string; resource: string }
/** Private token record; never render or put in profile TOML. */
export interface OidcCredential extends OidcSettings {
	format: "spellkave-oidc-v1"; access_token: string; refresh_token: string; expires_at: number;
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
export async function discoverOidc(issuer: string): Promise<Discovery> {
	oidcUrl(issuer);
	const data = await requestJson(`${issuer.replace(/\/$/, "")}/.well-known/openid-configuration`);
	if (data.issuer !== issuer) throw new Error("OIDC discovery issuer mismatch.");
	const token_endpoint = oidcUrl(required(data, "token_endpoint"));
	return { issuer, token_endpoint,
		...(data.authorization_endpoint === undefined ? {} : { authorization_endpoint: oidcUrl(required(data, "authorization_endpoint")) }),
		...(data.device_authorization_endpoint === undefined ? {} : { device_authorization_endpoint: oidcUrl(required(data, "device_authorization_endpoint")) }) };
}
/** Redacted OAuth error carrying only a bounded protocol error code. */
export class OidcError extends Error {
	readonly code: string;
	constructor(code: string) { super(`OIDC provider refused the request (${code}).`); this.code = code; }
}
function required(data: Record<string, unknown>, key: string): string {
	const value = data[key];
	if (typeof value !== "string" || !value) throw new Error(`OIDC response missing ${key}.`);
	return value;
}
async function requestJson(url: string, form?: URLSearchParams, signal?: AbortSignal): Promise<Record<string, unknown>> {
	let response: Response;
	try {
		response = await fetch(oidcUrl(url), { redirect: "error", signal: signal ?? AbortSignal.timeout(20_000),
			...(form === undefined ? {} : { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: form }) });
	} catch { throw new Error("OIDC endpoint unreachable or request timed out."); }
	let data: Record<string, unknown>;
	try { data = await response.json() as Record<string, unknown>; if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error(); }
	catch { throw new Error("OIDC endpoint returned an invalid response."); }
	if (!response.ok) {
		// Provider descriptions may echo credentials; expose only registered OAuth codes.
		const code = typeof data.error === "string" && /^[a-z_]{1,60}$/.test(data.error) ? data.error : "request_failed";
		throw new OidcError(code);
	}
	return data;
}
/** Check identity continuity, audience and expiry before persisting returned tokens. */
export function credentialFromTokens(settings: OidcSettings, data: Record<string, unknown>, previous?: OidcCredential): OidcCredential {
	const access_token = required(data, "access_token");
	const identity = worldIdentityFromAccessToken(access_token);
	if (identity.iss !== settings.issuer || (previous && worldIdentityFromAccessToken(previous.access_token).key !== identity.key))
		throw new Error("OIDC token identity changed or issuer mismatched.");
	const claims = JSON.parse(Buffer.from(access_token.split(".")[1]!, "base64url").toString("utf8"));
	if (!(claims.aud === settings.resource || (Array.isArray(claims.aud) && claims.aud.includes(settings.resource))))
		throw new Error("OIDC access token audience does not match the requested resource.");
	if (typeof claims.exp !== "number" || !Number.isFinite(claims.exp) || claims.exp * 1000 <= Date.now())
		throw new Error("OIDC access token has no valid future expiry.");
	const refresh_token = data.refresh_token === undefined && previous ? previous.refresh_token : required(data, "refresh_token");
	return { format: "spellkave-oidc-v1", ...settings, access_token, refresh_token, expires_at: claims.exp * 1000 };
}
/** Read a managed private record, reporting no file contents on failure. */
export function readOidcCredential(path: string): OidcCredential {
	try {
		const raw = readFileSync(path, "utf8");
		if (!raw.startsWith(OIDC_FILE_PREFIX)) throw new Error();
		const data = JSON.parse(raw);
		for (const key of ["issuer", "client_id", "resource", "access_token", "refresh_token"]) required(data, key);
		if (typeof data.expires_at !== "number" || !Number.isFinite(data.expires_at)) throw new Error();
		return data;
	} catch { throw new Error("Managed OIDC credential is missing or invalid; run sk login."); }
}
/** Caller holds the per-file lock. Temp file is exclusive, private and flushed before rename. */
export function writeOidcCredential(path: string, record: OidcCredential): void {
	writePrivateFileAtomically(path, JSON.stringify(record) + "\n");
}
/** Login, logout and rotation serialize on the same lock. Crash leftovers fail closed. */
export async function withOidcLock<T>(path: string, work: () => Promise<T>): Promise<T> {
	mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
	const lock = `${path}.lock`, deadline = Date.now() + 30_000;
	let fd: number;
	for (;;) {
		try { fd = openSync(lock, "wx", 0o600); break; }
		catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw new Error("Cannot acquire OIDC credential lock.");
			if (Date.now() >= deadline) throw new Error("OIDC credential is locked; retry after the other process exits. A crash may require removing the stale .lock file.");
			await sleep(50);
		}
	}
	try { writeFileSync(fd, String(process.pid)); return await work(); }
	finally { closeSync(fd); unlinkSync(lock); }
}
/** Re-read under lock and atomically persist refresh rotation before releasing it. */
export async function refreshOidcCredential(path: string): Promise<void> {
	await withOidcLock(path, async () => {
		const record = readOidcCredential(path);
		if (record.expires_at > Date.now() + 60_000) return;
		const metadata = await discoverOidc(record.issuer);
		const data = await requestJson(metadata.token_endpoint, new URLSearchParams({ grant_type: "refresh_token", refresh_token: record.refresh_token, client_id: record.client_id, resource: record.resource }));
		writeOidcCredential(path, credentialFromTokens(record, data, record));
	});
}
/** Browser and progress ports supplied only by an interactive CLI host. */
export interface OidcLoginPorts {
	notice(message: { verification_uri: string; user_code?: string }): void;
	openBrowser?(url: string): void;
	/** Injectable clock/wait for offline RFC 8628 polling tests. */
	now?: () => number;
	wait?: (ms: number) => Promise<void>;
}
/** Prefer device authorization; fall back to loopback PKCE only when absent in discovery. */
export async function authorizeOidc(settings: OidcSettings, ports: OidcLoginPorts): Promise<OidcCredential> {
	const metadata = await discoverOidc(settings.issuer);
	if (metadata.device_authorization_endpoint) {
		const data = await requestJson(metadata.device_authorization_endpoint, new URLSearchParams({ client_id: settings.client_id, resource: settings.resource, scope: "openid profile email offline_access" }));
		const device = required(data, "device_code"), user_code = required(data, "user_code"), verification_uri = oidcUrl(required(data, "verification_uri"));
		const now = ports.now ?? Date.now, wait = ports.wait ?? sleep;
		if (typeof data.expires_in !== "number" || data.expires_in <= 0) throw new Error("Invalid OIDC device expiry.");
		let interval = typeof data.interval === "number" && data.interval > 0 ? data.interval : 5;
		const deadline = now() + data.expires_in * 1000;
		ports.notice({ verification_uri, user_code });
		ports.openBrowser?.(data.verification_uri_complete ? oidcUrl(required(data, "verification_uri_complete")) : verification_uri);
		while (now() < deadline) {
			await wait(interval * 1000);
			if (now() >= deadline) break;
			try {
				return credentialFromTokens(settings, await requestJson(metadata.token_endpoint, new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:device_code", device_code: device, client_id: settings.client_id, resource: settings.resource }), AbortSignal.timeout(Math.max(1, Math.min(20_000, deadline - now())))));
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
		if (req.method !== "GET" || u.pathname !== "/callback" || u.searchParams.get("state") !== state) { res.writeHead(400).end("Invalid callback."); return; }
		if (u.searchParams.has("error")) { res.end("Sign-in refused. Return to the terminal."); fail(new Error("Browser authorization refused.")); return; }
		const code = u.searchParams.get("code");
		if (!code) { res.writeHead(400).end("Missing authorization code."); return; }
		res.end("Sign-in received. Return to the terminal."); succeed(code);
	});
	await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
	const timer = setTimeout(() => fail(new Error("Browser sign-in timed out.")), 300_000);
	try {
		const address = server.address();
		if (!address || typeof address === "string") throw new Error("Cannot open loopback callback.");
		const redirect_uri = `http://127.0.0.1:${address.port}/callback`, url = new URL(metadata.authorization_endpoint!);
		for (const [k,v] of Object.entries({ response_type: "code", client_id: settings.client_id, redirect_uri, scope: "openid profile email offline_access", resource: settings.resource, state, code_challenge_method: "S256", code_challenge: createHash("sha256").update(verifier).digest("base64url") })) url.searchParams.set(k,v);
		ports.notice({ verification_uri: url.href }); ports.openBrowser?.(url.href);
		const code = await callback;
		return credentialFromTokens(settings, await requestJson(metadata.token_endpoint, new URLSearchParams({ grant_type: "authorization_code", client_id: settings.client_id, resource: settings.resource, code, redirect_uri, code_verifier: verifier })));
	} finally { clearTimeout(timer); server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); }
}
