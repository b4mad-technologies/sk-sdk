// Selected guide steps execute through real CLI/profile/refresh code. Provider
// and world responses are simulated; no browser, remote account or world is used.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { WorldBinding } from "@spellkave/host";
import { readOidcCredential, writeOidcCredential } from "@spellkave/world-client/oidc";
import { loadProfileFromDisk, resolveCredentialAsync } from "@spellkave/world-client/node";
import { afterEach, expect, it, vi } from "vitest";
import { runCli } from "../cli.ts";

const { open } = vi.hoisted(() => ({ open: vi.fn() }));
vi.mock("@spellkave/host/node", async importOriginal => {
	const actual = await importOriginal<typeof import("@spellkave/host/node")>();
	return { ...actual, createNodeWorldServices: (host: Parameters<typeof actual.createNodeWorldServices>[0], login?: string) => actual.createNodeWorldServices(host, login, open) };
});
let root: string;
afterEach(() => {
	vi.restoreAllMocks(); vi.unstubAllEnvs(); open.mockReset();
	if (root) rmSync(root, { recursive: true, force: true });
});

it("executes the two-account guide with simulated browser reuse, world authority, renewal and deliberate replacement", async () => {
	root = mkdtempSync(join(tmpdir(), "sk-configure-walkthrough-"));
	vi.stubEnv("SPELLKAVE_HOME", root);
	for (const name of ["SPELLKAVE_URL", "SPELLKAVE_DB", "SPELLKAVE_ACTOR", "SPELLKAVE_CONNECT_TOKEN", "SPELLKAVE_TOKEN"]) vi.stubEnv(name, "");
	const issuer = "https://identity.example.com", resource = "https://world.example.com";
	let browserSubject = "example-owner", refreshes = 0, revoked = false, serial = 0;
	const grants = new Map<string, string>(), secrets: string[] = [], transcript: string[] = [];
	const tokenSubject = (token: string) => JSON.parse(Buffer.from(token.split(".")[1]!, "base64url").toString()).sub as string;
	const issue = (subject: string) => {
		const access_token = `e30.${Buffer.from(JSON.stringify({ iss: issuer, sub: subject, aud: resource, exp: Math.floor(Date.now() / 1000) + 600 })).toString("base64url")}.simulated-signature`;
		const refresh_token = `simulated-refresh-${serial++}`;
		grants.set(refresh_token, subject); secrets.push(access_token, refresh_token);
		return { access_token, refresh_token };
	};
	// Every fetch is intercepted: unexpected destinations fail rather than using a network.
	vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
		const url = String(input), form = new URLSearchParams(String(init?.body ?? ""));
		if (url === `${issuer}/.well-known/openid-configuration`) return Response.json({ issuer, token_endpoint: `${issuer}/token`, device_authorization_endpoint: `${issuer}/device` });
		if (url === `${issuer}/device`) return Response.json({ device_code: "simulated-device", user_code: "TEST-CODE", verification_uri: `${issuer}/verify`, expires_in: 300, interval: 0.001 });
		if (url === `${issuer}/token`) {
			expect(form.get("resource")).toBe(resource);
			if (form.get("grant_type") === "refresh_token") {
				refreshes++;
				const grant = form.get("refresh_token")!;
				const subject = grants.get(grant);
				if (revoked || !subject) return Response.json({ error: "invalid_grant" }, { status: 400 });
				grants.delete(grant);
				return Response.json(issue(subject));
			}
			return Response.json(issue(browserSubject));
		}
		throw new Error("Unexpected request in simulated walkthrough");
	});
	open.mockImplementation(async (_connection, options) => ({
		session: { readsAsPublisher: false, readsAsWorldAdmin: tokenSubject(options.token) === "example-owner" }, close() {},
	}) as unknown as WorldBinding);
	const guide = readFileSync(new URL("../../../../docs/cli/configure.md", import.meta.url), "utf8");
	async function call(command: string, extra: string[] = [], documented = true) {
		if (documented) expect(guide).toContain(command);
		const args = command.slice("sk ".length).split(" ");
		const out: string[] = [], err: string[] = [];
		const code = await runCli([...(args.includes("--format") ? [] : ["--format", "json"]), ...args, ...extra], {
			out: line => out.push(line), err: line => err.push(line),
		}, undefined, undefined, { plugins: { entries: [], load: async () => { throw new Error("No plugins in simulated walkthrough"); } } });
		transcript.push(...out, ...err);
		return { code, result: JSON.parse(out.join("\n")) };
	}
	const settings = ["--issuer", issuer, "--client-id", "example-public-cli", "--audience", resource, "--no-browser"];
	const owner = await call("sk --format json login --profile owner-login", settings);
	const reused = await call("sk --format json login --profile player-login --no-browser", settings.slice(0, -1));
	expect(owner.code).toBe(0); expect(reused.code).toBe(0);
	// Naming a profile and suppressing browser launch do not choose an account.
	expect(reused.result.subject).toBe(owner.result.subject);
	browserSubject = "example-player";
	const refused = await call("sk login --profile player-login --no-browser");
	expect(refused.code).toBe(1); expect(refused.result.message).toContain("--force");
	const replaced = await call("sk --format json login --profile player-login --no-browser --force");
	expect(replaced.code).toBe(0);
	expect(replaced.result).toMatchObject({ subject: "example-player", replaced_identity: { issuer, subject: "example-owner" } });
	expect(replaced.result.subject).not.toBe(owner.result.subject);
	const profile = (name: string) => loadProfileFromDisk(join(root, "config/profiles", `${name}.toml`));
	for (const prefix of ["owner", "player"]) {
		const added = await call(`sk --profile ${prefix}-login world add example-world --profile ${prefix}-world --url https://world.example.com`);
		expect(added.code).toBe(0);
		expect(added.result).toMatchObject({ profile: `${prefix}-world`, reachable: true, role: prefix === "owner" ? "owner" : "neither" });
		expect(profile(`${prefix}-world`).identity.credential).toEqual(profile(`${prefix}-login`).identity.credential);
	}
	const contexts = await call("sk config get-contexts");
	expect(contexts.result.contexts.map((row: { name: string }) => row.name).sort()).toEqual(["owner-login", "owner-world", "player-login", "player-world"]);
	const rolesGuide = readFileSync(new URL("../../../spellkave-author-tools/docs/hosted-world-roles.md", import.meta.url), "utf8");
	expect(rolesGuide).toContain("sk world list --local");
	for (const role of ["owner", "player"]) {
		const command = `sk --profile ${role}-world config view`;
		expect(rolesGuide).toContain(command);
		const view = await call(command, [], false);
		expect(view.code).toBe(0);
		expect(JSON.stringify(view.result)).toContain(resource);
		expect(JSON.stringify(view.result)).toContain("example-world");
	}
	const worlds = await call("sk world list --local");
	expect(worlds.code).toBe(0);
	expect(worlds.result.worlds).toEqual(expect.arrayContaining([
		expect.objectContaining({ profile: "owner-world", role: "owner", world_admin: true }),
		expect.objectContaining({ profile: "player-world", role: "neither", world_admin: false }),
		expect.objectContaining({ profile: "player-login", reachable: false }),
	]));
	const ref = profile("player-login").identity.credential!;
	if (ref.kind !== "file") throw new Error("Expected managed fixture credential");
	const expire = () => writeOidcCredential(ref.path, { ...readOidcCredential(ref.path), expires_at: Date.now() - 86_400_000 });
	expire();
	const status = await call("sk --profile player-login config view");
	expect(status.code).toBe(0);
	expect(status.result.login).toMatchObject({ signed_in: true, expired: true });
	expect(refreshes).toBe(0);
	const renewed = await call("sk world list --local");
	expect(renewed.code).toBe(0); expect(refreshes).toBe(1);
	expect((await call("sk --profile player-login config view")).result.login.expired).toBe(false);
	expect((await call("sk --profile player-world config view")).result.login.signed_in).toBe(false);
	expect(await resolveCredentialAsync(profile("player-world").identity.credential!)).toBe(readOidcCredential(ref.path).access_token);
	expect(refreshes).toBe(1);
	// Expired/revoked renewal is different from an expired access token alone.
	expire(); revoked = true;
	await expect(resolveCredentialAsync(ref)).rejects.toThrow();
	const relogin = await call("sk login --profile player-login --no-browser");
	expect(relogin.code).toBe(0); expect(relogin.result.subject).toBe("example-player");
	expect(relogin.result.replaced_identity).toBeUndefined();
	expect(await resolveCredentialAsync(profile("player-world").identity.credential!)).toBe(readOidcCredential(ref.path).access_token);
	for (const secret of secrets) {
		expect(transcript.join("\n")).not.toContain(secret);
		for (const name of ["owner-login", "owner-world", "player-login", "player-world"]) expect(readFileSync(join(root, "config/profiles", `${name}.toml`), "utf8")).not.toContain(secret);
	}
});
