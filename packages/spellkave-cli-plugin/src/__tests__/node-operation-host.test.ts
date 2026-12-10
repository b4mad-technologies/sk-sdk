import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:http";
import { once } from "node:events";
import { afterEach, expect, it, vi } from "vitest";
import { createNodeOperationHost } from "@spellkave/tool-contracts/operation/node";

const roots: string[] = [];
const signal = new AbortController().signal;
function fixture() {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "operation-host-"))); roots.push(root);
	return { root, host: createNodeOperationHost({ HOST_VALUE: "host" }, root) };
}
afterEach(() => { vi.restoreAllMocks(); for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });

it("creates private files, refuses exclusive collisions, and preserves existing modes", () => {
	const { root, host } = fixture(); const file = join(root, "private", "pid");
	host.writeFile(file, "original", { mode: 0o600, exclusive: true });
	expect(statSync(file).mode & 0o777).toBe(0o600);
	expect(statSync(join(root, "private")).mode & 0o777).toBe(0o700);
	expect(() => host.writeFile(file, "changed", { exclusive: true })).toThrow(expect.objectContaining({ reason: "filesystem" }));
	expect(readFileSync(file, "utf8")).toBe("original");
	host.writeFile(file, "replacement", { mode: 0o644 });
	expect(statSync(file).mode & 0o777).toBe(0o600);
	expect(host.readFile(file)).toBe("replacement");
});

it("renames atomically over a file, removes only files and creates directories recursively", () => {
	const { root, host } = fixture(); const source = join(root, "source"), target = join(root, "target");
	host.writeFile(source, "new"); host.writeFile(target, "old"); host.rename(source, target);
	expect(host.readFile(target)).toBe("new"); expect(host.exists(source)).toBe(false);
	expect(host.remove(target)).toBe(true); expect(host.remove(target)).toBe(false);
	const dir = join(root, "one", "two"); host.mkdir(dir, { mode: 0o700 });
	expect(statSync(dir).mode & 0o777).toBe(0o700);
	expect(() => host.remove(join(root, "one"))).toThrow(expect.objectContaining({ reason: "filesystem" }));
	expect(host.exists(dir)).toBe(true);
	expect(() => host.rename(source, target)).toThrow(expect.objectContaining({ reason: "filesystem" }));
	host.writeFile(target, "file");
	expect(() => host.mkdir(join(target, "dir"))).toThrow(expect.objectContaining({ reason: "filesystem" }));
	expect(() => host.writeFile(join(target, "file"), "bad")).toThrow(expect.objectContaining({ reason: "filesystem" }));
});

it("captures process output and replaces the environment only when supplied", async () => {
	const { root, host } = fixture();
	const args = ["-e", "console.log(process.cwd());console.log(process.env.HOST_VALUE ?? 'absent');console.error(process.env.CHILD_VALUE ?? 'absent');process.exitCode=7"];
	expect(await host.run(process.execPath, args, { signal })).toEqual({ status: 7, stdout: `${root}\nhost\n`, stderr: "absent\n" });
	expect(await host.run(process.execPath, args, { signal, cwd: tmpdir(), env: { CHILD_VALUE: "child" } })).toEqual({ status: 7, stdout: `${realpathSync(tmpdir())}\nabsent\n`, stderr: "child\n" });
});

it("launches detached with append logs, cwd and a replacement environment; signals exactly its pid", async () => {
	const { root, host } = fixture(); const stdout = join(root, "out"), stderr = join(root, "err");
	writeFileSync(stdout, "before\n");
	const { pid } = await host.spawnDetached(process.execPath, ["-e", "console.log(process.cwd());console.log(process.env.HOST_VALUE ?? 'absent');console.error(process.env.CHILD_VALUE);setInterval(()=>{},1000)"],
		{ stdout, stderr, cwd: tmpdir(), env: { CHILD_VALUE: "child" } });
	try {
		expect(pid).toBeGreaterThan(0); expect(host.kill(pid, 0)).toBe(true);
		await vi.waitFor(() => expect(host.readFile(stderr)).toBe("child\n"));
		expect(host.readFile(stdout)).toBe(`before\n${realpathSync(tmpdir())}\nabsent\n`);
		expect(host.kill(pid, "SIGTERM")).toBe(true);
		await vi.waitFor(() => expect(host.kill(pid, 0)).toBe(false));
		expect(host.kill(pid, "SIGKILL")).toBe(false);
	} finally { host.kill(pid, "SIGKILL"); await vi.waitFor(() => expect(host.kill(pid, 0)).toBe(false)); }
});

