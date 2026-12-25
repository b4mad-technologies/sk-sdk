import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { recoverOidcPending, oidcPendingFile, persistOidcResponse, readOidcCredential, refreshOidcCredential, resolveApiAccess, writeOidcCredential } from "@spellkave/world-client/oidc";
import { managementOperations, type WorldManagementServices } from "@spellkave/host/node";
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import { runCli } from "../cli.ts";
import { collect } from "./helpers.ts";

vi.mock("node:timers/promises", async importOriginal => ({
	...await importOriginal<typeof import("node:timers/promises")>(),
	setTimeout: async (ms: number) => { if (ms >= 10_000) delays.push(ms); else await new Promise(resolve => setTimeout(resolve, ms)); },
}));
const issuer = "https://issuer.example", resource = "https://world.example", api = "https://api-test.spellkave.com";
const settings = { issuer, resource, client_id: "public" };
const identity = "b".repeat(64), requestId = "a".repeat(32);
let dir: string, file: string, destination: string, rotation: string, delivery: string, apiAccess: string;
let calls: { path: string; method: string; body?: Record<string, unknown> }[], grants: string[], delays: number[];
let apiUrl: string, machineLogin: boolean;
let reply: () => Response;
function access(aud: string, sub = "user_abc", client_id = settings.client_id, lifetime = 600) {
	const payload = Buffer.from(JSON.stringify({ iss: issuer, sub, client_id, aud, exp: Math.floor(Date.now()/1000) + lifetime })).toString("base64url");
	return [randomUUID(), payload, randomUUID()].join(".");
}
beforeEach(() => {
	apiUrl = api; machineLogin = false;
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
			if (aud === apiUrl) apiAccess = value;
			return Response.json({ access_token: value, refresh_token: rotation });
		}
		if (init.redirect !== "error" || url.indexOf(apiUrl + "/v1/") !== 0 || new Headers(init.headers).get("authorization") !== "Bearer " + apiAccess) throw new Error("wrong destination or audience");
		calls.push({ path: url.slice(apiUrl.length), method: init.method!, ...(init.body ? { body: JSON.parse(String(init.body)) } : {}) });
		return reply();
	});
});
afterEach(() => { vi.unstubAllGlobals(); rmSync(dir, { recursive: true, force: true }); });
function worldManagement(): WorldManagementServices {
	return {
		login: () => ({ url: machineLogin ? "client_environment" : resource, identity: { credential: { kind: "file", path: file } }, login: { issuer, client_id: settings.client_id, audience: machineLogin ? "client_environment" : resource, api_url: apiUrl, ...(machineLogin ? { grant_type: "client_credentials" as const } : {}) } }),
		names: () => [], read: () => undefined, write() {}, inspect: async () => "owner", reset: async () => { throw new Error(); },
	};
}
async function cli(...args: string[]) {
	const io = collect();
	const code = await runCli(["--format", "json", ...args], io.io, undefined, undefined, { worldManagement: worldManagement() });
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
		[["world", "owner", "set", name, "--owner", "none", "--confirm", identity], "PUT", "/worlds/"+name+"/owner", { owner: null, identity }],
		[["world", "owner", "set", name, "--owner", owner], "PUT", "/worlds/"+name+"/owner", { owner }],
		[["world", "readers", "set", name, "--file", readers, "--confirm", identity], "PUT", "/worlds/"+name+"/readers", { identity, readers: [] }],
		[["world", "withdraw", name, "--confirm", identity], "POST", "/worlds/"+name+"/withdraw", { identity }],
		[["world", "restore", name, "--confirm", identity], "POST", "/worlds/"+name+"/restore", { identity }],
		[["world", "delete", name, "--confirm", identity], "DELETE", "/worlds/"+name, { identity }],
		[["machine", "secret", "retire", "app", "rev", "--confirm", "rev"], "DELETE", "/machines/app/secrets/rev", {}],
		[["machine", "remove", "app", "--confirm", "app"], "DELETE", "/machines/app", {}],
	];
	for (const [args, method, path, body] of routes) {
		expect((await cli(...args, "--request-id", requestId)).code, path).toBe(0);
		expect(calls.at(-1)).toEqual({ method, path: "/v1"+path, body: { ...body, requestId } });
	}
	expect((await cli("world", "show", name)).code).toBe(0);
	reply = () => Response.json({ worlds: [{ identity }], machines: [{ applicationId: "app", secret: delivery }] });
	for (const noun of ["world", "machine"]) expect((await cli(noun, "list", ...(noun === "world" ? ["--hosted"] : []))).code).toBe(0);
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
	expect((await cli("world", "list", "--hosted")).code).toBe(1);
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
	expect(result.output).not.toContain("Retry the same write");
	expect(JSON.parse(result.output).requestId).toBe(calls[0]?.body?.requestId);
	expect(existsSync(destination)).toBe(false);
	expect(delays).toEqual([10000, 20000]);
	expect(calls[0]?.body?.requestId).toMatch(/^[a-f0-9]{32}$/);
	expect(calls[0]).toEqual(calls[1]); expect(calls[0]).toEqual(calls[2]);
});
it.each([[401, "unauthorized", "Sign in again"], [403, "forbidden", "Not allowed"]] as const)("reports HTTP %s safely", async (status, error, guidance) => {
	reply = () => Response.json({ error, detail: delivery }, { status });
	const result = await cli("world", "list", "--hosted");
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
		expect((await cli("world", "list", "--hosted", "--api-url", url)).code).toBe(1);
	expect((await cli("world", "delete", "dev-ab-1")).code).toBe(1);
	expect((await cli("machine", "create", "worker")).code).toBe(1);
	expect(grants).toEqual([]);
	expect(calls).toEqual([]);
});

