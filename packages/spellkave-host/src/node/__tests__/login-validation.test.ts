import { afterEach, expect, it, vi } from "vitest";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createNodeOperationHost } from "@spellkave/tool-contracts/operation/node";
import { OperationError } from "@spellkave/tool-contracts/operation";
import { authorizeOidc, credentialFromTokens, oidcPendingFile, writeOidcCredential } from "@spellkave/world-client/oidc";
import { createLoginOperations, loginProfilePaths } from "../login-profile.ts";

vi.mock("@spellkave/world-client/oidc", async importOriginal => ({ ...await importOriginal<typeof import("@spellkave/world-client/oidc")>(), authorizeOidc: vi.fn() }));
const roots: string[] = [];
afterEach(() => { roots.splice(0).forEach(root => rmSync(root, { recursive: true, force: true })); vi.restoreAllMocks(); });
it.each([false, true])("shared login reports a safe reason and preserves previous credentials (existing: %s)", async existing => {
	const root = mkdtempSync(join(tmpdir(), "login-validation-")); roots.push(root);
	const env = { SPELLKAVE_HOME: root }, paths = loginProfilePaths("default", env);
	const settings = { issuer: "https://issuer.example", client_id: "public-client", resource: "https://world.example" };
	const access_token = `private-header.${Buffer.from(JSON.stringify({ iss: settings.issuer, sub: "private-subject", email: "private@example.invalid", aud: settings.resource, exp: 2_000_000_000 })).toString("base64url")}.private-signature`;
	if (existing) writeOidcCredential(paths.credential, credentialFromTokens(settings, { access_token, refresh_token: "private-old-refresh" }));
	const original = existing ? readFileSync(paths.credential, "utf8") : undefined;
	vi.mocked(authorizeOidc).mockImplementation(async (_settings, ports) => ports.persistResponse!({ access_token, scope: "openid profile email" }));
	const operation = createLoginOperations({ notice() {} }).login;
	const error = await operation.run({ profile: "default", issuer: settings.issuer, client_id: settings.client_id, audience: settings.resource }, { host: createNodeOperationHost(env, root), config: {}, signal: new AbortController().signal }).catch(error => error);
	expect(error).toBeInstanceOf(OperationError); expect(error.reason).toBe("configuration");
	expect(error.message).toBe("OIDC login response validation failed (missing_refresh_token: the response has no refresh token; check that offline_access was granted; granted scopes: openid profile email); previous login kept. Retry sk login.");
	for (const secret of [access_token, "private-header", "private-signature", "private-old-refresh", "private-subject", "private@example.invalid"]) expect(error.message).not.toContain(secret);
	expect(existsSync(oidcPendingFile(paths.credential))).toBe(false); expect(existsSync(paths.profile)).toBe(false);
	if (existing) expect(readFileSync(paths.credential, "utf8")).toBe(original);
	else expect(existsSync(paths.credential)).toBe(false);
});
