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
it.each([
	["issuer_mismatch", { iss: "https://other.example/issuer" }, "token issuer https://other.example/issuer, expected https://issuer.example"],
	["audience_mismatch", { aud: "other-resource" }, "token audience other-resource, expected https://world.example"],
	["audience_mismatch", { aud: ["https://other.example", "urn:world:other"] }, "token audience [https://other.example, urn:world:other], expected https://world.example"],
] as const)("shows public expected and actual values for %s", (reason, changes, detail) => {
	const data = response({ access_token: jwt(changes) });
	const error = caught(() => credentialFromTokens(settings, data));
	expect(error.reason).toBe(reason); expect(error.message).toContain(detail);
	const file = path(), pending = persistOidcResponse(file, settings, data);
	const refresh = caught(() => validateOidcResponse(file, pending));
	expect(refresh.message).toContain(detail);
});
it.each([
	"unsafe value", "https://other.example/with space", "https://other.example/\nforged-line",
	"https://other.example/\u001b[31m", "x".repeat(201), "<script>", "https://user:password@other.example",
	"private-subject", "private@example.invalid", "private-header", "private-signature", "private-refresh", jwt(), jwt().split(".")[1]!,
])("hides non-public or unsafe issuer/audience values: %s", value => {
	for (const claim of ["iss", "aud"]) {
		const error = caught(() => credentialFromTokens(settings, response({ access_token: jwt({ [claim]: value }) })));
		expect(error.reason).toBe(claim === "iss" ? "issuer_mismatch" : "audience_mismatch");
		expect(error.message).toContain(`token ${claim === "iss" ? "issuer" : "audience"} (not displayable), expected`);
		expect(error.message).not.toContain(value);
	}
});
it.each([undefined, null, 42, { private: "private-subject" }, [["private-subject"]], Array(11).fill("aud"), ["x".repeat(200), "other"]].map(aud => ({ aud })))("does not render invalid or unbounded audience values: $aud", ({ aud }) => {
	const error = caught(() => credentialFromTokens(settings, response({ access_token: jwt({ aud }) })));
	expect(error.message).toContain("token audience"); expect(error.message).toContain("(not displayable)"); expect(error.message).not.toContain("private-subject");
});
it("sanitizes each audience list member and bounds displayed identifiers at 200 characters", () => {
	const mixed = caught(() => credentialFromTokens(settings, response({ access_token: jwt({ aud: ["other-resource", "private-subject", { private: "private@example.invalid" }] }) })));
	expect(mixed.message).toContain("token audience [other-resource, (not displayable), (not displayable)]");
	expect(mixed.message).not.toContain("private-subject"); expect(mixed.message).not.toContain("private@example.invalid");
	const identifier = "x".repeat(200);
	expect(caught(() => credentialFromTokens(settings, response({ access_token: jwt({ aud: identifier }) }))).message).toContain(`token audience ${identifier}, expected`);
});
it.each(["issuer", "resource"] as const)("sanitizes configured expected %s values too", key => {
	const configured = { ...settings, [key]: "private-subject\nforged-line" };
	const error = caught(() => credentialFromTokens(configured, response()));
	expect(error.message).toContain("expected (not displayable)"); expect(error.message).not.toContain("private-subject"); expect(error.message).not.toContain("forged-line");
});