it("does not render a bearer reflected in a metadata field", async () => {
	reply = () => Response.json({ worlds: [{ name: apiAccess }] });
	expect((await cli("world", "list", "--hosted")).code).toBe(1);
});

it("reports an uncertain write with the original ID and no transport diagnostic", async () => {
	reply = () => { throw new Error(delivery); };
	const result = await cli("world", "withdraw", "dev-ab-1", "--confirm", identity);
	expect(result.code).toBe(1);
	expect(result.output).toContain("--request-id " + calls[0]!.body!.requestId);
	expect(JSON.parse(result.output).requestId).toBe(calls[0]!.body!.requestId);
});

it("requires explicit consent for a custom person origin and never accepts one for machines", async () => {
	apiUrl = "https://custom.example";
	reply = () => Response.json({ worlds: [] });
	expect((await cli("world", "list", "--hosted")).output).toContain("--allow-custom-api");
	expect(grants).toEqual([]);
	expect((await cli("world", "list", "--hosted", "--allow-custom-api")).code).toBe(0);
	expect(grants).toEqual([apiUrl]);
	machineLogin = true;
	apiAccess = access("client_environment", settings.client_id);
	writeOidcCredential(file, { format: "spellkave-oidc-v1", ...settings, resource: "client_environment",
		grant_type: "client_credentials", client_secret: { kind: "env_var", name: "EXAMPLE_BINDING" },
		access_token: apiAccess, refresh_token: "", expires_at: Date.now()+600_000 });
	for (const flags of [[], ["--allow-custom-api"], ["--api-url", apiUrl, "--allow-custom-api"]])
		expect((await cli("world", "list", "--hosted", ...flags)).output).toContain("Machines can use only");
	expect(calls).toHaveLength(1);
	for (apiUrl of [api, "https://api.spellkave.com"]) expect((await cli("world", "list", "--hosted")).code).toBe(0);
	expect(calls).toHaveLength(3);
});

it.each([api, resource])("recovers a rotation after the journaled access expired for %s", async audience => {
	const current = readOidcCredential(file);
	current.expires_at = 0;
	if (audience === api) current.api = { resource: api, access_token: access(api), expires_at: Date.now()+600_000 };
	writeOidcCredential(file, current);
	rotation = randomUUID();
	persistOidcResponse(file, current, { access_token: access(audience, "user_abc", settings.client_id, -60), refresh_token: rotation },
		current, "refresh", audience === api ? api : undefined);
	if (audience === api) await resolveApiAccess(file, settings, api, new AbortController().signal);
	else await refreshOidcCredential(file);
	expect(grants).toEqual([audience]);
	expect(readOidcCredential(file).refresh_token === rotation).toBe(true);
});

