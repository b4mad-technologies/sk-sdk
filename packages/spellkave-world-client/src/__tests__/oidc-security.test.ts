import { afterEach, expect, it, vi } from "vitest";
import { createServer } from "node:http";
import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { discoverOidc, oidcUrl, authorizeOidc, readOidcCredential, refreshOidcCredential, persistOidcResponse, oidcPendingFile, withOidcLock, writeOidcCredential, type OidcCredential } from "../core/oidc.ts";
import { resolveCredential, resolveCredentialAsync } from "../core/node-io.ts";

const cleanup: (() => unknown | Promise<unknown>)[] = [];
afterEach(async () => { for (const work of cleanup.splice(0).reverse()) await work(); vi.restoreAllMocks(); });
function scratch() { const root = mkdtempSync(join(tmpdir(), "oidc-security-")); cleanup.push(() => rmSync(root, { recursive: true, force: true })); return join(root, "oidc.json"); }
function deadPid() { return spawnSync(process.execPath, ["-e", ""], { stdio: "ignore" }).pid; }
async function provider(options: { invalidAudience?: boolean; invalidGrant?: boolean; hangGrant?: boolean; loopback?: boolean } = {}) {
	let issuer = "", grants = 0, onGrant!: () => void;
	const received = new Promise<void>(resolve => { onGrant = resolve; });
	const expiry = Math.floor(Date.now()/1000) + 600;
	const token = (aud = "https://world.example") => `e30.${Buffer.from(JSON.stringify({ iss: issuer, sub: "person", aud, exp: expiry })).toString("base64url")}.signature`;
	const server = createServer(async (req, res) => {
		res.setHeader("content-type", "application/json");
		if (req.url!.startsWith("/.well-known/")) return void res.end(JSON.stringify({ issuer, token_endpoint: `${issuer}/token`, authorization_endpoint: `${issuer}/authorize`, ...(!options.loopback ? { device_authorization_endpoint: `${issuer}/device` } : {}) }));
		if (req.url === "/device") return void res.end(JSON.stringify({ device_code: "private-device", user_code: "CODE", verification_uri: `${issuer}/verify`, expires_in: 300, interval: 5 }));
		let body = ""; for await (const chunk of req) body += chunk;
		const form = new URLSearchParams(body); expect(form.get("resource")).toBe("https://world.example");
		onGrant(); if (options.hangGrant) return;
		if (options.invalidGrant) { res.statusCode = 400; return void res.end('{"error":"invalid_grant"}'); }
		grants++; res.end(JSON.stringify({ access_token: token(options.invalidAudience ? "foreign" : undefined), refresh_token: "rotated-private-refresh" }));
	});
	await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
	const address = server.address(); if (!address || typeof address === "string") throw new Error(); issuer = `http://127.0.0.1:${address.port}`;
	cleanup.push(async () => { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); });
	const settings = { issuer, client_id: "public-cli", resource: "https://world.example" };
	const record = (): OidcCredential => ({ format: "spellkave-oidc-v1", ...settings, access_token: token(), refresh_token: "original-private-refresh", expires_at: 0 });
	return { settings, token, record, received, grants: () => grants };
}
it("requires exact discovery issuer matching, including a trailing slash", async () => {
	const issuer = "https://faithful-century-17.authkit.app";
	vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ issuer: `${issuer}/`, token_endpoint: `${issuer}/token` }));
	await expect(discoverOidc(issuer)).rejects.toThrow("issuer mismatch");
});
it("rejects insecure non-loopback OIDC URLs before any network request", async () => {
	const fetch = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Unexpected network request"));
	await expect(discoverOidc("http://faithful-century-17.authkit.app")).rejects.toThrow("HTTPS");
	expect(() => oidcUrl("http://localhost/token")).toThrow("HTTPS");
	expect(() => oidcUrl("http://[::1]/token")).toThrow("HTTPS");
	expect(fetch).not.toHaveBeenCalled();
});
it("recovers a lock belonging to a dead local pid", async () => {
	const path = scratch();
	writeFileSync(`${path}.lock`, JSON.stringify({ pid: deadPid(), host: hostname(), owner: "dead-owner", created_at: Date.now() }), { mode: 0o600 });
	await withOidcLock(path, async () => { const held = JSON.parse(readFileSync(`${path}.lock`, "utf8")); expect(held.pid).toBe(process.pid); expect(held.owner).not.toBe("dead-owner"); });
	expect(existsSync(`${path}.lock`)).toBe(false);
});
it("never removes a replacement owner's lock", async () => {
	const path = scratch(), replacement = { pid: process.pid, host: hostname(), owner: "replacement", created_at: Date.now() };
	await withOidcLock(path, async () => { writeFileSync(`${path}.lock`, JSON.stringify(replacement)); });
	expect(JSON.parse(readFileSync(`${path}.lock`, "utf8"))).toEqual(replacement);
});
it("aborts device authorization after instructions without acquiring a credential lock", async () => {
	const p = await provider(), path = scratch(), controller = new AbortController();
	await expect(authorizeOidc(p.settings, { signal: controller.signal, notice: () => { expect(existsSync(`${path}.lock`)).toBe(false); controller.abort(); } })).rejects.toThrow();
	expect(p.grants()).toBe(0); expect(existsSync(path)).toBe(false); expect(existsSync(`${path}.lock`)).toBe(false);
});
it("aborts and closes the loopback callback server", async () => {
	const p = await provider({ loopback: true }), controller = new AbortController(); let redirect = "";
	await expect(authorizeOidc(p.settings, { signal: controller.signal, notice: ({ verification_uri }) => { redirect = new URL(verification_uri).searchParams.get("redirect_uri")!; controller.abort(); } })).rejects.toThrow("cancelled");
	await expect(fetch(redirect)).rejects.toThrow();
});
it("retains the newest successful response before audience validation fails", async () => {
	const p = await provider({ invalidAudience: true }), path = scratch(); writeOidcCredential(path, p.record());
	await expect(refreshOidcCredential(path)).rejects.toThrow("newest refresh token retained");
	expect(readOidcCredential(path).refresh_token).toBe("original-private-refresh");
	const stored = readOidcCredential(oidcPendingFile(path)); expect(stored.refresh_token).toBe("rotated-private-refresh"); expect(stored.pending_response?.access_token).toBe(p.token("foreign"));
	await expect(resolveCredentialAsync({ kind: "file", path })).rejects.toThrow("newest refresh token retained");
	expect(p.grants()).toBe(1); expect(existsSync(`${path}.lock`)).toBe(false);
});
it("keeps credentials unchanged on invalid_grant", async () => {
	const p = await provider({ invalidGrant: true }), path = scratch(); writeOidcCredential(path, p.record()); const original = readFileSync(path, "utf8");
	await expect(refreshOidcCredential(path)).rejects.toThrow("invalid_grant"); expect(readFileSync(path, "utf8")).toBe(original); expect(existsSync(`${path}.lock`)).toBe(false);
});
it("removes a dead writer's private temporary file while preserving a live writer's file", async () => {
	const p = await provider(), path = scratch(), prefix = `${path}.${Buffer.from(hostname()).toString("hex")}`;
	const dead = `${prefix}.${deadPid()}.dead.tmp`, live = `${prefix}.${process.pid}.live.tmp`;
	writeFileSync(dead, "private-leftover", { mode: 0o600 }); writeFileSync(live, "private-live", { mode: 0o600 });
	const legacy = `${path}.legacy.tmp`; writeFileSync(legacy, "private-old-leftover", { mode: 0o600 }); utimesSync(legacy, new Date(0), new Date(0));
	writeOidcCredential(path, p.record()); expect(existsSync(dead)).toBe(false); expect(existsSync(live)).toBe(true); expect(existsSync(legacy)).toBe(false);
});
it("releases a refresh worker's owned lock on SIGTERM", async () => {
	const p = await provider({ hangGrant: true }), path = scratch(); writeOidcCredential(path, p.record());
	const worker = fileURLToPath(new URL("../core/oidc-refresh-worker.mjs", import.meta.url));
	const child = spawn(process.execPath, [worker, path], { stdio: "ignore" });
	const exited = new Promise(resolve => child.once("exit", resolve));
	cleanup.push(() => child.kill("SIGKILL"));
	await p.received; child.kill("SIGTERM"); await exited; expect(existsSync(`${path}.lock`)).toBe(false);
}, 15_000);
it("a timed-out writer retains a received rotation, which the next resolver validates without another grant", async () => {
	const p = await provider(), path = scratch(), original = p.record(); writeOidcCredential(path, original);
	const module = fileURLToPath(new URL("../core/oidc.ts", import.meta.url));
	const script = `const {withOidcLock,persistOidcResponse}=await import(process.argv[1]); const {readFileSync}=await import('node:fs'); const old=JSON.parse(readFileSync(process.argv[2],'utf8')); await withOidcLock(process.argv[2],async()=>{persistOidcResponse(process.argv[2],old,{access_token:old.access_token,refresh_token:'newest-private-refresh'},old); console.log('persisted'); await new Promise(()=>{setInterval(()=>{},1000);});});`;
	const child = spawn(process.execPath, ["--import", "tsx", "--input-type=module", "-e", script, module, path], { stdio: ["ignore", "pipe", "pipe"] });
	// This test driver supplies only a synthetic record; production workers receive only the file path.
	const exited = new Promise(resolve => child.once("exit", resolve));
	cleanup.push(() => child.kill("SIGKILL"));
	await new Promise<void>(resolve => child.stdout.once("data", () => { setTimeout(() => child.kill("SIGTERM"), 20); resolve(); })); await exited;
	expect(readOidcCredential(oidcPendingFile(path)).refresh_token).toBe("newest-private-refresh"); expect(existsSync(`${path}.lock`)).toBe(true);
	expect(await resolveCredentialAsync({ kind: "file", path })).toBe(original.access_token); expect(existsSync(oidcPendingFile(path))).toBe(false); expect(existsSync(`${path}.lock`)).toBe(false); expect(p.grants()).toBe(0);
}, 15_000);

