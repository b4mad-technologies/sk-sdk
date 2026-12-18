/** Shared Node profile operations. Interactive authorization is supplied by the CLI host. */
import { existsSync, realpathSync, statSync, unlinkSync } from "node:fs";
import { resolve } from "node:path";
import { readLoginSeed } from "./login-seed.ts";
import { Type } from "typebox";
import { isOperationError, defineOperation, OperationError } from "@spellkave/tool-contracts/operation";
import { checkedPersonaStateDir, checkedProfileFile, serializePersonaProfile, worldIdentityFromAccessToken, type PersonaProfile } from "@spellkave/world-client";
import { loadProfileFromDisk, resolveCliPaths, writePrivateFileAtomically } from "@spellkave/world-client/node";
import { HOSTED_OIDC_LOGIN, requestClientCredentials, writeOidcCredential, authorizeOidc, OidcError, oidcValidationDescription, recoverOidcPending, credentialFromTokens, requestOidcRefresh, readOidcCredential, withOidcLock, persistOidcResponse, validateOidcResponse, discardOidcPending, oidcPendingFile, type OidcSettings, type OidcLoginPorts } from "@spellkave/world-client/oidc";

// Default the public hosted client and resource only for this exact issuer.
const DEFAULT_LOGIN = HOSTED_OIDC_LOGIN;

// A device approval can return the environment audience even with a world resource.
// Only use that response as the source of a refresh grant, never as world access.
function needsWorldRefresh(settings: OidcSettings, data: Record<string, unknown>) {
	if (settings.resource !== DEFAULT_LOGIN.resource || !new URL(settings.issuer).hostname.endsWith(".authkit.app")) return false;
	try {
		const claims = JSON.parse(Buffer.from(String(data.access_token).split(".")[1]!, "base64url").toString("utf8"));
		return claims.iss === settings.issuer && claims.client_id === settings.client_id &&
			typeof claims.aud === "string" && claims.aud.startsWith("client_") && typeof data.refresh_token === "string" && !!data.refresh_token;
	} catch { return false; }
}