it("keeps local and hosted list record shapes separate, independent of selector position", async () => {
	reply = () => Response.json({ worlds: [{ identity }] });
	for (const args of [["world", "list"], ["world", "list", "--local"], ["world", "--local", "list"], ["--local", "world", "list"]])
		expect(JSON.parse((await cli(...args)).output)).toEqual({ kind: "world_list", worlds: [] });
	expect(calls).toHaveLength(0);
	for (const args of [["world", "list", "--hosted"], ["--hosted", "world", "list"], ["world", "--hosted", "list"], ["world", "list", "--api-url", api, "--hosted"]])
		expect(JSON.parse((await cli(...args)).output)).toEqual({ kind: "hosted_world_list", worlds: [{ identity }] });
	expect((await cli("world", "list", "--local", "extra")).code).toBe(1);
	expect((await cli("world", "list", "--local", "--hosted")).code).toBe(1);
});

it("requires confirmation and sends no mutation on a mismatch", async () => {
	for (const args of [["machine", "remove", "app"], ["machine", "secret", "retire", "app", "rev"], ["world", "owner", "set", "dev-ab-1", "--owner", "none"]]) {
		expect((await cli(...args)).code).toBe(1);
		expect((await cli(...args, "--confirm", "c".repeat(64))).code).toBe(1);
	}
	expect(calls).toEqual([{ method: "GET", path: "/v1/worlds/dev-ab-1" }]);
});

it("finishes cleanup after a crash between installing a recovered rotation and deleting its journal", () => {
	const current = readOidcCredential(file);
	const pending = persistOidcResponse(file, current, { access_token: access(api, "user_abc", settings.client_id, -60),
		refresh_token: randomUUID() }, current, "refresh", api);
	writeOidcCredential(file, { ...current, refresh_token: pending.refresh_token });
	expect(recoverOidcPending(file, true)).toBeUndefined();
	expect(existsSync(oidcPendingFile(file))).toBe(false);
});

it.each(["user_abc", "none"])("reports a strict older API refusal without dropping identity for owner %s", async owner => {
	reply = () => {
		const call = calls.at(-1)!;
		if (call.method === "GET") return Response.json({ identity });
		const unknown = Object.keys(call.body ?? {}).some(key => key !== "owner" && key !== "requestId");
		return unknown ? Response.json({ error: "invalid_request" }, { status: 400 }) : Response.json({ updated: true });
	};
	const result = await cli("world", "owner", "set", "dev-ab-1", "--owner", owner, "--confirm", identity);
	expect(result.code).toBe(2);
	expect(JSON.parse(result.output).outcome).toMatchObject({
		code: "invalid_request", message: expect.stringContaining("HTTP 400"),
	});
	expect(calls.map(c => c.method)).toEqual(["GET", "PUT"]);
	expect(calls[1]?.body).toMatchObject({ owner: owner === "none" ? null : owner, identity });
});

it("reports an identity mismatch detected during the owner write without retrying", async () => {
	reply = () => calls.length === 1 ? Response.json({ identity })
		: Response.json({ error: "identity_mismatch" }, { status: 409 });
	const result = await cli("world", "owner", "set", "dev-ab-1", "--owner", "none", "--confirm", identity);
	expect(result.code).toBe(2);
	expect(calls.map(c => c.method)).toEqual(["GET", "PUT"]);
});

it("checks ownership identity again after a throttled PUT", async () => {
	reply = () => calls.length === 2 ? Response.json({ error: "rate_limit" }, { status: 429 })
		: Response.json({ identity: calls.length === 1 ? identity : "c".repeat(64) });
	const result = await cli("world", "owner", "set", "dev-ab-1", "--owner", "none", "--confirm", identity);
	expect(result.code).toBe(1);
	expect(calls.map(c => c.method)).toEqual(["GET", "PUT", "GET"]);
});