it("runs the source compatibility worker under node_modules without a third-party TS loader", async () => {
	const p = await provider(), path = scratch(); writeOidcCredential(path, p.record());
	const directory = join(path + ".installation", "node_modules/@spellkave/world-client/src/core"); mkdirSync(directory, { recursive: true });
	for (const name of ["oidc-refresh-worker.mjs", "oidc-refresh-worker.ts", "oidc.ts", "private-file.ts", "world-identity.ts"]) copyFileSync(fileURLToPath(new URL(`../core/${name}`, import.meta.url)), join(directory, name));
	const child = spawn(process.execPath, [join(directory, "oidc-refresh-worker.mjs"), path], { env: { ...process.env, NODE_OPTIONS: "", NODE_PATH: "" }, stdio: ["ignore", "pipe", "pipe"] });
	let stderr = ""; child.stderr.on("data", data => { stderr += data; });
	const code = await new Promise(resolve => child.once("exit", resolve)); expect(code, stderr).toBe(0); expect(readOidcCredential(path).refresh_token).toBe("rotated-private-refresh");
}, 15_000);
it("an actual refresh worker budget expiring after persistence keeps the rotated token for recovery", async () => {
	const p = await provider(), path = scratch(); writeOidcCredential(path, p.record());
	const hook = path + ".timeout-hook.mjs";
	writeFileSync(hook, `import fs from 'node:fs'; import {syncBuiltinESMExports} from 'node:module';
const deadline=new AbortController(), timeout=AbortSignal.timeout.bind(AbortSignal), rename=fs.renameSync;
AbortSignal.timeout=ms=>ms===30000?deadline.signal:timeout(ms);
fs.renameSync=(from,to)=>{rename(from,to);if(to===process.argv[2].slice(0,-5)+'.pending.json'&&JSON.parse(fs.readFileSync(to,'utf8')).pending_response)deadline.abort(new DOMException('Worker budget expired','TimeoutError'));};
syncBuiltinESMExports();`, { mode: 0o600 });
	const worker = fileURLToPath(new URL("../core/oidc-refresh-worker.mjs", import.meta.url));
	const child = spawn(process.execPath, ["--import", hook, worker, path], { stdio: ["ignore", "pipe", "pipe"] });
	const code = await new Promise(resolve => child.once("exit", resolve)); expect(code).toBe(1);
	expect(readOidcCredential(path).refresh_token).toBe("original-private-refresh");
	const saved = readOidcCredential(oidcPendingFile(path)); expect(saved.refresh_token).toBe("rotated-private-refresh"); expect(saved.pending_response).toBeDefined(); expect(existsSync(`${path}.lock`)).toBe(false);
	expect(await resolveCredentialAsync({ kind: "file", path })).toBe(saved.pending_response!.access_token); expect(p.grants()).toBe(1);
}, 15_000);

