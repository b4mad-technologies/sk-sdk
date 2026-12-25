import { EventEmitter } from "node:events";
import { PassThrough, Writable } from "node:stream";
import { spawn as spawnProcess, type ChildProcess } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CliInvocationPorts } from "@spellkave/cli-plugin";
import type { AgentLaunchPorts } from "../agent.ts";
import { runCli } from "../cli.ts";
import { collect } from "./helpers.ts";

let root: string;
let brief: string;
beforeEach(() => {
	root = mkdtempSync(join(tmpdir(), "sk-agent-limits-"));
	brief = join(root, "brief.md");
	writeFileSync(brief, "Play one scene.\n");
	vi.stubEnv("SPELLKAVE_HOME", root);
	vi.stubEnv("SK_PI_BINARY", "pi");
	vi.stubEnv("SK_AGENT_TOOL", "");
});
afterEach(() => { vi.unstubAllEnvs(); rmSync(root, { recursive: true, force: true }); });

const noPlugins = { entries: [], load: vi.fn() };
function invoke(args: string[], ports: AgentLaunchPorts = {}, invocation?: CliInvocationPorts) {
	const capture = collect();
	const running = runCli(args, capture.io, undefined, undefined, { plugins: noPlugins, invocation, agentLaunch: { resolveExtension: () => "/tester.ts", skCommand: () => ["/node", "/sk.js"], ...ports } });
	return { ...capture, running };
}

const SESSION = JSON.stringify({ type: "session", version: 3 });
const turn = (tokens: number | undefined) => [
	{ type: "turn_start" },
	{ type: "message_end", message: { role: "assistant", ...(tokens === undefined ? {} : { usage: { totalTokens: tokens } }) } },
	{ type: "turn_end", message: { role: "assistant" }, toolResults: [] },
].map((event) => JSON.stringify(event));

/** Collects what sk writes to stdout as bytes. */
function stdoutSink() {
	const stream = new PassThrough();
	const chunks: Buffer[] = [];
	stream.on("data", (chunk: Buffer) => chunks.push(chunk));
	return { stream, bytes: () => Buffer.concat(chunks), lines: () => Buffer.concat(chunks).toString("utf8").split("\n").filter(Boolean) };
}

/**
 * A fake pi: writes `chunks` (strings or bytes), each in its own tick; obeys
 * SIGTERM unless `stubborn`; `hang` keeps it running after its output.
 */
function fakePi(chunks: (string | Uint8Array)[], { stubborn = false, hang = false, exitCode = 0 } = {}) {
	const signals: string[] = [];
	const spawn = vi.fn<NonNullable<AgentLaunchPorts["spawn"]>>((_binary, _argv, options) => {
		expect((options.stdio as unknown[])[1]).toBe("pipe");
		const child = Object.assign(new EventEmitter(), { stdout: new PassThrough() }) as unknown as ChildProcess & EventEmitter & { stdout: PassThrough };
		let ended = false;
		// Like a real child: "exit" when the process ends, "close" once its stdout was read.
		const end = (code: number | null, signal: string | null) => {
			if (ended) return;
			ended = true;
			child.stdout.end();
			setImmediate(() => child.emit("exit", code, signal));
			child.stdout.once("end", () => setImmediate(() => child.emit("close", code, signal)));
		};
		child.kill = ((signal: string) => {
			signals.push(signal);
			if (!stubborn || signal === "SIGKILL") end(null, signal);
			return true;
		}) as ChildProcess["kill"];
		const next = (index: number) => setImmediate(() => {
			if (ended) return;
			if (index < chunks.length) { child.stdout.write(chunks[index]!); next(index + 1); return; }
			if (!hang && !(stubborn && signals.length > 0)) end(exitCode, null);
		});
		next(0);
		return child;
	});
	return { spawn, signals };
}
const lines = (events: string[]) => events.map((line) => `${line}\n`);

