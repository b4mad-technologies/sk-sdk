/// <reference types="node" />
import { closeSync, existsSync, readFileSync, fsyncSync, mkdirSync, openSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { spawn } from "node:child_process";
import { OperationError, type OperationHost } from "./operation.ts";

/** Only expose the origin and machine-readable codes, never full URLs or error prose. */
function httpFailure(url: string, method: string, cause: unknown): string {
	let endpoint = "[invalid URL]";
	try {
		const parsed = new URL(url);
		if (parsed.protocol === "http:" || parsed.protocol === "https:")
			endpoint = `${parsed.protocol}//${parsed.hostname}:${parsed.port || (parsed.protocol === "https:" ? "443" : "80")}`;
	} catch { /* Invalid input can contain credentials too. */ }
	const codes = new Set<string>(), seen = new Set<unknown>();
	function visit(value: unknown) {
		if (!value || typeof value !== "object" || seen.has(value) || seen.size >= 16) return;
		seen.add(value);
		const error = value as { code?: unknown; name?: unknown; cause?: unknown; errors?: unknown };
		if (typeof error.code === "string" && /^[A-Z][A-Z0-9_]{0,63}$/.test(error.code)) codes.add(error.code);
		if (error.name === "TimeoutError") codes.add("timeout");
		if (error.name === "AbortError") codes.add("aborted");
		visit(error.cause);
		if (Array.isArray(error.errors)) error.errors.forEach(visit);
	}
	visit(cause);
	const verb = /^[A-Za-z]+$/.test(method) ? method.toUpperCase() : "[invalid method]";
	return `HTTP ${verb} ${endpoint} failed (${[...codes].join(", ") || "connection error"}).`;
}

/** Node filesystem/clock ports with asynchronous, cancellable process execution. */
export function createNodeOperationHost(
	env: Readonly<Record<string, string | undefined>>,
	cwd: string,
): OperationHost {
	return {
		cwd, env,
		...(process.stdin.isTTY && process.stdout.isTTY ? {
			runInteractive: ((command, args, options) => new Promise((resolve, reject) => {
				const child = spawn(command, [...args], {
					cwd: options.cwd ?? cwd,
					env: (options.env ?? env) as NodeJS.ProcessEnv,
					signal: options.signal,
					stdio: "inherit",
				});
				let failure: OperationError | undefined;
				let spawned = false;
				child.once("spawn", () => { spawned = true; });
				child.on("error", (cause: NodeJS.ErrnoException) => {
					// Node reports cancellation as AbortError; close still carries the result.
					if (!spawned && cause.code !== "ABORT_ERR") failure = new OperationError("process", `Cannot run ${command}.`, { cause });
				});
				child.on("close", (exitCode, signal) => {
					if (failure) reject(failure);
					else resolve({ exitCode, signal });
				});
			})) satisfies NonNullable<OperationHost["runInteractive"]>,
		} : {}),
		readFile(filePath) { try { return readFileSync(filePath, "utf8"); } catch { return null; } },
		exists: filePath => existsSync(filePath),
		now: () => Date.now(),
		writeFile(filePath, contents, options) {
			try {
				mkdirSync(dirname(filePath), { recursive: true, ...(options?.mode === undefined ? {} : { mode: 0o700 }) });
				const fd = openSync(filePath, options?.exclusive ? "wx" : "w", options?.mode);
				try { writeFileSync(fd, contents); fsyncSync(fd); } finally { closeSync(fd); }
			} catch (cause) {
				throw new OperationError("filesystem", `Cannot write ${filePath}.`, { cause });
			}
		},
		rename(from, to) {
			try { renameSync(from, to); }
			catch (cause) { throw new OperationError("filesystem", "Cannot rename file.", { cause }); }
		},
		remove(filePath) {
			try { unlinkSync(filePath); return true; }
			catch (cause) {
				if ((cause as NodeJS.ErrnoException).code === "ENOENT") return false;
				throw new OperationError("filesystem", "Cannot remove file.", { cause });
			}
		},
		mkdir(filePath, options) {
			try { mkdirSync(filePath, { recursive: true, mode: options?.mode }); }
			catch (cause) { throw new OperationError("filesystem", "Cannot create directory.", { cause }); }
		},
		kill(pid, signal) {
			try {
				if (!Number.isSafeInteger(pid) || pid <= 0) throw new RangeError("Expected a positive pid.");
				process.kill(pid, signal); return true;
			} catch (cause) {
				if ((cause as NodeJS.ErrnoException).code === "ESRCH") return false;
				throw new OperationError("process", "Cannot signal process.", { cause });
			}
		},
		async sleep(ms, signal) {
			try { await delay(ms, undefined, { signal }); }
			catch (cause) { throw new OperationError("aborted", "Sleep aborted.", { cause }); }
		},
		async http(url, options) {
			try {
				const signal = AbortSignal.any([options.signal, AbortSignal.timeout(options.timeoutMs)]);
				const response = await fetch(url, {
					...(options.method === undefined ? {} : { method: options.method }),
					...(options.headers === undefined ? {} : { headers: options.headers }),
					...(options.body === undefined ? {} : { body: options.body }),
					signal, redirect: "manual", credentials: "omit",
				});
				return { status: response.status, body: await response.text() };
			} catch (cause) {
				throw new OperationError(options.signal.aborted ? "aborted" : "connection", httpFailure(url, options.method ?? "GET", cause), { cause });
			}
		},
		async spawnDetached(command, args, options) {
			const fds: number[] = [];
			try {
				fds.push(openSync(options.stdout, "a"));
				fds.push(openSync(options.stderr, "a"));
				return await new Promise((resolve, reject) => {
					const child = spawn(command, [...args], { cwd: options.cwd ?? cwd,
						env: (options.env ?? env) as NodeJS.ProcessEnv, detached: true,
						stdio: ["ignore", fds[0]!, fds[1]!] });
					child.once("error", reject);
					child.once("spawn", () => { child.unref(); resolve({ pid: child.pid! }); });
				});
			} catch (cause) {
				throw new OperationError("process", "Cannot launch detached process.", { cause });
			} finally { for (const fd of fds) closeSync(fd); }
		},
		run(command, args, options) {
			return new Promise((resolve, reject) => {
				const child = spawn(command, [...args], {
					cwd: options.cwd ?? cwd,
					env: (options.env ?? env) as NodeJS.ProcessEnv,
					signal: options.signal,
					stdio: ["ignore", "pipe", "pipe"],
				});
				let stdout = "";
				let stderr = "";
				child.stdout.setEncoding("utf8").on("data", (chunk) => { stdout += chunk; });
				child.stderr.setEncoding("utf8").on("data", (chunk) => { stderr += chunk; });
				// An abort emits error before close. Keep the invocation alive until
				// the child has actually closed so operation cleanup can release locks.
				let failure: OperationError | undefined;
				child.on("error", (cause) => {
					failure = new OperationError(options.signal.aborted ? "aborted" : "process",
						`Cannot run ${command}.`, { cause });
				});
				child.on("close", (status, signal) => {
					if (failure) {
						reject(failure);
					} else if (signal || options.signal.aborted) {
						reject(new OperationError(
							options.signal.aborted ? "aborted" : "process",
							`Process terminated: ${signal}.`,
						));
					} else {
						resolve({ status: status ?? 1, stdout, stderr });
					}
				});
			});
		},
	};
}