it("uses a valid credential without taking a busy profile lock", async () => {
	const p = await provider(), path = scratch(), record = { ...p.record(), expires_at: Date.now() + 600_000 };
	writeOidcCredential(path, record);
	await withOidcLock(path, async () => {
		const held = readFileSync(`${path}.lock`, "utf8");
		expect(await resolveCredentialAsync({ kind: "file", path })).toBe(record.access_token);
		await refreshOidcCredential(path);
		expect(readFileSync(`${path}.lock`, "utf8")).toBe(held);
	});
	expect(p.grants()).toBe(0);
});
it("waits beyond the old ten-second cutoff and re-reads another holder's fresh credential", async () => {
	const p = await provider(), path = scratch(); writeOidcCredential(path, p.record());
	let now = Date.now(); vi.spyOn(Date, "now").mockImplementation(() => now);
	let waiting!: Promise<Error | null>;
	await withOidcLock(path, async () => {
		waiting = refreshOidcCredential(path).then(() => null, error => error);
		now += 12_000;
		await new Promise(resolve => setTimeout(resolve, 80));
		writeOidcCredential(path, { ...p.record(), expires_at: now + 600_000 });
	});
	expect(await waiting).toBeNull(); expect(p.grants()).toBe(0);
});
it("does not install a process SIGTERM handler in in-process lock holders", async () => {
	const path = scratch(), before = process.listeners("SIGTERM");
	await withOidcLock(path, async () => { expect(process.listeners("SIGTERM")).toEqual(before); });
	expect(process.listeners("SIGTERM")).toEqual(before);
});
it("expires the local device-code deadline without a provider expired_token response", async () => {
	const p = await provider(); let now = 0;
	await expect(authorizeOidc(p.settings, { notice() {}, now: () => now, wait: async () => { now += 301_000; } })).rejects.toThrow("expired_token");
	expect(p.grants()).toBe(0);
});