it("stops pi before a turn past --max-turns, keeps pi's first line first and exits 4", async () => {
	const transcript = join(root, "run.jsonl");
	const pi = fakePi(lines([SESSION, ...turn(10), ...turn(10), ...turn(10)]));
	const run = invoke(["agent", "tester", "--headless", "--brief", brief, "--transcript", transcript, "--max-turns", "2"], { spawn: pi.spawn });
	expect(await run.running).toBe(4);
	expect(pi.signals).toEqual(["SIGTERM"]);
	const events = readFileSync(transcript, "utf8").trim().split("\n").map((line) => JSON.parse(line));
	expect(events[0]).toEqual({ type: "session", version: 3 });
	expect(events[1]).toEqual({ type: "sk_limits", max_turns: 2 });
	expect(events.at(-1)).toMatchObject({ type: "sk_limit", limit: "turns", max: 2, turns: 2, tokens: 20 });
	expect(events.filter((event) => event.type === "turn_end")).toHaveLength(2);
	expect(run.err.join("")).toContain("stopped pi after 2 turns, 20 tokens and");
});

it("stops on summed assistant tokens and passes pi's bytes through unchanged", async () => {
	const out = stdoutSink();
	const odd = Buffer.from([0x7b, 0x22, 0xff, 0xfe, 0x0d, 0x0a]); // invalid UTF-8 and CRLF
	const pi = fakePi([`${SESSION}\n`, odd, "\n", ...lines([...turn(60), ...turn(60), ...turn(60)]), "tail without newline"]);
	const run = invoke(["agent", "tester", "--headless", "--brief", brief, "--max-tokens", "100", "--max-turns", "9"], { spawn: pi.spawn, stdout: out.stream });
	expect(await run.running).toBe(4);
	const text = out.lines();
	expect(JSON.parse(text[1]!)).toEqual({ type: "sk_limits", max_turns: 9, max_tokens: 100 });
	expect(JSON.parse(text.at(-1)!)).toMatchObject({ type: "sk_limit", limit: "tokens", max: 100, turns: 2, tokens: 120 });
	const bytes = out.bytes();
	expect(bytes.includes(odd)).toBe(true);
});

it("returns pi's own exit code and adds no stop line when the run ends within the limits", async () => {
	const out = stdoutSink();
	const input = [`${SESSION}\n`, ...lines([...turn(5), "not json", ...turn(5)]), "last line, no newline"];
	const pi = fakePi(input, { exitCode: 7 });
	const run = invoke(["agent", "tester", "--headless", "--brief", brief, "--max-turns", "2"], { spawn: pi.spawn, stdout: out.stream });
	expect(await run.running).toBe(7);
	expect(pi.signals).toEqual([]);
	const limitsLine = `${JSON.stringify({ type: "sk_limits", max_turns: 2 })}\n`;
	expect(out.bytes().toString("utf8")).toBe(input[0] + limitsLine + input.slice(1).join(""));
});

it("counts events split at any byte, including inside a multi-byte character", async () => {
	const out = stdoutSink();
	const all = Buffer.from([SESSION, ...turn(3), JSON.stringify({ type: "note", text: "Grüße 🌙" }), ...turn(3), ...turn(3)].map((line) => `${line}\n`).join(""));
	const pi = fakePi([...all].map((byte) => Uint8Array.of(byte)));
	const run = invoke(["agent", "tester", "--headless", "--brief", brief, "--max-turns", "2"], { spawn: pi.spawn, stdout: out.stream });
	expect(await run.running).toBe(4);
	expect(out.bytes().toString("utf8")).toContain('"text":"Grüße 🌙"');
	expect(JSON.parse(out.lines().at(-1)!)).toMatchObject({ limit: "turns", turns: 2, tokens: 6 });
});

it("warns once when a turn reports no token usage", async () => {
	const out = stdoutSink();
	const pi = fakePi(lines([SESSION, ...turn(undefined), ...turn(undefined), ...turn(undefined)]));
	const run = invoke(["agent", "tester", "--headless", "--brief", brief, "--max-turns", "2", "--max-tokens", "50"], { spawn: pi.spawn, stdout: out.stream });
	expect(await run.running).toBe(4);
	const warnings = out.lines().map((line) => JSON.parse(line)).filter((event) => event.type === "sk_warning");
	expect(warnings).toEqual([{ type: "sk_warning", warning: "no_token_usage", turn: 1 }]);
	expect(run.err.join("\n").match(/no token usage/g)).toHaveLength(1);
});

