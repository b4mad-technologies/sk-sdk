import { afterEach, expect, it, vi } from "vitest";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { credentialFromTokens, OidcValidationError, persistOidcResponse, validateOidcResponse, writeOidcCredential, oidcPendingFile, type OidcValidationReason } from "../core/oidc.ts";

const settings = { issuer: "https://issuer.example", resource: "https://world.example", client_id: "public-client" };
const claims = { iss: settings.issuer, sub: "private-subject", email: "private@example.invalid", aud: settings.resource, exp: 2_000_000_000 };
const jwt = (changes: Record<string, unknown> = {}) => `private-header.${Buffer.from(JSON.stringify({ ...claims, ...changes })).toString("base64url")}.private-signature`;
const response = (changes: Record<string, unknown> = {}) => ({ access_token: jwt(), refresh_token: "private-refresh", ...changes });
const roots: string[] = [];
afterEach(() => { roots.splice(0).forEach(root => rmSync(root, { recursive: true, force: true })); vi.restoreAllMocks(); });
function path() { const root = mkdtempSync(join(tmpdir(), "oidc-validation-")); roots.push(root); return join(root, "oidc.json"); }
function caught(work: () => unknown): OidcValidationError {
	try { work(); } catch (error) { expect(error).toBeInstanceOf(OidcValidationError); return error as OidcValidationError; }
	throw new Error("Expected a validation failure");
}
const cases: [OidcValidationReason, Record<string, unknown>][] = [
	["missing_access_token", response({ access_token: undefined })],
	["access_token_not_jwt", response({ access_token: "private-opaque-token" })],
	["access_token_not_jwt", response({ access_token: "private-header.invalid-json.private-signature" })],
	["missing_issuer", response({ access_token: jwt({ iss: " " }) })],
	["missing_subject", response({ access_token: jwt({ sub: " " }) })],
	["issuer_mismatch", response({ access_token: jwt({ iss: "https://other.example" }) })],
	["identity_changed", response({ access_token: jwt({ sub: "private-other-subject" }) })],
	["audience_mismatch", response({ access_token: jwt({ aud: ["other-audience"] }) })],
	["missing_expiry", response({ access_token: jwt({ exp: undefined }) })],
	["missing_expiry", response({ access_token: jwt({ exp: "private-invalid-expiry" }) })],
	["expired", response({ access_token: jwt({ exp: 1 }) })],
	["missing_refresh_token", response({ refresh_token: "" })],
];
it.each(cases)("reports %s on direct validation and refresh without exposing credentials", (reason, data) => {
	vi.spyOn(Date, "now").mockReturnValue(1_900_000_000_000);
	const previous = credentialFromTokens(settings, response());
	const direct = caught(() => credentialFromTokens(settings, data, previous));
	expect(direct.reason).toBe(reason); expect(direct.message).toMatch(new RegExp(`^${reason}: .+`));
	const file = path(); writeOidcCredential(file, previous); const original = readFileSync(file, "utf8");
	const pending = persistOidcResponse(file, settings, data, previous, "refresh");
	const refresh = caught(() => validateOidcResponse(file, pending, previous));
	expect(refresh.reason).toBe(reason); expect(refresh.message).toContain(`validation failed (${direct.message})`);
	expect(refresh.message).toContain("newest refresh token retained privately");
	expect(readFileSync(file, "utf8")).toBe(original); expect(existsSync(oidcPendingFile(file))).toBe(true);
	for (const error of [direct, refresh]) for (const secret of [jwt(), data.access_token, "private-refresh", "private-subject", "private-other-subject", "private@example.invalid", "private-header", "private-signature", "private-invalid-expiry"]) {
		if (typeof secret === "string" && secret) expect(error.message).not.toContain(secret);
	}
});
it("names a missing refresh token on a new login and includes scopes only when supplied", () => {
	const absent = caught(() => credentialFromTokens(settings, response({ refresh_token: undefined })));
	expect(absent.reason).toBe("missing_refresh_token"); expect(absent.message).toContain("offline_access"); expect(absent.message).not.toContain("granted scopes");
	const scoped = caught(() => credentialFromTokens(settings, response({ refresh_token: undefined, scope: "openid profile email" })));
	expect(scoped.message).toContain("granted scopes: openid profile email");
	const empty = caught(() => credentialFromTokens(settings, response({ refresh_token: undefined, scope: "" })));
	expect(empty.message).toContain("granted scopes: (no displayable scope names)");
	const wrongAudience = caught(() => credentialFromTokens(settings, response({ access_token: jwt({ aud: "other" }), scope: "private-scope" })));
	expect(wrongAudience.message).not.toContain("private-scope"); expect(wrongAudience.message).not.toContain("granted scopes");
});
it("does not render token strings or control characters supplied as scopes", () => {
	const error = caught(() => credentialFromTokens(settings, response({ refresh_token: undefined, scope: `openid ${jwt()} ${jwt().split(".")[1]} private-header private-signature private-subject private@example.invalid \u001b[31m` })));
	expect(error.message).toContain("granted scopes: openid"); expect(error.message).not.toContain(jwt()); expect(error.message).not.toContain("\u001b");
	for (const secret of [jwt().split(".")[1]!, "private-header", "private-signature", "private-subject", "private@example.invalid"]) expect(error.message).not.toContain(secret);
});
it("preserves refresh-token reuse, array audiences, and the absence of an nbf check", () => {
	const previous = credentialFromTokens(settings, response());
	const next = credentialFromTokens(settings, response({ refresh_token: undefined, access_token: jwt({ aud: ["other", settings.resource], nbf: 3_000_000_000 }) }), previous);
	expect(next.refresh_token).toBe(previous.refresh_token);
});