it("uses host defaults for detached processes and rejects launch failures", async () => {
	const { root, host } = fixture(); const stdout = join(root, "out"), stderr = join(root, "err");
	const { pid } = await host.spawnDetached(process.execPath, ["-e", "console.log(process.cwd());console.error(process.env.HOST_VALUE);setInterval(()=>{},1000)"], { stdout, stderr });
	try {
		await vi.waitFor(() => expect(host.readFile(stderr)).toBe("host\n"));
		expect(host.readFile(stdout)).toBe(`${root}\n`);
	} finally {
		host.kill(pid, "SIGKILL");
		await vi.waitFor(() => expect(host.kill(pid, 0)).toBe(false));
	}
	await expect(host.spawnDetached(join(root, "missing"), [], { stdout, stderr })).rejects.toMatchObject({ reason: "process" });
	await expect(host.spawnDetached(process.execPath, [], { stdout, stderr: root })).rejects.toMatchObject({ reason: "process" });
});

it("lets a detached child survive the process that launched it", async () => {
	const { root, host } = fixture(); const pidFile = join(root, "pid");
	const moduleUrl = pathToFileURL(createRequire(import.meta.url).resolve("@spellkave/tool-contracts/operation/node")).href;
	const script = `import { createNodeOperationHost } from ${JSON.stringify(moduleUrl)};
		const host = createNodeOperationHost({}, ${JSON.stringify(root)});
		const { pid } = await host.spawnDetached(process.execPath, ["-e", "setInterval(()=>{},1000)"],
			${JSON.stringify({ stdout: join(root, "out"), stderr: join(root, "err") })});
		host.writeFile(${JSON.stringify(pidFile)}, String(pid));`;
	const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), 3000);
	try {
		const result = await host.run(process.execPath, ["--input-type=module", "-e", script], { signal: controller.signal });
		expect(result.status).toBe(0);
		expect(host.kill(Number(host.readFile(pidFile)), 0)).toBe(true);
	} finally {
		clearTimeout(timer);
		const pid = Number(host.readFile(pidFile));
		if (pid > 0) host.kill(pid, "SIGKILL");
	}
});

it("refuses group pids and wraps process permission failures", () => {
	const { host } = fixture();
	for (const pid of [0, -1, 0.5, NaN]) expect(() => host.kill(pid, 0)).toThrow(expect.objectContaining({ reason: "process" }));
	vi.spyOn(process, "kill").mockImplementation(() => { throw Object.assign(new Error("denied"), { code: "EPERM" }); });
	expect(() => host.kill(123, 0)).toThrow(expect.objectContaining({ reason: "process" }));
});

it("sleeps and handles both pre-aborted and mid-wait cancellation", async () => {
	const { host } = fixture(); await host.sleep(1, signal);
	await expect(host.sleep(1, AbortSignal.abort())).rejects.toMatchObject({ reason: "aborted" });
	const controller = new AbortController(); const waiting = host.sleep(60_000, controller.signal);
	controller.abort(); await expect(waiting).rejects.toMatchObject({ reason: "aborted" });
});

it("returns HTTP statuses and bodies, forwards request fields, refuses redirects, and times out through body reads", async () => {
	const { host } = fixture(); let redirected = 0;
	const server = createServer(async (req, res) => {
		if (req.url === "/redirect") { res.writeHead(302, { location: "/destination" }); res.end("redirect"); }
		else if (req.url === "/destination") { redirected++; res.end("followed"); }
		else if (req.url === "/slow") { res.writeHead(200); res.write("partial"); }
		else {
			let body = ""; for await (const chunk of req) body += chunk;
			res.writeHead(503); res.end(`${req.method}:${req.headers["x-probe"]}:${body}`);
		}
	});
	server.listen(0, "127.0.0.1"); await once(server, "listening");
	const address = server.address(); if (!address || typeof address === "string") throw new Error("No port");
	const url = `http://127.0.0.1:${address.port}`;
	try {
		expect(await host.http(url, { signal, timeoutMs: 2000, method: "POST", headers: { "x-probe": "ready" }, body: "input" })).toEqual({ status: 503, body: "POST:ready:input" });
		expect(await host.http(`${url}/redirect`, { signal, timeoutMs: 2000 })).toEqual({ status: 302, body: "redirect" });
		expect(redirected).toBe(0);
		await expect(host.http(`${url}/slow`, { signal, timeoutMs: 30 })).rejects.toMatchObject({ reason: "connection" });
		await expect(host.http(url, { signal: AbortSignal.abort(), timeoutMs: 2000 })).rejects.toMatchObject({ reason: "aborted" });
	} finally { server.closeAllConnections(); await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())); }
	await expect(host.http(url, { signal, timeoutMs: 2000 })).rejects.toMatchObject({ reason: "connection" });
});


it("retains the CLI plugin API as the same shared Node implementation", async () => {
	const cli = await import("../index.ts");
	expect(cli.createNodeOperationHost).toBe(createNodeOperationHost);
});