it("stops a hanging turn at --max-seconds", async () => {
	vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
	try {
		const out = stdoutSink();
		const pi = fakePi(lines([SESSION, "{\"type\":\"turn_start\"}"]), { hang: true });
		const run = invoke(["agent", "tester", "--headless", "--brief", brief, "--max-seconds", "30"], { spawn: pi.spawn, stdout: out.stream });
		await vi.waitFor(() => expect(pi.spawn).toHaveBeenCalled());
		await vi.advanceTimersByTimeAsync(30_000);
		expect(await run.running).toBe(4);
		expect(pi.signals).toEqual(["SIGTERM"]);
		expect(JSON.parse(out.lines().at(-1)!)).toMatchObject({ type: "sk_limit", limit: "seconds", max: 30, turns: 0 });
	} finally { vi.useRealTimers(); }
});

it("sends SIGKILL when pi ignores SIGTERM past the grace", async () => {
	const pi = fakePi(lines([...turn(1), ...turn(1)]), { stubborn: true });
	const run = invoke(["agent", "tester", "--headless", "--brief", brief, "--max-turns", "1"], { spawn: pi.spawn, limitGraceMs: 20, stdout: stdoutSink().stream });
	expect(await run.running).toBe(4);
	expect(pi.signals).toEqual(["SIGTERM", "SIGKILL"]);
});

it("stops pi and fails when stdout can no longer be written", async () => {
	const broken = new PassThrough();
	broken.write = (() => { setImmediate(() => broken.emit("error", Object.assign(new Error("EPIPE"), { code: "EPIPE" }))); return true; }) as typeof broken.write;
	const pi = fakePi(lines([SESSION, ...turn(1), ...turn(1)]), { hang: true });
	const run = invoke(["agent", "tester", "--headless", "--brief", brief, "--max-turns", "9"], { spawn: pi.spawn, stdout: broken });
	expect(await run.running).toBe(1);
	expect(pi.signals).toEqual(["SIGTERM"]);
	expect(run.err.join("")).toContain("stdout closed (EPIPE); stopped pi.");
});

it.each([
	[["--max-turns", "2"], "require --headless"],
	[["--max-seconds", "2"], "require --headless"],
	[["--headless", "--brief", "BRIEF", "--max-turns", "0"], "positive whole number"],
	[["--headless", "--brief", "BRIEF", "--max-turns", "-1"], "positive whole number"],
	[["--headless", "--brief", "BRIEF", "--max-seconds", "1.5"], "positive whole number"],
	[["--headless", "--brief", "BRIEF", "--max-seconds", "2147484"], "--max-seconds must be at most 2147483"],
	[["--headless", "--brief", "BRIEF", "--max-tokens", "100"], "--max-tokens requires --max-turns"],
	[["--headless", "--brief", "BRIEF", "--max-turns", "2", "--max-turns", "3"], "specify --max-turns once"],
])("refuses %j before spawning", async (flags, message) => {
	const spawn = vi.fn();
	const run = invoke(["agent", "tester", ...flags.map((flag) => flag === "BRIEF" ? brief : flag)], { spawn });
	expect(await run.running).toBe(1);
	expect(spawn).not.toHaveBeenCalled();
	expect(run.err.join("") + run.out.join("")).toContain(message);
});

it("accepts the longest --max-seconds a Node timer holds", async () => {
	const run = invoke(["agent", "tester", "--headless", "--brief", brief, "--max-seconds", "2147483", "--print-command"]);
	expect(await run.running).toBe(0);
});

