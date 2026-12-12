/** Shared Node profile operations. Interactive authorization is supplied by the CLI host. */
import { existsSync, statSync, unlinkSync } from "node:fs";
import { Type } from "typebox";
import { defineOperation, OperationError } from "@spellkave/tool-contracts/operation";
import { checkedPersonaStateDir, checkedProfileFile, serializePersonaProfile, worldIdentityFromAccessToken, type PersonaProfile } from "@spellkave/world-client";
import { loadProfileFromDisk, resolveCliPaths, writePrivateFileAtomically } from "@spellkave/world-client/node";
import { authorizeOidc, readOidcCredential, withOidcLock, persistOidcResponse, validateOidcResponse, discardOidcPending, type OidcLoginPorts } from "@spellkave/world-client/oidc";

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
			parameters: Type.Object({ profile: Type.String({ minLength: 1 }), issuer: Type.Optional(Type.String({ minLength: 1 })), client_id: Type.Optional(Type.String({ minLength: 1 })), audience: Type.Optional(Type.String({ minLength: 1 })), no_browser: Type.Optional(Type.Boolean()) }, { additionalProperties: false }),
			async run(params, { host, signal }) {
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
					const issuer = params.issuer ?? existing?.login?.issuer ?? DEFAULT_LOGIN.issuer;
					const hosted = issuer === DEFAULT_LOGIN.issuer ? DEFAULT_LOGIN : undefined;
					const client_id = params.client_id ?? existing?.login?.client_id ?? hosted?.client_id;
					const resource = params.audience ?? existing?.login?.audience ?? hosted?.resource;
					if (!client_id || !resource) throw new OperationError("configuration", "A custom issuer requires --client-id and --audience (or the profile's [login] client_id and audience).");
					const record = await authorizeOidc({ issuer, client_id, resource }, { ...ports, signal,
						...(params.no_browser ? { openBrowser: undefined } : {}),
						persistResponse: data => withOidcLock(paths.credential, async () => {
							const current = readProfile(); refuseNonOidc(current); checkDestination();
							const pending = persistOidcResponse(paths.credential, { issuer, client_id, resource }, data);
							signal.throwIfAborted();
							let validated;
							try { validated = validateOidcResponse(paths.credential, pending); }
							catch {
								discardOidcPending(paths.credential);
								throw new OperationError("configuration", "OIDC login response validation failed; previous login kept. Retry sk login.");
							}
							const profile: PersonaProfile = { connection: current?.connection ?? { url: "", db: "" }, identity: { ...current?.identity, credential: { kind: "file", path: paths.credential } }, defaults: current?.defaults ?? {}, login: { issuer, client_id, audience: resource } };
							try { writeProfile(paths.profile, profile); }
							catch { throw new OperationError("filesystem", "Tokens saved privately, but profile writing failed. Retry sk login to finish configuration."); }
							return validated;
						}),
					});
					const identity = worldIdentityFromAccessToken(record.access_token);
					return { kind: "ok" as const, value: { profile: params.profile, signed_in: true, expires_at: new Date(record.expires_at).toISOString(), issuer: identity.iss, subject: identity.sub, identity_source: "world_handshake" } };
				} catch (error) {
					if (error instanceof OperationError) throw error;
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
