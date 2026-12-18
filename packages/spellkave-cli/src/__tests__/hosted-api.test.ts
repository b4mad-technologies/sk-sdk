import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { persistOidcResponse, readOidcCredential, refreshOidcCredential, resolveApiAccess, writeOidcCredential } from "@spellkave/world-client/oidc";
import { runCli } from "../cli.ts";
import { collect } from "./helpers.ts";

vi.mock("node:timers/promises", async importOriginal => ({
	...await importOriginal<typeof import("node:timers/promises")>(),
	setTimeout: async (ms: number) => { if (ms >= 10_000) delays.push(ms); else await new Promise(resolve => setTimeout(resolve, ms)); },
}));
const issuer = "https://issuer.example", resource = "https://world.example", api = "https://api.example";
const settings = { issuer, resource, client_id: "public" };
const identity = "b".repeat(64), requestId = "a".repeat(32);
let dir: string, file: string, destination: string, rotation: string, delivery: string, apiAccess: string;
let calls: { path: string; method: string; body?: Record<string, unknown> }[], grants: string[], delays: number[];
let reply: () => Response;
function access(aud: string, sub = "user_abc", client_id = settings.client_id) {
	const payload = Buffer.from(JSON.stringify({ iss: issuer, sub, client_id, aud, exp: Math.floor(Date.now()/1000) + 600 })).toString("base64url");
	return [randomUUID(), payload, randomUUID()].join(".");
}
beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), "sk-api-"));
	file = join(dir, "managed.json");
	destination = join(dir, "new");
	rotation = randomUUID(); delivery = randomUUID(); apiAccess = randomUUID();
	calls = []; grants = []; delays = [];
	writeOidcCredential(file, { format: "spellkave-oidc-v1", ...settings, access_token: access(resource), refresh_token: rotation, expires_at: Date.now()+600_000 });
	reply = () => Response.json({ name: "dev-ab-1", identity, secret: delivery });
	vi.stubGlobal("fetch", async (input: string, init: RequestInit) => {
		const url = String(input);
		if (url === issuer + "/.well-known/openid-configuration") return Response.json({ issuer, token_endpoint: issuer + "/token" });
		if (url === issuer + "/token") {
			const form = new URLSearchParams(String(init.body));
			if (form.get("refresh_token") !== rotation) throw new Error("stale grant");
			rotation = randomUUID();
			const aud = form.get("resource")!;
			grants.push(aud);
			const value = access(aud);
			if (aud === api) apiAccess = value;
			return Response.json({ access_token: value, refresh_token: rotation });
		}
		if (init.redirect !== "error" || url.indexOf(api + "/v1/") !== 0 || new Headers(init.headers).get("authorization") !== "Bearer " + apiAccess) throw new Error("wrong destination or audience");
		calls.push({ path: url.slice(api.length), method: init.method!, ...(init.body ? { body: JSON.parse(String(init.body)) } : {}) });
		return reply();
	});
});
afterEach(() => { vi.unstubAllGlobals(); rmSync(dir, { recursive: true, force: true }); });
async function cli(...args: string[]) {
	const io = collect();
	const code = await runCli(["--format", "json", ...args], io.io, undefined, undefined, { worldManagement: {
		login: () => ({ url: resource, identity: { credential: { kind: "file", path: file } }, login: { issuer, client_id: settings.client_id, audience: resource, api_url: api } }),
		names: () => [], read: () => undefined, write() {}, inspect: async () => "owner", reset: async () => { throw new Error(); },
	} });
	const output = [...io.out, ...io.err].join("\n");
	expect([delivery, rotation, apiAccess].some(value => output.includes(value))).toBe(false);
	return { code, output };
}