it("keeps every byte for a reader that stalls longer than the drain window", async () => {
	const input = lines([SESSION, ...Array.from({ length: 40 }, (_, index) => turn(index + 1)).flat()]);
	const received: Buffer[] = [];
	let first = true;
	const slow = new Writable({
		highWaterMark: 64,
		write(chunk: Buffer, _encoding, done) {
			received.push(chunk);
			if (first) { first = false; setTimeout(done, 800); } else done();
		},
	});
	const pi = fakePi(input);
	const run = invoke(["agent", "tester", "--headless", "--brief", brief, "--max-turns", "99"], { spawn: pi.spawn, stdout: slow as unknown as NodeJS.WritableStream });
	expect(await run.running).toBe(0);
	const text = Buffer.concat(received).toString("utf8");
	const limitsLine = `${JSON.stringify({ type: "sk_limits", max_turns: 99 })}\n`;
	expect(text).toBe(input[0] + limitsLine + input.slice(1).join(""));
});

it("settles with exit 1 when the reader leaves while sk holds pi's pipe back", async () => {
	const input = lines([SESSION, ...Array.from({ length: 40 }, (_, index) => turn(index + 1)).flat()]);
	const gone = new Writable({
		highWaterMark: 64,
		// The reader takes the first chunk, never asks for more, then goes away.
		write(_chunk: Buffer, _encoding, _done) {
			setTimeout(() => gone.destroy(Object.assign(new Error("EPIPE"), { code: "EPIPE" })), 100);
		},
	});
	const pi = fakePi(input);
	const run = invoke(["agent", "tester", "--headless", "--brief", brief, "--max-turns", "99"], { spawn: pi.spawn, stdout: gone as unknown as NodeJS.WritableStream });
	expect(await run.running).toBe(1);
	expect(run.err.join("")).toContain("stdout closed (EPIPE); stopped pi.");
});

it("gives a forwarded signal the same SIGKILL deadline", async () => {
	const pi = fakePi(lines([SESSION, ...turn(1)]), { stubborn: true, hang: true });
	const run = invoke(["agent", "tester", "--headless", "--brief", brief, "--max-turns", "9"], { spawn: pi.spawn, limitGraceMs: 20, stdout: stdoutSink().stream });
	await vi.waitFor(() => expect(pi.spawn).toHaveBeenCalled());
	await new Promise((resolve) => setTimeout(resolve, 20));
	process.emit("SIGHUP", "SIGHUP");
	expect(await run.running).toBe(137);
	expect(pi.signals).toEqual(["SIGHUP", "SIGKILL"]);
});

const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };

/** A real pi stand-in: a Node script that starts a helper holding its stdout. */
function realPi(body: string): string {
	const script = join(root, "pi.mjs");
	writeFileSync(script, `#!${process.execPath}\nimport { spawn } from "node:child_process";\nimport { writeFileSync } from "node:fs";\n${body}\n`);
	chmodSync(script, 0o755);
	vi.stubEnv("SK_PI_BINARY", script);
	return script;
}