it.each([
	[403, "forbidden", false], [403, "developer_required", false],
	[409, "identity_mismatch", false], [409, "lifecycle_refused", false],
	[429, "rate_limit", true], [503, "unavailable", true],
] as const)("keeps the write ID and gives retry guidance only when useful for HTTP %s %s", async (status, error, retry) => {
	reply = () => Response.json({ error }, { status });
	const result = await cli("world", "withdraw", "dev-ab-1", "--confirm", identity);
	expect(result.code).toBe(2);
	const record = JSON.parse(result.output);
	expect(record.requestId).toMatch(/^[a-f0-9]{32}$/);
	expect(record.requestId).toBe(calls[0]!.body!.requestId);
	expect(record.outcome.code).toBe(error);
	expect(record.outcome.message.includes("Retry the same write")).toBe(retry);
	if (retry) expect(record.outcome.message).toContain("--request-id " + record.requestId);
	expect(calls).toHaveLength(status === 429 ? 3 : 1);
});

it("keeps an explicit machine write ID on a permanent refusal", async () => {
	reply = () => Response.json({ error: "protected" }, { status: 403 });
	const result = await cli("machine", "remove", "app", "--confirm", "app", "--request-id", requestId);
	expect(JSON.parse(result.output)).toMatchObject({ requestId, outcome: { code: "protected" } });
	expect(result.output).not.toContain("Retry");
});

it("the management create operation sends the same API request, names its environment and can be repeated safely", async () => {
	const { create } = managementOperations(worldManagement());
	expect(create.name).toBe("world-create");
	expect(Object.keys(create.parameters.properties).sort()).toEqual(["api_url", "name", "owner", "request_id", "server_version"]);
	expect(create.parameters.required).toEqual(expect.arrayContaining(["api_url", "owner", "server_version"]));
	const context = { host: createMemoryOperationHost(), signal: new AbortController().signal, config: {} };
	const world = { owner: "user_abc", server_version: "v1.2.3", api_url: api } as const;
	const outcome = await create.run({ ...world, request_id: requestId }, context);
	expect(outcome).toMatchObject({ kind: "ok", value: { name: "dev-ab-1", identity, requestId } });
	expect(JSON.stringify(outcome)).not.toContain(delivery);
	expect(calls).toEqual([{ method: "POST", path: "/v1/worlds", body: { owner: "user_abc", server_version: "v1.2.3", requestId } }]);
	// A call that names neither a request ID nor a world could not be repeated safely.
	expect(await create.run(world, context)).toMatchObject({ kind: "rejected", code: "invalid_request" });
	// Only the two hosted origins exist for this operation, and none is the default.
	for (const api_url of [undefined, "https://api.example", api + "/", "http://api-test.spellkave.com"])
		await expect(create.run({ ...world, api_url, request_id: requestId } as never, context)).rejects.toThrow();
	expect(calls).toHaveLength(1);
	expect(grants).toEqual([api]);
	// A name alone is enough: a repeat with a new request ID meets the existing name.
	await create.run({ ...world, name: "dev-ab-1" }, context);
	expect(calls.at(-1)!.body).toMatchObject({ name: "dev-ab-1" });
	// The retry hint names the tool field, not the CLI flag.
	reply = () => Response.json({ error: "quota" }, { status: 429 });
	delays.length = 0;
	const throttled = await create.run({ ...world, request_id: "c".repeat(32) }, context);
	expect(throttled).toMatchObject({ kind: "rejected", code: "quota", message: "HTTP 429 quota. Retry the same write with request_id " + "c".repeat(32) + "." });
});