it("recovers pending-only credentials through both Node resolver paths without another grant", async () => {
	const p = await provider(), asyncPath = scratch(), syncPath = scratch();
	const data = { access_token: p.token(), refresh_token: "private-pending-only" };
	persistOidcResponse(asyncPath, p.settings, data); expect(existsSync(asyncPath)).toBe(false);
	expect(await resolveCredentialAsync({ kind: "file", path: asyncPath })).toBe(data.access_token);
	persistOidcResponse(syncPath, p.settings, data); expect(existsSync(syncPath)).toBe(false);
	expect(resolveCredential({ kind: "file", path: syncPath })).toBe(data.access_token);
	expect(existsSync(oidcPendingFile(asyncPath))).toBe(false); expect(existsSync(oidcPendingFile(syncPath))).toBe(false); expect(p.grants()).toBe(0);
}, 15_000);

it.each(["failed-login", "different-refresh"])("discards a stale %s journal and refreshes the working credential", async kind => {
	const p = await provider(), path = scratch(), record = p.record(); writeOidcCredential(path, record);
	persistOidcResponse(path, p.settings, { access_token: p.token("foreign"), refresh_token: "stale-private-refresh" }, kind === "different-refresh" ? { ...record, refresh_token: "unrelated-private-refresh" } : undefined);
	expect(await resolveCredentialAsync({ kind: "file", path })).toBe(readOidcCredential(path).access_token);
	expect(readOidcCredential(path).refresh_token).toBe("rotated-private-refresh");
	expect(p.grants()).toBe(1); expect(existsSync(oidcPendingFile(path))).toBe(false);
});
