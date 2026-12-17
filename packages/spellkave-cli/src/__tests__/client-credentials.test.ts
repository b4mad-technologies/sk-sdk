import { afterEach, describe, expect, it, vi } from "vitest";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadProfileFromDisk, resolveCredentialAsync } from "@spellkave/world-client/node";
import { parsePersonaProfile, serializePersonaProfile } from "@spellkave/world-client";
import { readOidcCredential, writeOidcCredential } from "@spellkave/world-client/oidc";
import { runCli } from "../cli.ts";

const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); vi.restoreAllMocks(); vi.unstubAllEnvs(); });
const issuer = "https://identity.example.com", audience = "environment-audience", client = "machine-application";
const secret = "test-only-client-secret", tokenMarker = "test-only-signature";
function setup() {
	const root = mkdtempSync(join(tmpdir(), "sk-machine-login-")); roots.push(root);
	vi.stubEnv("SPELLKAVE_HOME", root);
	const file = join(root, "secret"); writeFileSync(file, secret + "\n", { mode: 0o600 });
	const credential = join(root, "state/personas/default/oidc.json"), profile = join(root, "config/profiles/default.toml");
	return { root, file, credential, profile };
}
function provider() {
	const forms: URLSearchParams[] = [];
	let refused = false, errorCode = "invalid_client", claims: Record<string, unknown> = {}, response: Record<string, unknown> = {};
	vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
		if (String(input) === `${issuer}/.well-known/openid-configuration`) return Response.json({ issuer, token_endpoint: `${issuer}/token` });
		if (String(input) !== `${issuer}/token`) throw new Error("Unexpected endpoint");
		forms.push(new URLSearchParams(String(init?.body)));
		if (refused) return Response.json({ error: errorCode, error_description: secret, detail: secret }, { status: 401 });
		return Response.json({ access_token: `e30.${Buffer.from(JSON.stringify({ iss: issuer, sub: client, client_id: client, aud: audience, exp: Math.floor(Date.now()/1000)+3600, ...claims })).toString("base64url")}.${tokenMarker}`, ...response });
	});
	return { forms, refuse: (code = "invalid_client") => { refused = true; errorCode = code; }, claims: (c: Record<string, unknown>) => { claims = c; }, response: (r: Record<string, unknown>) => { response = r; } };
}
async function cli(args: string[]) {
	const out: string[] = [], err: string[] = [];
	const code = await runCli(args, { out: s => out.push(s), err: s => err.push(s) }, undefined, undefined, { plugins: { entries: [], load: async () => { throw new Error(); } } });
	const output = out.join("\n") + err.join("\n");
	expect(output.includes(secret)).toBe(false); expect(output.includes(tokenMarker)).toBe(false);
	return { code, output, out };
}
function flags(file: string) { return ["login", "--client-credentials", "--issuer", issuer, "--client-id", client, "--audience", audience, "--client-secret-file", file]; }
function expire(path: string) { const record = readOidcCredential(path); writeOidcCredential(path, { ...record, expires_at: Date.now()+59_000 }); }

