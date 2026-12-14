/** Shared Node profile operations. Interactive authorization is supplied by the CLI host. */
import { existsSync, statSync, unlinkSync } from "node:fs";
import { readLoginSeed } from "./login-seed.ts";
import { Type } from "typebox";
import { isOperationError, defineOperation, OperationError } from "@spellkave/tool-contracts/operation";
import { checkedPersonaStateDir, checkedProfileFile, serializePersonaProfile, worldIdentityFromAccessToken, type PersonaProfile } from "@spellkave/world-client";
import { loadProfileFromDisk, resolveCliPaths, writePrivateFileAtomically } from "@spellkave/world-client/node";
import { authorizeOidc, OidcError, oidcValidationDescription, recoverOidcPending, credentialFromTokens, requestOidcRefresh, readOidcCredential, withOidcLock, persistOidcResponse, validateOidcResponse, discardOidcPending, oidcPendingFile, type OidcLoginPorts } from "@spellkave/world-client/oidc";

// Default the public hosted client and resource only for this exact issuer.
const DEFAULT_LOGIN = {
	issuer: "https://faithful-century-17.authkit.app",
	client_id: "client_01M9NBEWJH5S2K199EMY2NFKMP",
	resource: "https://world.spellkave.com",
};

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
		login: defineOperation({ name: "login", description: "Sign in to a profile with a public OIDC client", world: "none",
			parameters: Type.Object({ profile: Type.String({ minLength: 1 }), issuer: Type.Optional(Type.String({ minLength: 1 })), client_id: Type.Optional(Type.String({ minLength: 1 })), audience: Type.Optional(Type.String({ minLength: 1 })), no_browser: Type.Optional(Type.Boolean()), force: Type.Optional(Type.Boolean({ description: "Allow replacing an existing signed-in identity; reports the previous issuer and subject" })), seed_file: Type.Optional(Type.String({ minLength: 1, description: "Private refresh seed JSON file, or - for stdin; consumes one grant without a browser" })) }, { additionalProperties: false }),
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
					const seed = params.seed_file ? await readLoginSeed(params.seed_file, signal, [paths.profile, paths.credential, oidcPendingFile(paths.credential)]) : undefined;
					const issuer = seed?.issuer ?? params.issuer ?? existing?.login?.issuer ?? DEFAULT_LOGIN.issuer;
					const hosted = !seed && issuer === DEFAULT_LOGIN.issuer ? DEFAULT_LOGIN : undefined;
					const client_id = seed?.client_id ?? params.client_id ?? existing?.login?.client_id ?? hosted?.client_id;
					const resource = seed?.resource ?? params.audience ?? existing?.login?.audience ?? hosted?.resource;
					if (!issuer || !client_id || !resource) throw new OperationError("configuration", seed ? "Seed import requires resource in the seed, --audience or the profile's [login] audience." : "A custom issuer requires --client-id and --audience (or the profile's [login] client_id and audience).");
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
					const install = (data: Record<string, unknown>, current: PersonaProfile | undefined) => {
						prepareLogin();
						const stored = existsSync(paths.credential) ? readOidcCredential(paths.credential) : undefined;
						const previous = stored?.pending_response ? undefined : stored;
						const profile: PersonaProfile = { connection: current?.connection ?? { url: "", db: "" }, identity: { ...current?.identity, credential: { kind: "file", path: paths.credential } }, defaults: current?.defaults ?? {}, login: { issuer, client_id, audience: resource } };
						const pending = persistOidcResponse(paths.credential, { issuer, client_id, resource }, data, undefined, "login");
						signal.throwIfAborted();
						let validated;
						try {
							const candidate = credentialFromTokens({ issuer, client_id, resource }, data);
							if (previous) {
								const old = worldIdentityFromAccessToken(previous.access_token), next = worldIdentityFromAccessToken(candidate.access_token);
								if (old.key !== next.key) {
									if (!params.force) throw new OperationError("configuration", `Login would replace issuer ${old.iss}, subject ${old.sub}. Use another --profile or --force to approve replacing that identity.` + (seed ? " This seed grant was consumed; approve a new grant before retrying." : ""));
									replacedIdentity = { issuer: old.iss, subject: old.sub };
								}
							}
							validated = validateOidcResponse(paths.credential, pending);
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
					const record = seed ? await withOidcLock(paths.credential, async () => {
						const current = readProfile(); refuseNonOidc(current); checkDestination(); checkSeedSettings(current);
						prepareLogin();
						const data = await requestOidcRefresh({ issuer, client_id, resource }, seed.refresh_token, signal, () => { seedRequestSent = true; });
						seedConsumed = true;
						return install(data, current);
					}, signal) : await authorizeOidc({ issuer, client_id, resource }, { ...ports, signal,
						...(params.no_browser ? { openBrowser: undefined } : {}),
						persistResponse: data => withOidcLock(paths.credential, async () => {
							const current = readProfile(); refuseNonOidc(current); checkDestination();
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