describe.skipIf(process.platform === "win32")("with a real child process", () => {
	it("stops pi's whole process group at the limit", async () => {
		const pidFile = join(root, "helper.pid");
		realPi(`
const helper = spawn(process.execPath, ["-e", "setTimeout(() => {}, 30000)"], { stdio: ["ignore", "inherit", "inherit"] });
writeFileSync(${JSON.stringify(pidFile)}, String(helper.pid));
console.log(${JSON.stringify(SESSION)});
setInterval(() => { for (const line of ${JSON.stringify(turn(1))}) console.log(line); }, 20);`);
		const out = stdoutSink();
		const begun = Date.now();
		const run = invoke(["agent", "tester", "--headless", "--brief", brief, "--max-turns", "2"], { stdout: out.stream });
		expect(await run.running).toBe(4);
		expect(Date.now() - begun).toBeLessThan(10_000);
		const helper = Number(readFileSync(pidFile, "utf8"));
		await vi.waitFor(() => expect(alive(helper)).toBe(false), { timeout: 3_000 });
		expect(JSON.parse(out.lines().at(-1)!)).toMatchObject({ type: "sk_limit", limit: "turns", turns: 2 });
	}, 20_000);

	it("ends pi's group before a second interrupt forces sk out", async () => {
		const pidFile = join(root, "pi.pid");
		realPi(`
process.on("SIGINT", () => {}); process.on("SIGTERM", () => {});
writeFileSync(${JSON.stringify(pidFile)}, String(process.pid));
console.log(${JSON.stringify(SESSION)});
setInterval(() => {}, 1000);`);
		let interrupt = () => {};
		let forced: (status: number) => void = () => {};
		const exited = new Promise<number>((resolve) => { forced = resolve; });
		const run = invoke(["agent", "tester", "--headless", "--brief", brief, "--max-seconds", "60"], { stdout: stdoutSink().stream }, {
			interrupts: { subscribe: (listener) => { interrupt = listener; return () => {}; } },
			exit: (status) => forced(status),
		});
		void run.running.catch(() => {});
		await vi.waitFor(() => expect(existsSync(pidFile)).toBe(true), { timeout: 5_000 });
		const pi = Number(readFileSync(pidFile, "utf8"));
		try {
			interrupt(); interrupt();
			expect(await exited).toBe(130);
			expect(run.err.join("")).toContain("Interrupted again; forcing exit.");
			await vi.waitFor(() => expect(alive(pi)).toBe(false), { timeout: 3_000 });
		} finally {
			try { process.kill(pi, "SIGKILL"); } catch { /* already gone */ }
		}
	}, 20_000);

	it("kills a helper in pi's group that ignores SIGTERM", async () => {
		const pidFile = join(root, "helper.pid");
		realPi(`
const helper = spawn(process.execPath, ["-e", "process.on('SIGTERM', () => {}); setTimeout(() => {}, 30000)"], { stdio: ["ignore", "ignore", "inherit"] });
writeFileSync(${JSON.stringify(pidFile)}, String(helper.pid));
console.log(${JSON.stringify(SESSION)});
setInterval(() => { for (const line of ${JSON.stringify(turn(1))}) console.log(line); }, 20);`);
		const run = invoke(["agent", "tester", "--headless", "--brief", brief, "--max-turns", "2"], { stdout: stdoutSink().stream });
		expect(await run.running).toBe(4);
		const helper = Number(readFileSync(pidFile, "utf8"));
		try {
			await vi.waitFor(() => expect(alive(helper)).toBe(false), { timeout: 3_000 });
		} finally {
			try { process.kill(helper, "SIGKILL"); } catch { /* already gone */ }
		}
	}, 20_000);

	/** A pi whose detached helper writes `size` bytes every 200 ms to pi's stdout after pi exits. */
	const leftoverPi = (size: number) => {
		const pidFile = join(root, "helper.pid");
		realPi(`
const helper = spawn(process.execPath, ["-e", "const b = Buffer.alloc(${size}, 120); b[b.length - 1] = 10; setInterval(() => process.stdout.write(b), 200)"], { stdio: ["ignore", "inherit", "ignore"], detached: true });
helper.unref();
writeFileSync(${JSON.stringify(pidFile)}, String(helper.pid));
console.log(${JSON.stringify(SESSION)});
for (const line of ${JSON.stringify(turn(1))}) console.log(line);`);
		return () => { try { process.kill(Number(readFileSync(pidFile, "utf8")), "SIGKILL"); } catch { /* already gone */ } };
	};

	it("fails with exit 1 when its reader leaves after pi exited", async () => {
		// The real sk over a real pipe: pi writes 156 KB and exits at once; the
		// reader never reads and closes its end, as in 'sk agent ... | sleep 3'.
		const script = realPi(`process.stdout.write(${JSON.stringify(`${SESSION}\n${`${JSON.stringify({ type: "noise", pad: "x".repeat(1000) })}\n`.repeat(156)}`)});`);
		const reader = spawnProcess("sleep", ["3"], { stdio: ["pipe", "ignore", "ignore"] });
		const sk = spawnProcess(process.execPath, [fileURLToPath(new URL("../../bin/sk.js", import.meta.url)), "agent", "tester", "--headless", "--brief", brief, "--max-turns", "5"], {
			stdio: ["ignore", reader.stdin!, "pipe"], env: { ...process.env, SK_PI_BINARY: script, SK_AGENT_TOOL: "" },
		});
		reader.stdin!.destroy();
		let err = "";
		sk.stderr!.on("data", (chunk: Buffer) => { err += chunk.toString("utf8"); });
		const code = await new Promise<number | null>((resolve) => sk.once("close", (exit) => resolve(exit)));
		expect(err).toContain("stdout closed (EPIPE); stopped pi.");
		expect(code).toBe(1);
	}, 30_000);

	it.each([
		["a fast reader", () => stdoutSink().stream],
		["a reader of about 40 KB/s", () => new Writable({ write(chunk: Buffer, _encoding, done) { setTimeout(done, Math.ceil(chunk.length / 40)); } })],
	])("ends at the drain cap although a leftover helper keeps writing 100 KB chunks, with %s", async (_name, reader) => {
		const stop = leftoverPi(100_000);
		const begun = Date.now();
		try {
			const run = invoke(["agent", "tester", "--headless", "--brief", brief, "--max-turns", "5"], { stdout: reader() as unknown as NodeJS.WritableStream });
			expect(await run.running).toBe(0);
			// 5 s of drain and at most 5 s more to flush sk's own output.
			expect(Date.now() - begun).toBeLessThan(13_000);
		} finally { stop(); }
	}, 30_000);

	it("ends the drain at once when sk gets SIGTERM after pi exited", async () => {
		const stop = leftoverPi(100_000);
		try {
			const run = invoke(["agent", "tester", "--headless", "--brief", brief, "--max-turns", "5"], { stdout: stdoutSink().stream });
			await new Promise((resolve) => setTimeout(resolve, 1_500));
			const sent = Date.now();
			process.emit("SIGTERM", "SIGTERM");
			expect(await run.running).toBe(0);
			expect(Date.now() - sent).toBeLessThan(1_000);
		} finally { stop(); }
	}, 30_000);

	it("ends a finished run within the drain cap although a leftover helper keeps writing", async () => {
		const pidFile = join(root, "helper.pid");
		realPi(`
const helper = spawn(process.execPath, ["-e", "setInterval(() => console.log('{\\"type\\":\\"noise\\"}'), 50)"], { stdio: ["ignore", "inherit", "inherit"], detached: true });
helper.unref();
writeFileSync(${JSON.stringify(pidFile)}, String(helper.pid));
console.log(${JSON.stringify(SESSION)});
for (const line of ${JSON.stringify(turn(1))}) console.log(line);`);
		const out = stdoutSink();
		const begun = Date.now();
		try {
			// --max-seconds 2 falls inside the drain: it must not relabel the finished run.
			const run = invoke(["agent", "tester", "--headless", "--brief", brief, "--max-turns", "5", "--max-seconds", "2"], { stdout: out.stream });
			expect(await run.running).toBe(0);
			expect(Date.now() - begun).toBeLessThan(12_000);
			expect(out.lines().some((line) => line.includes("\"sk_limit\""))).toBe(false);
			expect(run.err.join("")).not.toContain("stopped pi");
		} finally {
			try { process.kill(Number(readFileSync(pidFile, "utf8")), "SIGKILL"); } catch { /* already gone */ }
		}
	}, 30_000);

	it("finishes soon after pi exits although a detached helper still holds its stdout", async () => {
		const pidFile = join(root, "helper.pid");
		realPi(`
const helper = spawn(process.execPath, ["-e", "setTimeout(() => {}, 30000)"], { stdio: ["ignore", "inherit", "inherit"], detached: true });
helper.unref();
writeFileSync(${JSON.stringify(pidFile)}, String(helper.pid));
console.log(${JSON.stringify(SESSION)});
for (const line of ${JSON.stringify(turn(1))}) console.log(line);`);
		const begun = Date.now();
		try {
			const run = invoke(["agent", "tester", "--headless", "--brief", brief, "--max-turns", "5"], { stdout: stdoutSink().stream });
			expect(await run.running).toBe(0);
			expect(Date.now() - begun).toBeLessThan(10_000);
		} finally {
			try { process.kill(Number(readFileSync(pidFile, "utf8")), "SIGKILL"); } catch { /* already gone */ }
		}
	}, 20_000);
});