describe("machine client credentials", () => {
	it("stores a private token without refresh token, and resolves settings from the profile on repeat login", async () => {
		const s = setup(), p = provider();
		expect((await cli([...flags(s.file), "--format", "json"])).code).toBe(0);
		const profile = loadProfileFromDisk(s.profile);
		expect(profile.login).toMatchObject({ grant_type: "client_credentials", client_id: client, audience, client_secret: { kind: "file", path: s.file } });
		expect(parsePersonaProfile(serializePersonaProfile(profile))).toEqual(profile);
		expect(readFileSync(s.profile, "utf8").includes(secret)).toBe(false);
		expect(readFileSync(s.credential, "utf8").includes(secret)).toBe(false);
		expect(readOidcCredential(s.credential).refresh_token).toBe("");
		if (process.platform !== "win32") expect(statSync(s.credential).mode & 0o777).toBe(0o600);
		expect(p.forms[0]?.get("grant_type")).toBe("client_credentials");
		expect(p.forms[0]?.get("client_secret") === secret).toBe(true);
		expect(p.forms[0]?.has("resource")).toBe(false);
		expect((await cli(["login"])).code).toBe(0);
		expect(p.forms).toHaveLength(2);
		expect((await cli(["logout"])).code).toBe(0); expect(existsSync(s.credential)).toBe(false); expect(existsSync(s.file)).toBe(true);
	});
	it("renews on demand before expiry, serializes concurrent callers and re-reads a rotated file", async () => {
		const s = setup(), p = provider(); expect((await cli(flags(s.file))).code).toBe(0);
		await resolveCredentialAsync({ kind: "file", path: s.credential }); expect(p.forms).toHaveLength(1);
		expire(s.credential); writeFileSync(s.file, "test-rotated-secret", { mode: 0o600 });
		await Promise.all([resolveCredentialAsync({ kind: "file", path: s.credential }), resolveCredentialAsync({ kind: "file", path: s.credential })]);
		expect(p.forms).toHaveLength(2); expect(p.forms[1]?.get("client_secret") === "test-rotated-secret").toBe(true);
		expect(p.forms.every(form => !form.has("refresh_token"))).toBe(true);
	});
	it("reads a secret binding from the named environment variable, including renewal", async () => {
		const s = setup(), p = provider(); vi.stubEnv("SK_TEST_MACHINE_BINDING", secret);
		expect((await cli([...flags(s.file).slice(0,-2), "--client-secret-env", "SK_TEST_MACHINE_BINDING"])).code).toBe(0);
		expect(loadProfileFromDisk(s.profile).login?.client_secret).toEqual({ kind: "env_var", name: "SK_TEST_MACHINE_BINDING" });
		expire(s.credential); vi.stubEnv("SK_TEST_MACHINE_BINDING", "test-rotated-binding");
		await resolveCredentialAsync({ kind: "file", path: s.credential });
		expect(p.forms[1]?.get("client_secret") === "test-rotated-binding").toBe(true);
	});
	it.each(["human", "json"])("keeps previous tokens and profile on a refused secret (%s)", async format => {
		const s = setup(), p = provider(); expect((await cli(flags(s.file))).code).toBe(0);
		const before = readFileSync(s.credential, "utf8"), profile = readFileSync(s.profile, "utf8"); p.refuse();
		const result = await cli(["login", "--format", format]); expect(result.code).toBe(1); expect(result.output).toContain("Client credentials refused (invalid_client)");
		expect(readFileSync(s.credential, "utf8") === before).toBe(true); expect(readFileSync(s.profile, "utf8") === profile).toBe(true);
		expire(s.credential); const expired = readFileSync(s.credential, "utf8");
		await expect(resolveCredentialAsync({ kind: "file", path: s.credential })).rejects.toThrow("Client credentials refused (invalid_client)");
		expect(readFileSync(s.credential, "utf8") === expired).toBe(true);
	});
	it.each(["aud", "iss", "sub", "client_id"])("redacts a secret echoed into %s and keeps previous credentials", async field => {
		const s = setup(), p = provider(); expect((await cli(flags(s.file))).code).toBe(0);
		const before = readFileSync(s.credential, "utf8"); p.claims({ [field]: secret });
		const result = await cli(["login", "--force"]); expect(result.code).toBe(1); expect(result.output).toContain("validation failed");
		expect(readFileSync(s.credential, "utf8") === before).toBe(true);
	});
	it("separates expected audience from requested resource and keeps different audiences in separate profiles", async () => {
		const s = setup(), p = provider(); expect((await cli([...flags(s.file), "--resource", "https://world.example.com"])).code).toBe(0);
		expect(p.forms[0]?.get("resource")).toBe("https://world.example.com");
		expect(loadProfileFromDisk(s.profile).login).toMatchObject({ audience, resource: "https://world.example.com" });
		p.claims({ aud: "api-audience" });
		const api = flags(s.file); api[api.indexOf(audience)] = "api-audience";
		expect((await cli([...api, "--profile", "machine-api", "--resource", "https://api.example.com"])).code).toBe(0);
		expect(readOidcCredential(s.credential).resource).toBe(audience);
		expect(readOidcCredential(join(s.root, "state/personas/machine-api/oidc.json")).resource).toBe("api-audience");
	});
	it.each(["--client-secret", "--secret", "--client-secret-value"])("refuses secret-value flag %s without echoing the argument", async flag => {
		setup(); provider(); expect((await cli(["login", "--client-credentials", flag, secret])).code).not.toBe(0);
		expect((await cli(["login", `${flag}=${secret}`])).code).not.toBe(0);
	});
	it("redacts malformed JSON and unexpected positional values", async () => {
		setup(); provider(); expect((await cli(["login", "--json", `{\"secret\":\"${secret}`])).code).not.toBe(0);
		expect((await cli(["login", secret])).code).not.toBe(0);
	});
	it("redacts a provider error code that echoes private material", async () => {
		const s = setup(), p = provider(); p.refuse(secret.replaceAll("-", "_"));
		const result = await cli(flags(s.file)); expect(result.code).toBe(1); expect(result.output).toContain("request_failed");
		expect(result.output.includes(secret.replaceAll("-", "_"))).toBe(false);
	});
	it.each(["missing-file", "directory", "empty", "unbound-env"])("refuses %s secret sources without a network request", async kind => {
		const s = setup(); provider(); let args = flags(s.file);
		if (kind === "missing-file") args = flags(join(s.root, "missing"));
		if (kind === "directory") args = flags(s.root);
		if (kind === "empty") writeFileSync(s.file, "");
		if (kind === "unbound-env") { vi.stubEnv("SK_TEST_UNBOUND", ""); args = [...args.slice(0,-2), "--client-secret-env", "SK_TEST_UNBOUND"]; }
		expect((await cli(args)).code).toBe(1); expect(fetch).not.toHaveBeenCalled();
	});

	it("requires a client ID, expected audience and secret reference before requesting a grant", async () => {
		setup(); const p = provider(); expect((await cli(["login", "--client-credentials"])).code).toBe(1); expect(p.forms).toHaveLength(0);
	});
	it("refuses seed and browser flags and ambiguous secret sources", async () => {
		const s = setup(), p = provider();
		for (const extra of [["--seed-file", s.file], ["--no-browser"], ["--client-secret-env", "SK_TEST_MACHINE_BINDING"]]) expect((await cli([...flags(s.file), ...extra])).code).toBe(1);
		expect(p.forms).toHaveLength(0);
	});
	it.skipIf(process.platform === "win32")("refuses public secret files before network requests", async () => {
		const s = setup(), p = provider(); chmodSync(s.file, 0o640);
		const result = await cli(flags(s.file)); expect(result.code).toBe(1); expect(result.output).toContain("chmod 600"); expect(fetch).not.toHaveBeenCalled(); expect(p.forms).toHaveLength(0);
	});
	it("refuses inline secret references in profile TOML", () => {
		expect(() => parsePersonaProfile(`[identity]\n[login]\nissuer="${issuer}"\nclient_id="${client}"\naudience="${audience}"\ngrant_type="client_credentials"\nclient_secret={kind="inline",value="${secret}"}`)).toThrow("Client secret requires");
	});
});

