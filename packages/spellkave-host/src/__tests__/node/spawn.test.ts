import { spawn as spawnChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import * as net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { startupFailure } from "../../node/startup.ts";
import { BindingDriftError, BindingShapeError } from "@spellkave/world-client";
import type { SessionBinding } from "../../binding.ts";
import {
	DAEMON_ENV,
	ensureDaemon,
	probeSocket,
	type SpawnDaemonFn,
	type SpawnedProcessLike,
} from "../../node/spawn.ts";

function fakeSpawnFn() {
	return vi.fn<SpawnDaemonFn>(() => ({ unref: () => {} }));
}

/**
 * Produce a REAL stale socket: bind a throwaway process to `path`, then
 * `SIGKILL` it. Node's own graceful `server.close()` unlinks the socket file
 * it created — only a process that never gets the chance to run that cleanup
 * (a crash, or here, a kill -9) leaves the file behind with nobody listening,
 * which is the actual failure mode `probeSocket`/`ensureDaemon` guard against.
 */
async function bindThenKill(path: string): Promise<void> {
	const script =
		'const net = require("node:net"); ' +
		"const server = net.createServer(); " +
		// `node -e <script> <args...>` places extra CLI args starting at
		// `process.argv[1]` (there is no script-path slot to occupy) — NOT
		// `argv[2]`, which would silently bind a random TCP port instead of the
		// intended unix socket path.
		'server.listen(process.argv[1], () => process.stdout.write("ready\\n"));';
	const child = spawnChildProcess(process.execPath, ["-e", script, path], {
		stdio: ["ignore", "pipe", "ignore"],
	});
	await new Promise<void>((resolve, reject) => {
		child.stdout?.once("data", () => resolve());
		child.once("error", reject);
	});
	child.kill("SIGKILL");
	await new Promise<void>((resolve) => child.once("exit", () => resolve()));
}

const binding: SessionBinding = {
	url: "http://127.0.0.1:3000",
	db: "spellkave-dev",
	identity: "tok-abc",
	actorId: "hero-1",
};

describe("probeSocket", () => {
	let dir: string;

	beforeEach(() => {
		dir = mkdtempSync(join(tmpdir(), "spellkave-session-probe-"));
	});

	afterEach(() => {
		rmSync(dir, { recursive: true, force: true });
	});

	it("is false when no socket file exists", async () => {
		expect(await probeSocket(join(dir, "missing.sock"))).toBe(false);
	});

	it("is true for a live listener", async () => {
		const path = join(dir, "live.sock");
		const server = net.createServer();
		await new Promise<void>((resolve) => server.listen(path, resolve));
		try {
			expect(await probeSocket(path)).toBe(true);
		} finally {
			await new Promise<void>((resolve) => server.close(() => resolve()));
		}
	});

	it("is false for a stale socket file (bound, then the listener process was killed)", async () => {
		const path = join(dir, "stale.sock");
		await bindThenKill(path);
		expect(existsSync(path)).toBe(true); // the file survives; nobody is listening on it
		expect(await probeSocket(path)).toBe(false);
	});
});

describe("ensureDaemon", () => {
	let dir: string;
	let socketPath: string;

	beforeEach(() => {
		dir = mkdtempSync(join(tmpdir(), "spellkave-session-ensure-"));
		socketPath = join(dir, "session.sock");
	});

	afterEach(() => {
		rmSync(dir, { recursive: true, force: true });
	});

	it("attaches without spawning when the socket is already live", async () => {
		const spawnFn = vi.fn();
		const attachment = await ensureDaemon(binding, {
			socketPath,
			probeFn: async () => true,
			spawnFn,
		});
		expect(attachment).toEqual({ socketPath, spawned: false });
		expect(spawnFn).not.toHaveBeenCalled();
	});

	it("unlinks a real stale socket file before spawning", async () => {
		await bindThenKill(socketPath);
		expect(existsSync(socketPath)).toBe(true);

		const spawnFn = fakeSpawnFn();
		let probeCalls = 0;
		await ensureDaemon(binding, {
			socketPath,
			// First call (the caller's own liveness check) sees the stale file as
			// dead; the unlink-before-respawn step re-probes and also sees it dead;
			// readiness polling then succeeds on its first check.
			probeFn: async () => {
				probeCalls += 1;
				return probeCalls > 2;
			},
			spawnFn,
			pollIntervalMs: 1,
			readyTimeoutMs: 1_000,
		});

		expect(existsSync(socketPath)).toBe(false);
		expect(spawnFn).toHaveBeenCalledOnce();
	});

	it("spawns with the binding, token, and idle timeout in the child's environment", async () => {
		const spawnFn = fakeSpawnFn();
		let calls = 0;
		await ensureDaemon(binding, {
			socketPath,
			probeFn: async () => {
				calls += 1;
				return calls > 1;
			},
			spawnFn,
			pollIntervalMs: 1,
			readyTimeoutMs: 1_000,
			token: "tok-xyz",
			leaseExpiresAt: 123_456_789,
			worldSlug: " kavemouth-1 ",
			idleTimeoutMs: 42,
			command: { command: "fake-daemon", args: ["--flag"] },
		});

		expect(spawnFn).toHaveBeenCalledOnce();
		const call = spawnFn.mock.calls[0];
		if (call === undefined) throw new Error("spawnFn was not called");
		const [command, args, options] = call;
		expect(command).toBe("fake-daemon");
		expect(args).toEqual(["--flag"]);
		expect(options.detached).toBe(true);
		expect(options.env[DAEMON_ENV.binding]).toBe(JSON.stringify(binding));
		expect(options.env[DAEMON_ENV.socket]).toBe(socketPath);
		expect(options.env[DAEMON_ENV.token]).toBe("tok-xyz");
		expect(options.env[DAEMON_ENV.leaseExpiresAt]).toBe("123456789");
		expect(options.env[DAEMON_ENV.worldSlug]).toBe("kavemouth-1");
		expect(options.env[DAEMON_ENV.idleTimeoutMs]).toBe("42");
	});

	it("does not inherit another daemon's credential or host lease", async () => {
		vi.stubEnv(DAEMON_ENV.token, "stale-parent-credential");
		vi.stubEnv(DAEMON_ENV.leaseExpiresAt, "123456789");
		try {
			const spawnFn = fakeSpawnFn();
			let probes = 0;
			await ensureDaemon(binding, { socketPath, probeFn: async () => ++probes > 1, spawnFn });
			expect(spawnFn.mock.calls[0]![2].env[DAEMON_ENV.token]).toBeUndefined();
			expect(spawnFn.mock.calls[0]![2].env[DAEMON_ENV.leaseExpiresAt]).toBeUndefined();
		} finally { vi.unstubAllEnvs(); }
	});

	it("sends only allowlisted phase and reason pairs on the startup channel", () => {
		const error = Object.assign(new Error("private detail"), { phase: "resolve_actor", code: "actor_not_controlled" });
		expect(startupFailure(error)).toEqual({ phase: "resolve_actor", reason: "actor_not_controlled" });
		error.phase = "setup";
		expect(startupFailure(error)).toEqual({ phase: "setup", reason: "startup_failed" });
		expect(startupFailure("private detail")).toEqual({ phase: "startup", reason: "startup_failed" });
	});

	it("names the version relation of a real drift refusal and forwards only x.y.z", () => {
		const surface = { tables: [], reducers: [] };
		const BINDINGS_VERSION = new BindingShapeError(surface, surface, [], 1).bindingsVersion;
		expect(BINDINGS_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
		const shape = (version?: string) => startupFailure(new BindingShapeError(surface, surface, [], 1, version));
		expect(shape("99.0.0")).toEqual({ phase: "startup", reason: "client_outdated", worldVersion: "99.0.0", clientVersion: BINDINGS_VERSION });
		expect(shape("0.1.0")).toEqual({ phase: "startup", reason: "world_outdated", worldVersion: "0.1.0", clientVersion: BINDINGS_VERSION });
		expect(shape(BINDINGS_VERSION)).toMatchObject({ reason: "binding_mismatch", worldVersion: BINDINGS_VERSION });
		expect(shape(undefined)).toEqual({ phase: "startup", reason: "binding_mismatch", clientVersion: BINDINGS_VERSION });
		// A missing table or call is the same mismatch, not a generic startup failure.
		expect(startupFailure(new BindingDriftError(surface, surface, "table", "99.0.0"))).toMatchObject({ reason: "client_outdated", worldVersion: "99.0.0" });
		const jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJl";
		expect(shape("99.0.0-rc.1+build.7")).toMatchObject({ reason: "client_outdated", worldVersion: "99.0.0" });
		expect(shape(`99.0.0-${jwt}`)).not.toHaveProperty("worldVersion");
		expect(JSON.stringify(shape(`99.0.0-${jwt}`))).not.toContain("eyJ");
		expect(shape(`99.0.0-${"a".repeat(70)}`)).not.toHaveProperty("worldVersion");
		const forged = Object.assign(new Error("private detail"), {
			name: "BindingShapeError", moduleVersion: "4.7.0; rm -rf /", bindingsVersion: "4.6.1",
		});
		expect(startupFailure(forged)).toEqual({ phase: "startup", reason: "binding_mismatch", clientVersion: "4.6.1" });
	});

	it("tells the caller to update sk only when the world is newer", async () => {
		const send = (fields: string) => ensureDaemon(binding, { socketPath, command: { command: process.execPath, args: ["-e",
			`process.send({phase:"startup",${fields},message:"private detail"})`] } });
		const newer = send('reason:"client_outdated",worldVersion:"4.7.0",clientVersion:"4.6.1"');
		await expect(newer).rejects.toMatchObject({
			code: "client_outdated", reason: "configuration", worldVersion: "4.7.0", clientVersion: "4.6.1",
			message: expect.stringContaining("world module 4.7.0, sk bindings 4.6.1"),
		});
		await expect(newer).rejects.toThrow(/Update sk: .*@spellkave\/cli@latest/);
		await expect(newer).rejects.not.toThrow(/private detail/);
		// The parent decides by the versions, not by the reason the child sent.
		const older = send('reason:"client_outdated",worldVersion:"4.3.0",clientVersion:"4.6.1"');
		await expect(older).rejects.toMatchObject({ code: "world_outdated", worldVersion: "4.3.0" });
		await expect(older).rejects.toThrow(/older module .* world module 4\.3\.0, or ask the world operator/);
		await expect(older).rejects.not.toThrow(/Update sk:/);
		const same = send('reason:"binding_mismatch",worldVersion:"4.6.1",clientVersion:"4.6.1"');
		await expect(same).rejects.toMatchObject({ code: "binding_mismatch" });
		await expect(same).rejects.toThrow(/updating may help .*report this to the world operator/);
		const unknown = send('reason:"binding_mismatch",clientVersion:"4.6.1"');
		await expect(unknown).rejects.toMatchObject({ code: "binding_mismatch", message: expect.stringContaining("world module unknown") });
	}, 6_000);

	it("handles a missing executable as an early startup failure", async () => {
		await expect(ensureDaemon(binding, {
			socketPath, command: { command: join(socketPath, "absent"), args: [] },
		})).rejects.toMatchObject({ code: "startup_failed", phase: "startup" });
	}, 3_000);

	it("reports the child failure before a stalled probe finishes and discards untrusted details", async () => {
		const command = {
			command: process.execPath,
			args: ["-e", 'process.send({phase:"resolve_actor",reason:"actor_not_controlled",message:"private detail"})'],
		};
		let calls = 0;
		const failure = ensureDaemon(binding, {
			socketPath, command,
			probeFn: () => ++calls === 1 ? Promise.resolve(false) : new Promise<boolean>(() => {}),
		});
		await expect(failure).rejects.toMatchObject({
			code: "actor_not_controlled", phase: "resolve_actor", reason: "configuration",
		});
		await expect(failure).rejects.not.toThrow(/private detail|AUTH-CONTROL-001/);
	}, 3_000);

	it.each([
		["exit", "process.exit(1)"],
		["startup report", 'process.send({phase:"setup",reason:"startup_failed"})'],
	])("attaches to the winning daemon on a competing child's %s", async (_, script) => {
		// Initial attach and first readiness check miss. Only the final probe
		// can see the winner, since the next scheduled poll is past the deadline.
		const probeFn = vi.fn(async () => true).mockResolvedValueOnce(false).mockResolvedValueOnce(false);
		await expect(ensureDaemon(binding, {
			socketPath, probeFn, pollIntervalMs: 30_000,
			command: { command: process.execPath, args: ["-e", script] },
		})).resolves.toEqual({ socketPath, spawned: true });
		expect(probeFn).toHaveBeenCalledTimes(3);
	}, 3_000);

	it.each([
		["exit", "process.exit(1)"],
		["unknown message", 'process.send({phase:"private detail",reason:"actor_not_controlled"})'],
	])("reports early %s as a generic startup failure", async (_, script) => {
		const failure = ensureDaemon(binding, { socketPath, command: { command: process.execPath, args: ["-e", script] } });
		await expect(failure).rejects.toMatchObject({ code: "startup_failed", phase: "startup", reason: "connection" });
		await expect(failure).rejects.not.toThrow(/private detail|actor_not_controlled/);
	}, 3_000);

	it("throws a readiness-timeout error when the daemon never comes up", async () => {
		vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
		try {
			const probeFn = vi.fn(async () => false);
			const settled = vi.fn();
			const attachment = ensureDaemon(binding, {
				socketPath,
				probeFn,
				spawnFn: (): SpawnedProcessLike => ({ unref: () => {} }),
				pollIntervalMs: 1,
				readyTimeoutMs: 10,
			});
			void attachment.then(settled, settled);
			const rejected = expect(attachment).rejects.toThrow(/did not become ready within 10ms/);
			// Flush the initial probes before advancing the readiness clock.
			await vi.advanceTimersByTimeAsync(0);
			expect(probeFn).toHaveBeenCalledTimes(2);
			await vi.advanceTimersByTimeAsync(9);
			expect(settled).not.toHaveBeenCalled();
			expect(probeFn).toHaveBeenCalledTimes(11);
			await vi.advanceTimersByTimeAsync(1);
			await rejected;
			expect(settled).toHaveBeenCalledOnce();
			expect(probeFn).toHaveBeenCalledTimes(11);
			expect(vi.getTimerCount()).toBe(0);
		} finally {
			vi.useRealTimers();
		}
	});
});
