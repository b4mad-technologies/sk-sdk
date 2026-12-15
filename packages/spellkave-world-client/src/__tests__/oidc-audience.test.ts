import { afterEach, expect, it, vi } from "vitest";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { HOSTED_OIDC_LOGIN, credentialFromTokens, readOidcCredential, refreshOidcCredential, oidcPendingFile, writeOidcCredential, type OidcSettings } from "../core/oidc.ts";

// Deliberately omit the optional policy, as in credentials saved before this change.
const hosted: OidcSettings = { issuer: HOSTED_OIDC_LOGIN.issuer, client_id: HOSTED_OIDC_LOGIN.client_id, resource: HOSTED_OIDC_LOGIN.resource };
const environment = HOSTED_OIDC_LOGIN.audience_client_pairs[0].audience;
const roots: string[] = [];
afterEach(() => { roots.splice(0).forEach(root => rmSync(root, { recursive: true, force: true })); vi.restoreAllMocks(); });
function path() { const root = mkdtempSync(join(tmpdir(), "oidc-audience-")); roots.push(root); return join(root, "oidc.json"); }
function response(settings: OidcSettings, aud: unknown, client_id: unknown) {
	return { access_token: `private-header.${Buffer.from(JSON.stringify({ iss: settings.issuer, sub: "private-subject", email: "private@example.invalid", aud, client_id, exp: 2_000_000_000 })).toString("base64url")}.private-signature`, refresh_token: "private-new-refresh" };
}
const cases = [
	{ name: "world string", settings: hosted, aud: hosted.resource, client_id: undefined },
	{ name: "world array", settings: hosted, aud: ["other", hosted.resource], client_id: "other-client" },
	{ name: "environment string", settings: hosted, aud: environment, client_id: hosted.client_id },
	{ name: "environment array", settings: hosted, aud: ["other", environment], client_id: hosted.client_id },
	{ name: "wrong client", settings: hosted, aud: environment, client_id: "other-client", reason: "audience_client_mismatch" },
	{ name: "missing client", settings: hosted, aud: environment, client_id: undefined, reason: "audience_client_mismatch" },
	{ name: "array client", settings: hosted, aud: environment, client_id: [hosted.client_id], reason: "audience_client_mismatch" },
	{ name: "unrelated audience", settings: hosted, aud: "other", client_id: hosted.client_id, reason: "audience_mismatch" },
	{ name: "custom issuer", settings: { ...hosted, issuer: "https://custom.example" }, aud: environment, client_id: hosted.client_id, reason: "audience_mismatch" },
	{ name: "issuer trailing slash", settings: { ...hosted, issuer: `${hosted.issuer}/` }, aud: environment, client_id: hosted.client_id, reason: "audience_mismatch" },
	{ name: "custom requesting client", settings: { ...hosted, client_id: "custom-client" }, aud: environment, client_id: hosted.client_id, reason: "audience_mismatch" },
	{ name: "custom resource", settings: { ...hosted, resource: "https://custom.example" }, aud: environment, client_id: hosted.client_id, reason: "audience_mismatch" },
	{ name: "explicit pair", settings: { ...hosted, issuer: "https://custom.example", audience_client_pairs: HOSTED_OIDC_LOGIN.audience_client_pairs }, aud: environment, client_id: hosted.client_id },
	{ name: "explicit pair wrong client", settings: { ...hosted, issuer: "https://custom.example", audience_client_pairs: HOSTED_OIDC_LOGIN.audience_client_pairs }, aud: environment, client_id: "other-client", reason: "audience_client_mismatch" },
	{ name: "explicit empty policy", settings: { ...hosted, audience_client_pairs: [] }, aud: environment, client_id: hosted.client_id, reason: "audience_mismatch" },
];
it.each(cases)("validates $name identically during login and refresh", async ({ settings, aud, client_id, reason }) => {
	const data = response(settings, aud, client_id);
	if (reason) expect(() => credentialFromTokens(settings, data)).toThrow(expect.objectContaining({ reason }));
	else expect(credentialFromTokens(settings, data).access_token).toBe(data.access_token);
	const file = path();
	const previous = { ...credentialFromTokens(settings, response(settings, settings.resource, undefined)), expires_at: 0 };
	writeOidcCredential(file, previous);
	expect(readOidcCredential(file)).toEqual(previous);
	const original = readFileSync(file, "utf8");
	const fetch = vi.spyOn(globalThis, "fetch")
		.mockResolvedValueOnce(Response.json({ issuer: settings.issuer, token_endpoint: `${settings.issuer.replace(/\/$/, "")}/token` }))
		.mockResolvedValueOnce(Response.json(data));
	if (reason) {
		await expect(refreshOidcCredential(file)).rejects.toMatchObject({ reason });
		expect(readFileSync(file, "utf8")).toBe(original);
		expect(existsSync(oidcPendingFile(file))).toBe(true);
		expect(readOidcCredential(oidcPendingFile(file)).audience_client_pairs).toEqual(settings.audience_client_pairs);
	} else {
		await refreshOidcCredential(file);
		expect(readOidcCredential(file).access_token).toBe(data.access_token);
		expect(readOidcCredential(file).audience_client_pairs).toEqual(settings.audience_client_pairs);
		expect(existsSync(oidcPendingFile(file))).toBe(false);
	}
	expect(fetch).toHaveBeenCalledTimes(2);
});
it.each([undefined, "other-client", "private-subject", "private@example.invalid", "private-new-refresh", "private-header", "private-signature", "unsafe\nclient", "x".repeat(201), { private: "secret" }])("sanitizes the client mismatch diagnostic: %s", client_id => {
	let error: Error | undefined;
	try { credentialFromTokens(hosted, response(hosted, [environment], client_id)); } catch (caught) { error = caught as Error; }
	expect(error?.message).toContain(`token audience [${environment}]`);
	expect(error?.message).toContain(`token client_id ${client_id === "other-client" ? "other-client" : "(not displayable)"}, expected [${hosted.client_id}]`);
	for (const secret of ["private-subject", "private@example.invalid", "private-new-refresh", "private-header", "private-signature", "unsafe\nclient", "x".repeat(201), "secret"])
		expect(error?.message).not.toContain(secret);
});
it.each([null, {}, [{ audience: environment }], [{ audience: environment, client_id: 1 }]])("refuses malformed stored audience/client policies: %s", audience_client_pairs => {
	const file = path(), previous = credentialFromTokens(hosted, response(hosted, hosted.resource, undefined));
	writeFileSync(file, JSON.stringify({ ...previous, audience_client_pairs }));
	expect(() => readOidcCredential(file)).toThrow("Managed OIDC credential is missing or invalid");
});