// Exercise the real synchronous bridge and its private worker. The local mock
// endpoint runs in this parent process, while the resolver blocks only its child.
it("renews through the synchronous resolver without putting a secret in worker arguments or output", async () => {
	const s = setup(); let localIssuer = "", refused = false, calls = 0;
	const token = () => `e30.${Buffer.from(JSON.stringify({ iss: localIssuer, sub: client, client_id: client, aud: audience, exp: Math.floor(Date.now()/1000)+3600 })).toString("base64url")}.${tokenMarker}`;
	const server = createServer(async (req, res) => {
		res.setHeader("content-type", "application/json");
		if (req.url === "/.well-known/openid-configuration") return void res.end(JSON.stringify({ issuer: localIssuer, token_endpoint: `${localIssuer}/token` }));
		let raw = ""; for await (const chunk of req) raw += chunk;
		const form = new URLSearchParams(raw); calls++;
		if (form.get("client_secret") !== secret || form.get("grant_type") !== "client_credentials") { res.statusCode = 400; return void res.end('{}'); }
		if (refused) { res.statusCode = 401; return void res.end(JSON.stringify({ error: "invalid_client", error_description: secret })); }
		res.end(JSON.stringify({ access_token: token() }));
	});
	await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
	try {
		const address = server.address(); if (!address || typeof address === "string") throw new Error(); localIssuer = `http://127.0.0.1:${address.port}`;
		writeOidcCredential(s.credential, { format: "spellkave-oidc-v1", issuer: localIssuer, client_id: client, resource: audience, grant_type: "client_credentials", client_secret: { kind: "file", path: s.file }, access_token: token(), refresh_token: "", expires_at: 0 });
		const module = new URL("../../../spellkave-world-client/src/core/node-io.ts", import.meta.url).href;
		const script = `import { resolveCredential } from ${JSON.stringify(module)}; try { resolveCredential({kind:"file",path:process.argv[1]}); console.log("resolved"); } catch (e) { console.error(e.message); process.exitCode=1; }`;
		const resolveInChild = () => new Promise<{code:number|null;output:string}>(resolve => {
			const child = spawn(process.execPath, ["--import", "tsx", "--input-type=module", "-e", script, s.credential], { stdio: ["ignore", "pipe", "pipe"] });
			let output = ""; child.stdout.on("data", chunk => output += chunk); child.stderr.on("data", chunk => output += chunk);
			child.on("exit", code => resolve({ code, output }));
		});
		const ok = await resolveInChild(); expect(ok.code).toBe(0); expect(ok.output).toContain("resolved"); expect(calls).toBe(1);
		expire(s.credential); refused = true;
		const failed = await resolveInChild(); expect(failed.code).toBe(1); expect(failed.output).toContain("Client credentials refused"); expect(calls).toBe(2);
		for (const result of [ok, failed]) { expect(result.output.includes(secret)).toBe(false); expect(result.output.includes(tokenMarker)).toBe(false); }
	} finally { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); }
}, 30_000);