it("audit list and notices read one page, hide client addresses by default and drop unknown fields", async () => {
	const entry = (id: number) => ({ id, at: 1_700_000_000_000 + id, subject: "user_abc", role: "admin", address: "198.51.100.7",
		method: "DELETE", route: "/v1/worlds/:name", target: "test", database: "dev-ab-1", identity, status: 200, requestId, surprise: delivery });
	reply = () => Response.json({ anonymousRefusals: 3, entries: [entry(7), entry(6)], surprise: delivery });
	const hidden = await cli("audit", "list");
	expect(hidden.code).toBe(0);
	expect(calls.at(-1)).toEqual({ method: "GET", path: "/v1/audit" });
	const { address, surprise, ...shown } = entry(7);
	expect(JSON.parse(hidden.output)).toEqual({ kind: "audit_list", anonymousRefusals: 3, addresses: "hidden",
		entries: [shown, { ...shown, id: 6, at: shown.at - 1 }] });
	expect(hidden.output).not.toContain(address);

	const open = await cli("audit", "list", "--show-addresses", "--before", "8");
	expect(calls.at(-1)).toEqual({ method: "GET", path: "/v1/audit?before=8" });
	expect(JSON.parse(open.output)).toMatchObject({ addresses: "shown", entries: [{ id: 7, address }, { id: 6, address }] });

	const notice = { id: 4, at: 1_700_000_000_004, action: "withdraw", database: "dev-ab-1", identity, actor: "user_admin",
		recipient: "owner", subject: "user_abc", state: "pending", attempts: 0, reason: null, settled: null, address: "198.51.100.7" };
	reply = () => Response.json({ delivery: "not_configured", notifications: [notice] });
	const notices = await cli("audit", "notices", "--before", "5");
	expect(notices.code).toBe(0);
	expect(calls.at(-1)).toEqual({ method: "GET", path: "/v1/audit/notifications?before=5" });
	const { address: _, ...row } = notice;
	expect(JSON.parse(notices.output)).toEqual({ kind: "audit_notices", delivery: "not_configured", notifications: [row] });

	// No write, no request ID, and a bad page marker never leaves the machine.
	const sent = calls.length;
	for (const args of [["list", "--before", "0"], ["list", "--before", "x"], ["notices", "--show-addresses"], ["list", "--request-id", requestId]])
		expect((await cli("audit", ...args)).code, args.join(" ")).toBe(1);
	expect(calls).toHaveLength(sent);
	// A developer is refused by the API; a reply in another shape is not printed.
	reply = () => Response.json({ error: "forbidden" }, { status: 403 });
	const refused = await cli("audit", "list");
	expect(refused.code).toBe(2);
	expect(refused.output).toContain("HTTP 403 forbidden. Not allowed.");
	reply = () => Response.json({ entries: "private diagnostic" });
	const malformed = await cli("audit", "list");
	expect(malformed.code).toBe(1);
	expect(malformed.output).not.toContain("private diagnostic");
	// A reply in an unknown shape is named as such; a failed request keeps its own message.
	expect(malformed.output).toContain("Unexpected API reply.");
	reply = () => Response.json({ anonymousRefusals: 0, entries: [{ secretField: "private diagnostic" }] });
	const unknown = await cli("audit", "list");
	expect(unknown.code).toBe(1);
	expect(unknown.output).toContain("Unexpected API reply.");
	expect(unknown.output).not.toContain("private diagnostic");
	reply = () => { throw new Error("socket closed"); };
	const lost = await cli("audit", "list");
	expect(lost.output).toContain("Cannot confirm API result.");
	expect(lost.output).not.toContain("Unexpected API reply.");
});

it("audit text output says that addresses are hidden and how to read the next page", async () => {
	const rows = Array.from({ length: 100 }, (_, index) => ({ id: 300 - index, at: 1_700_000_000_000, subject: "user_abc", role: "admin",
		address: "198.51.100.7", method: "GET", route: "/v1/worlds", target: "test", status: 200 }));
	reply = () => Response.json({ anonymousRefusals: 0, entries: rows });
	const human = async (...args: string[]) => {
		const io = collect();
		expect(await runCli(args, io.io, undefined, undefined, { worldManagement: worldManagement() })).toBe(0);
		return [...io.out, ...io.err].join("\n");
	};
	const hidden = await human("audit", "list");
	expect(hidden).not.toContain("198.51.100.7");
	expect(hidden.match(/addresses hidden; --show-addresses shows them/g)).toHaveLength(1);
	expect(hidden).toContain("Older: sk audit list --before 201");
	const open = await human("audit", "list", "--show-addresses");
	expect(open).toContain("198.51.100.7");
	expect(open).not.toContain("addresses hidden");
	expect(open).toContain("Older: sk audit list --show-addresses --before 201");
	// The hint repeats the profile and the environment of this call, so page two cannot come from another one.
	const pinned = await human("--profile", "ops", "audit", "list", "--api-url", "https://api-test.spellkave.com", "--show-addresses");
	// Text output wraps a long hint, so compare without the line breaks.
	expect(pinned.replace(/\s+/g, " ")).toContain("Older: sk --profile ops audit list --api-url https://api-test.spellkave.com --show-addresses --before 201");
	// A short page is the last one.
	reply = () => Response.json({ delivery: "not_configured", notifications: [] });
	expect(await human("audit", "notices")).not.toContain("Older:");
});