/** Stable destinations shared by login, logout, status and credential refresh. */
export function loginProfilePaths(name: string, env: NodeJS.ProcessEnv) {
	const paths = resolveCliPaths({ env });
	return { profile: checkedProfileFile(paths, name), credential: `${checkedPersonaStateDir(paths, name)}/oidc.json` };
}
function writeProfile(path: string, profile: PersonaProfile) {
	writePrivateFileAtomically(path, serializePersonaProfile(profile), existsSync(path) ? statSync(path).mode & 0o7777 : 0o600);
}
/** Local state only; this read never refreshes or contacts the provider. */
export function loginProfileStatus(name: string, env: NodeJS.ProcessEnv) {
	const paths = loginProfilePaths(name, env);
	if (!existsSync(paths.profile)) return { profile: name, signed_in: false, expires_at: null };
	const profile = loadProfileFromDisk(paths.profile);
	if (!profile.login || profile.identity.credential?.kind !== "file" || profile.identity.credential.path !== paths.credential)
		return { profile: name, signed_in: false, expires_at: null };
	if (!existsSync(paths.credential)) return { profile: name, signed_in: false, expires_at: null };
	const record = readOidcCredential(paths.credential);
	if (record.pending_response) return { profile: name, signed_in: false, expires_at: null };
	return { profile: name, signed_in: true, expires_at: new Date(record.expires_at).toISOString(), expired: record.expires_at <= Date.now() };
}
/** Build login/logout operations with explicit interactive browser and progress ports. */
export function createLoginOperations(ports: OidcLoginPorts) {
	return {
		login: defineOperation({ name: "login", description: "Sign in to a profile with OIDC or machine client credentials", world: "none",
			parameters: Type.Object({ profile: Type.String({ minLength: 1 }), issuer: Type.Optional(Type.String({ minLength: 1 })), client_id: Type.Optional(Type.String({ minLength: 1 })), audience: Type.Optional(Type.String({ minLength: 1 })), no_browser: Type.Optional(Type.Boolean()),
				client_credentials: Type.Optional(Type.Boolean({ description: "Use a machine application, without a browser or refresh token" })),
				client_secret_file: Type.Optional(Type.String({ minLength: 1, description: "Private secret file path; never a secret value" })),
				client_secret_env: Type.Optional(Type.String({ pattern: "^[A-Za-z_][A-Za-z0-9_]*$", description: "Name of an environment variable supplied by a secret binding" })),
				resource: Type.Optional(Type.String({ minLength: 1, description: "Optional machine OAuth resource request, independent of --audience" })), force: Type.Optional(Type.Boolean({ description: "Allow replacing an existing signed-in identity; reports the previous issuer and subject" })), seed_file: Type.Optional(Type.String({ minLength: 1, description: "Private refresh seed JSON file, or - for stdin; consumes one grant without a browser" })) }, { additionalProperties: false }),
			async run(params, { host, signal, progress }) {
				let seedRequestSent = false, seedConsumed = false;
				try {
					const paths = loginProfilePaths(params.profile, host.env);
					const readProfile = () => {
						try { return existsSync(paths.profile) ? loadProfileFromDisk(paths.profile) : undefined; }
						catch { throw new OperationError("configuration", "Cannot read the selected profile. Repair its TOML or choose another --profile."); }
					};
					const refuseNonOidc = (profile: PersonaProfile | undefined) => {
						const ref = profile?.identity.credential;
						if (profile && !(profile.login && (!ref || (ref.kind === "file" && ref.path === paths.credential))))
							throw new OperationError("configuration", "Profile already has a non-OIDC credential. Choose another --profile; existing credentials are never overwritten by login.");
					};
					const checkDestination = () => {
						if (existsSync(paths.credential)) {
							try { readOidcCredential(paths.credential); }
							catch { throw new OperationError("configuration", "Private credential destination is not managed OIDC storage. Choose another --profile."); }
						}
					};
					const existing = readProfile(); refuseNonOidc(existing); checkDestination();
					const machine = params.client_credentials ?? (existing?.login?.grant_type === "client_credentials");
					if (params.client_secret_file && params.client_secret_env) throw new OperationError("configuration", "Choose one client secret source: --client-secret-file or --client-secret-env.");
					if ((machine && (params.seed_file || params.no_browser)) || (!machine && (params.client_secret_file || params.client_secret_env || params.resource)))
						throw new OperationError("configuration", "Client credentials use a secret reference and optional resource; seed and browser flags cannot be combined with this flow.");
					let clientSecret = params.client_secret_file ? { kind: "file" as const, path: resolve(params.client_secret_file) }
						: params.client_secret_env ? { kind: "env_var" as const, name: params.client_secret_env } : machine ? existing?.login?.client_secret : undefined;
					if (machine && !clientSecret) throw new OperationError("configuration", "Client credentials require --client-secret-file or --client-secret-env (or profile [login].client_secret).");
					if (clientSecret?.kind === "file") {
						clientSecret = { kind: "file", path: resolve(clientSecret.path) };
						const canonical = (path: string) => { try { return realpathSync(path); } catch { return resolve(path); } };
						const source = canonical(clientSecret.path);
						if ([paths.profile, paths.credential, oidcPendingFile(paths.credential)].some(path => source === canonical(path) || source.startsWith(`${canonical(path)}.`)))
							throw new OperationError("configuration", "Client secret input must be separate from managed profile and credential files.");
					}
					const seed = params.seed_file ? await readLoginSeed(params.seed_file, signal, [paths.profile, paths.credential, oidcPendingFile(paths.credential)]) : undefined;
					const issuer = seed?.issuer ?? params.issuer ?? existing?.login?.issuer ?? DEFAULT_LOGIN.issuer;
					const hosted = !seed && !machine && issuer === DEFAULT_LOGIN.issuer ? DEFAULT_LOGIN : undefined;
					const client_id = seed?.client_id ?? params.client_id ?? existing?.login?.client_id ?? hosted?.client_id;
					const resource = seed?.resource ?? params.audience ?? existing?.login?.audience ?? hosted?.resource;
					if (!issuer || !client_id || !resource) throw new OperationError("configuration", machine ? "Client credentials require --client-id and --audience (or profile [login] settings)." : seed ? "Seed import requires resource in the seed, --audience or the profile's [login] audience." : "A custom issuer requires --client-id and --audience (or the profile's [login] client_id and audience).");
					if (!machine && /^client_/.test(resource) && new URL(issuer).hostname.endsWith(".authkit.app"))
						throw new OperationError("configuration", "A person needs a refreshable world URL for --audience (https://world.spellkave.com on hosted worlds). An environment client ID cannot be used as the refresh resource.");
					const settings: OidcSettings = { issuer, client_id, resource, ...(machine ? { grant_type: "client_credentials" as const, client_secret: clientSecret,
						...((params.resource ?? existing?.login?.resource) !== undefined ? { token_resource: params.resource ?? existing?.login?.resource } : {}) } : {}) };
					const checkSeedSettings = (profile: PersonaProfile | undefined) => {
						if (!seed) return;
						if ((params.issuer !== undefined && params.issuer !== issuer) || (params.client_id !== undefined && params.client_id !== client_id) || (params.audience !== undefined && params.audience !== resource)
							|| (profile?.login && (profile.login.issuer !== issuer || profile.login.client_id !== client_id || profile.login.audience !== resource)))
							throw new OperationError("configuration", "Seed settings conflict with login flags or the profile's issuer, client ID or audience. Choose another --profile or a matching seed.");
					};
					checkSeedSettings(existing);
					const prepareLogin = () => {
						const pendingPath = oidcPendingFile(paths.credential);
						if (existsSync(pendingPath) && readOidcCredential(pendingPath).source !== "refresh") {
							discardOidcPending(paths.credential);
							progress?.({ message: "Discarded an unfinished login grant. This command starts a new login; a previously used seed may be spent, so approve a fresh grant before importing again." });
						}
						recoverOidcPending(paths.credential, true);
					};
					let replacedIdentity: { issuer: string; subject: string } | undefined;
					const install = (data: Record<string, unknown>, current: PersonaProfile | undefined, initial?: Record<string, unknown>) => {
						if (!initial) prepareLogin();
						const stored = existsSync(paths.credential) ? readOidcCredential(paths.credential) : undefined;
						const previous = stored?.pending_response ? undefined : stored;
						const profile: PersonaProfile = { connection: current?.connection ?? { url: "", db: "" }, identity: { ...current?.identity, credential: { kind: "file", path: paths.credential } }, defaults: current?.defaults ?? {}, login: { issuer, client_id, audience: resource, ...(current?.login?.api_url && current.login.issuer === issuer ? { api_url: current.login.api_url } : {}), ...(machine ? { grant_type: "client_credentials" as const, client_secret: clientSecret,
							...(settings.token_resource !== undefined ? { resource: settings.token_resource } : {}) } : {}) } };
						const pending = machine ? undefined : persistOidcResponse(paths.credential, settings, data, undefined, "login");
						signal.throwIfAborted();
						let validated;
						try {
							const candidate = credentialFromTokens(initial ? { ...settings, audience_client_pairs: [] } : settings, data);
							if (initial && worldIdentityFromAccessToken(String(initial.access_token)).key !== worldIdentityFromAccessToken(candidate.access_token).key)
								throw new OperationError("configuration", "World refresh changed the signed-in identity. Retry sk login.");
							if (previous) {
								const old = worldIdentityFromAccessToken(previous.access_token), next = worldIdentityFromAccessToken(candidate.access_token);
								if (old.key !== next.key) {
									if (!params.force) throw new OperationError("configuration", `Login would replace issuer ${old.iss}, subject ${old.sub}. Use another --profile or --force to approve replacing that identity.` + (seed ? " This seed grant was consumed; approve a new grant before retrying." : ""));
									replacedIdentity = { issuer: old.iss, subject: old.sub };
								}
							}
							if (machine) { writeOidcCredential(paths.credential, candidate); validated = candidate; }
							else validated = validateOidcResponse(paths.credential, pending!);
						}
						catch (error) {
							discardOidcPending(paths.credential);
							if (isOperationError(error)) throw error;
							throw new OperationError("configuration", `OIDC login response validation failed${oidcValidationDescription(error)}; previous login kept. Retry sk login.` + (seed ? " The seed grant was consumed; obtain a new grant before retrying." : ""));
						}
						try { writeProfile(paths.profile, profile); }
						catch { throw new OperationError("filesystem", "Tokens saved privately, but profile writing failed. Retry sk login to finish configuration." + (seed ? " The seed grant was consumed; obtain a new grant before retrying." : "")); }
						return validated;
					};
					if (!seed) await withOidcLock(paths.credential, async () => prepareLogin(), signal);
					const record = machine ? await withOidcLock(paths.credential, async () => {
						const current = readProfile(); refuseNonOidc(current); checkDestination(); prepareLogin();
						const data = await requestClientCredentials(settings, host.env, signal);
						return install(data, current);
					}, signal) : seed ? await withOidcLock(paths.credential, async () => {
						const current = readProfile(); refuseNonOidc(current); checkDestination(); checkSeedSettings(current);
						prepareLogin();
						const data = await requestOidcRefresh({ issuer, client_id, resource }, seed.refresh_token, signal, () => { seedRequestSent = true; });
						seedConsumed = true;
						return install(data, current);
					}, signal) : await authorizeOidc({ issuer, client_id, resource }, { ...ports, signal,
						...(params.no_browser ? { openBrowser: undefined } : {}),
						persistResponse: data => withOidcLock(paths.credential, async () => {
							const current = readProfile(); refuseNonOidc(current); checkDestination();
							if (needsWorldRefresh(settings, data)) {
								prepareLogin();
								persistOidcResponse(paths.credential, settings, data);
								const rotated = await requestOidcRefresh(settings, data.refresh_token as string, signal);
								return install(rotated, current, data);
							}
							return install(data, current);
						}, signal),
					});
					const identity = worldIdentityFromAccessToken(record.access_token);
					return { kind: "ok" as const, value: { profile: params.profile, signed_in: true, expires_at: new Date(record.expires_at).toISOString(), issuer: identity.iss, subject: identity.sub, identity_source: "world_handshake", ...(seed ? { seed_consumed: true } : {}), ...(replacedIdentity ? { replaced_identity: replacedIdentity } : {}) } };
				} catch (error) {
					if (seedRequestSent && (signal.aborted || (!seedConsumed && !(error instanceof OidcError)))) {
						throw new OperationError("configuration", "Seed request interrupted; the seed may be spent. Run sk login again with a fresh grant, or sk logout to discard stored tokens.");
					}
					if (isOperationError(error)) throw error;
					// Network errors are already redacted; filesystem errors never leave this boundary.
					const message = error instanceof Error && !('code' in error && typeof error.code === "string" && error.code.startsWith("E")) ? error.message : "Cannot update the private login profile.";
					throw new OperationError("configuration", message);
				}
			},
		}),
		logout: defineOperation({ name: "logout", description: "Delete a profile's stored OIDC tokens", world: "none",
			parameters: Type.Object({ profile: Type.String({ minLength: 1 }) }, { additionalProperties: false }),
			async run({ profile }, { host }) {
				try {
					const paths = loginProfilePaths(profile, host.env);
					await withOidcLock(paths.credential, async () => { if (existsSync(paths.credential)) unlinkSync(paths.credential); discardOidcPending(paths.credential); });
					return { kind: "ok" as const, value: { profile, signed_in: false, expires_at: null } };
				} catch { throw new OperationError("filesystem", "Cannot delete private login tokens; profile kept."); }
			},
		}),
	};
}
