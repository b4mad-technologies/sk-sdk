import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import type { ChildProcess } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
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
function invoke(args: string[], ports: AgentLaunchPorts = {}) {
	const capture = collect();
	const running = runCli(args, capture.io, undefined, undefined, { plugins: noPlugins, agentLaunch: { resolveExtension: () => "/tester.ts", skCommand: () => ["/node", "/sk.js"], ...ports } });
	return { ...capture, running };
}

const turn = (tokens: number) => [
	{ type: "turn_start" },
	{ type: "message_end", message: { role: "assistant", usage: { totalTokens: tokens } } },
	{ type: "turn_end", message: { role: "assistant" }, toolResults: [] },
].map((event) => JSON.stringify(event));

/** A fake pi: writes JSON event lines; obeys SIGTERM unless `stubborn`. */
function fakePi(lines: string[], { stubborn = false, exitCode = 0 } = {}) {
	const signals: string[] = [];
	const spawn = vi.fn<NonNullable<AgentLaunchPorts["spawn"]>>((_binary, _argv, options) => {
		expect((options.stdio as unknown[])[1]).toBe("pipe");
		const child = Object.assign(new EventEmitter(), { stdout: new PassThrough() }) as unknown as ChildProcess & EventEmitter & { stdout: PassThrough };
		const end = (code: number | null, signal: string | null) => { child.stdout.end(); setImmediate(() => child.emit("close", code, signal)); };
		let ended = false;
		child.kill = ((signal: string) => {
			signals.push(signal);
			if (!ended && (!stubborn || signal === "SIGKILL")) { ended = true; end(null, signal); }
			return true;
		}) as ChildProcess["kill"];
		setImmediate(() => {
			for (const line of lines) {
				if (ended) break;
				child.stdout.write(`${line}\n`);
			}
			// A stubborn pi hangs after SIGTERM until it is killed.
			setImmediate(() => { if (!ended && !(stubborn && signals.length > 0)) { ended = true; end(exitCode, null); } });
		});
		return child;
	});
	return { spawn, signals };
}

it("stops pi before a turn past --max-turns, records the limit and exits 4", async () => {
	const transcript = join(root, "run.jsonl");
	const pi = fakePi([...turn(10), ...turn(10), ...turn(10)]);
	const run = invoke(["agent", "tester", "--headless", "--brief", brief, "--transcript", transcript, "--max-turns", "2"], { spawn: pi.spawn });
	expect(await run.running).toBe(4);
	expect(pi.signals).toEqual(["SIGTERM"]);
	const events = readFileSync(transcript, "utf8").trim().split("\n").map((line) => JSON.parse(line));
	expect(events[0]).toEqual({ type: "sk_limits", max_turns: 2 });
	expect(events.at(-1)).toEqual({ type: "sk_limit", limit: "turns", max: 2, turns: 2, tokens: 20 });
	expect(events.filter((event) => event.type === "turn_end")).toHaveLength(2);
	expect(run.err.join("")).toContain("stopped pi after 2 turns and 20 tokens (--max-turns 2)");
});

it("stops on summed assistant tokens and passes every line through to stdout", async () => {
	const pi = fakePi([...turn(60), ...turn(60), ...turn(60)]);
	const run = invoke(["agent", "tester", "--headless", "--brief", brief, "--max-tokens", "100", "--max-turns", "9"], { spawn: pi.spawn });
	expect(await run.running).toBe(4);
	const events = run.out.flatMap((chunk) => chunk.split("\n")).filter(Boolean).map((line) => JSON.parse(line));
	expect(events[0]).toEqual({ type: "sk_limits", max_turns: 9, max_tokens: 100 });
	expect(events.at(-1)).toMatchObject({ type: "sk_limit", limit: "tokens", max: 100, turns: 2, tokens: 120 });
});

it("returns pi's own exit code when the run ends within the limits", async () => {
	const transcript = join(root, "run.jsonl");
	const pi = fakePi([...turn(5), "not json", ...turn(5)], { exitCode: 7 });
	const run = invoke(["agent", "tester", "--headless", "--brief", brief, "--transcript", transcript, "--max-turns", "2"], { spawn: pi.spawn });
	expect(await run.running).toBe(7);
	expect(pi.signals).toEqual([]);
	const text = readFileSync(transcript, "utf8");
	expect(text).toContain("not json\n");
	expect(text).not.toContain("sk_limit\"");
});

it("sends SIGKILL when pi ignores SIGTERM past the grace", async () => {
	const pi = fakePi([...turn(1), ...turn(1)], { stubborn: true });
	const run = invoke(["agent", "tester", "--headless", "--brief", brief, "--max-turns", "1"], { spawn: pi.spawn, limitGraceMs: 20 });
	expect(await run.running).toBe(4);
	expect(pi.signals).toEqual(["SIGTERM", "SIGKILL"]);
});

it.each([
	[["--max-turns", "2"], "require --headless"],
	[["--headless", "--brief", "BRIEF", "--max-turns", "0"], "positive whole number"],
	[["--headless", "--brief", "BRIEF", "--max-tokens", "1.5"], "positive whole number"],
	[["--headless", "--brief", "BRIEF", "--max-turns", "2", "--max-turns", "3"], "specify --max-turns once"],
])("refuses %j before spawning", async (flags, message) => {
	const spawn = vi.fn();
	const run = invoke(["agent", "tester", ...flags.map((flag) => flag === "BRIEF" ? brief : flag)], { spawn });
	expect(await run.running).toBe(1);
	expect(spawn).not.toHaveBeenCalled();
	expect(run.err.join("") + run.out.join("")).toContain(message);
});