it("sends the API shapes, confirms identities and keeps the world grant separate", async () => {
	const readers = join(dir, "readers.json");
	writeFileSync(readers, "[]");
	const name = "dev-ab-1", owner = "user_abc";
	const routes: [string[], string, string, object][] = [
		[["world", "create", name, "--owner", owner, "--server-version", "v1.2.3"], "POST", "/worlds", { name, owner, server_version: "v1.2.3" }],
		[["world", "owner", "set", name, "--owner", "none"], "PUT", "/worlds/"+name+"/owner", { owner: null }],
		[["world", "readers", "set", name, "--file", readers, "--confirm", identity], "PUT", "/worlds/"+name+"/readers", { identity, readers: [] }],
		[["world", "withdraw", name, "--confirm", identity], "POST", "/worlds/"+name+"/withdraw", { identity }],
		[["world", "restore", name, "--confirm", identity], "POST", "/worlds/"+name+"/restore", { identity }],
		[["world", "delete", name, "--confirm", identity], "DELETE", "/worlds/"+name, { identity }],
		[["machine", "secret", "retire", "app", "rev"], "DELETE", "/machines/app/secrets/rev", {}],
		[["machine", "remove", "app"], "DELETE", "/machines/app", {}],
	];
	for (const [args, method, path, body] of routes) {
		expect((await cli(...args, "--request-id", requestId)).code, path).toBe(0);
		expect(calls.at(-1)).toEqual({ method, path: "/v1"+path, body: { ...body, requestId } });
	}
	expect((await cli("world", "show", name)).code).toBe(0);
	reply = () => Response.json({ worlds: [{ identity }], machines: [{ applicationId: "app", secret: delivery }] });
	for (const noun of ["world", "machine"]) expect((await cli(noun, "list")).code).toBe(0);
	expect(calls.slice(-3).map(c => [c.method, c.path])).toEqual([["GET", "/v1/worlds/"+name], ["GET", "/v1/worlds"], ["GET", "/v1/machines"]]);
	expect(grants).toEqual([api]);
});
it("serializes both refresh directions and recovers an interrupted API rotation", async () => {
	const current = readOidcCredential(file);
	current.expires_at = 0;
	writeOidcCredential(file, current);
	rotation = randomUUID();
	persistOidcResponse(file, current, { access_token: access(api), refresh_token: rotation }, current, "refresh", api);
	const resolve = () => resolveApiAccess(file, settings, api, new AbortController().signal);
	await Promise.all([resolve(), refreshOidcCredential(file), resolve()]);
	expect(grants).toEqual([resource]);
	const installed = readOidcCredential(file);
	expect(installed.refresh_token === rotation && installed.api?.resource === api).toBe(true);
	installed.api!.expires_at = 0;
	writeOidcCredential(file, installed);
	await Promise.all([resolve(), resolve()]);
	expect(grants).toEqual([resource, api]);
});
it("blocks a world-only response before API dispatch", async () => {
	const current = readOidcCredential(file);
	persistOidcResponse(file, current, { access_token: access(resource), refresh_token: randomUUID() }, current, "refresh", api);
	expect((await cli("world", "list")).code).toBe(1);
	expect(calls).toHaveLength(0);
});
it.each([["create", "worker"], ["secret", "add", "app"]])("delivers %s only to a new private file", async (...args) => {
	reply = () => Response.json({ applicationId: "app", secretId: "rev", secret: delivery });
	const run = () => cli("machine", ...args, "--secret-file", destination);
	expect((await run()).code).toBe(0);
	expect(statSync(destination).mode & 0o777).toBe(0o600);
	expect(readFileSync(destination, "utf8") === delivery).toBe(true);
	expect((await run()).code).toBe(1);
	expect(calls).toHaveLength(1);
	expect(calls[0]?.path).toBe(args[0] === "create" ? "/v1/machines" : "/v1/machines/app/secrets");
});
it("handles metadata-only replay and retries edge throttling with one request ID", async () => {
	reply = () => calls.length < 3 ? new Response("", { status: 429 }) : Response.json({ applicationId: "app", secretId: "rev" });
	const result = await cli("machine", "create", "worker", "--secret-file", destination);
	expect(result.code).toBe(1);
	expect(result.output).toContain("Replays");
	expect(existsSync(destination)).toBe(false);
	expect(delays).toEqual([10000, 20000]);
	expect(calls[0]?.body?.requestId).toMatch(/^[a-f0-9]{32}$/);
	expect(calls[0]).toEqual(calls[1]); expect(calls[0]).toEqual(calls[2]);
});
it.each([[401, "unauthorized", "Sign in again"], [403, "forbidden", "Not allowed"]] as const)("reports HTTP %s safely", async (status, error, guidance) => {
	reply = () => Response.json({ error, detail: delivery }, { status });
	const result = await cli("world", "list");
	expect(result.code).toBe(2);
	expect(result.output).toContain("HTTP "+status+" "+error);
	expect(result.output).toContain(guidance);
});

it("uses the machine's environment audience without a person refresh", async () => {
	const machine = { ...settings, resource: "client_environment", grant_type: "client_credentials" as const,
		client_secret: { kind: "env_var" as const, name: "EXAMPLE_BINDING" } };
	const value = access(machine.resource, machine.client_id);
	writeOidcCredential(file, { format: "spellkave-oidc-v1", ...machine, access_token: value, refresh_token: "", expires_at: Date.now()+600_000 });
	const result = await resolveApiAccess(file, machine, api, new AbortController().signal);
	expect(result === value).toBe(true);
	expect(grants).toEqual([]);
});

it("refuses unsafe destinations, missing confirmation and a missing secret destination before refresh", async () => {
	for (const url of ["http://api.example", "https://api.example/?query", "https://name@api.example", resource])
		expect((await cli("world", "list", "--api-url", url)).code).toBe(1);
	expect((await cli("world", "delete", "dev-ab-1")).code).toBe(1);
	expect((await cli("machine", "create", "worker")).code).toBe(1);
	expect(grants).toEqual([]);
	expect(calls).toEqual([]);
});

it("does not render a bearer reflected in a metadata field", async () => {
	reply = () => Response.json({ worlds: [{ name: apiAccess }] });
	expect((await cli("world", "list")).code).toBe(1);
});

it("reports an uncertain write with the original ID and no transport diagnostic", async () => {
	reply = () => { throw new Error(delivery); };
	const result = await cli("world", "withdraw", "dev-ab-1", "--confirm", identity);
	expect(result.code).toBe(1);
	expect(result.output).toContain("--request-id " + calls[0]!.body!.requestId);
});
