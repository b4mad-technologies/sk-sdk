import { EventEmitter } from "node:events";
import type { ChildProcess } from "node:child_process";
import { createRequire } from "node:module";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync, writeSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { buildAgentArgv, resolveAgentExtension, type AgentLaunchPorts } from "../agent.ts";
import { runCli } from "../cli.ts";
import { collect } from "./helpers.ts";

let root: string;
let brief: string;
beforeEach(() => {
	root = mkdtempSync(join(tmpdir(), "sk-tester-test-"));
	brief = join(root, "brief.md");
	writeFileSync(brief, "Follow the tutorial.\n");
	vi.stubEnv("SPELLKAVE_HOME", root);
	vi.stubEnv("SK_PI_BINARY", "pi");
	vi.stubEnv("SK_AGENT_TOOL", "");
});
afterEach(() => { vi.unstubAllEnvs(); rmSync(root, { recursive: true, force: true }); });

const skCommand = ["/node", "/sk.js"];
const noPlugins = { entries: [], load: vi.fn() };
function invoke(args: string[], ports: AgentLaunchPorts = {}) {
	const capture = collect();
	const running = runCli(args, capture.io, undefined, undefined, { plugins: noPlugins, agentLaunch: { resolveExtension: () => "/tester.ts", skCommand: () => skCommand, ...ports } });
	return { ...capture, running };
}
function exiting(code: number, onSpawn: (options: Parameters<NonNullable<AgentLaunchPorts["spawn"]>>[2]) => void = () => {}) {
	return vi.fn<NonNullable<AgentLaunchPorts["spawn"]>>((_binary, _argv, options) => {
		onSpawn(options);
		const child = new EventEmitter();
		queueMicrotask(() => child.emit("close", code, null));
		return child as unknown as ChildProcess;
	});
}
/** The value after each occurrence of a flag. */
const valuesOf = (argv: readonly string[], flag: string) => argv.flatMap((token, i) => token === flag ? [argv[i + 1]] : []);

it("builds the strict cut with the sk tool as the only tool", () => {
	const argv = buildAgentArgv({ role: "tester", extension: "/tester.ts", skCommand });
	expect(argv).toEqual([
		"-e", "/tester.ts", "--no-approve", "--no-builtin-tools", "--no-extensions", "--no-mcp",
		"--no-skills", "--no-context-files", "--no-prompt-templates", "--tools", "sk",
		"--system-prompt", expect.stringContaining("sk help"), "--append-system-prompt", expect.stringContaining("Your only tool is sk"),
		"--sk-cli", '["/node","/sk.js"]',
	]);
	expect(valuesOf(argv, "-e")).toEqual(["/tester.ts"]);
	expect(valuesOf(argv, "--tools")).toEqual(["sk"]);
	expect(buildAgentArgv({ role: "tester", extension: "/tester.ts", skCommand, cut: "strict" })).toEqual(argv);
});

it("builds the wide cut with built-in tools and still nothing from the user's setup", () => {
	expect(buildAgentArgv({ role: "tester", extension: "/tester.ts", skCommand, cut: "wide", model: "a/b" })).toEqual([
		"-e", "/tester.ts", "--no-approve", "--no-extensions", "--no-mcp",
		"--no-skills", "--no-context-files", "--no-prompt-templates", "--tools", "read,bash,edit,write,sk",
		"--system-prompt", expect.any(String), "--append-system-prompt", expect.stringContaining("shell"),
		"--model", "a/b", "--sk-cli", '["/node","/sk.js"]',
	]);
});

it.each(["dm", "player", "tester"] as const)("appends the headless flags for %s without changing its other flags", role => {
	const plain = buildAgentArgv({ role, extension: "/role.ts", extraArgs: ["--thinking", "high"] });
	const headless = buildAgentArgv({ role, extension: "/role.ts", headless: { brief: "/brief.md" }, extraArgs: ["--thinking", "high"] });
	expect(headless).toEqual([...plain.slice(0, -2), "--print", "--mode", "json", "--no-session", "@/brief.md", "--thinking", "high"]);
});

it.each(["--sk-cli", "--sk-cli=[]", "--tools=bash", "-e", "--no-builtin-tools=false"])("refuses the tester override %s", flag => {
	expect(() => buildAgentArgv({ role: "tester", extension: "/tester.ts", extraArgs: [flag] })).toThrow("cannot override");
});

it.each(["--print", "--mode", "--mode=text", "--continue", "--session"])("refuses %s in a headless run only", flag => {
	expect(() => buildAgentArgv({ role: "tester", extension: "/t.ts", headless: { brief: "/b" }, extraArgs: [flag] })).toThrow("--headless sets");
	expect(buildAgentArgv({ role: "tester", extension: "/t.ts", extraArgs: [flag] })).toContain(flag);
});

it.each([
	["tester", "someprofile"], ["tester", "--profile", "p"], ["tester", "--local-publisher"], ["tester", "--tool-loading", "all"],
	["tester", "--cut", "open"], ["tester", "--cut", "wide", "--cut", "wide"], ["dm", "--cut", "wide"], ["player", "--cut", "strict"],
	["tester", "--headless"], ["tester", "--brief", "b.md"], ["tester", "--transcript", "t.jsonl"],
])("returns usage 1 without spawning: %j", async (...args) => {
	const spawn = vi.fn(), run = invoke(["--format", "jsonl", "agent", ...args], { spawn });
	expect(await run.running).toBe(1);
	expect(JSON.parse(run.out[0]!)).toMatchObject({ scope: "usage" });
	expect(spawn).not.toHaveBeenCalled();
});

it("refuses a global --profile for the tester", async () => {
	const spawn = vi.fn(), run = invoke(["--profile", "p", "agent", "tester"], { spawn });
	expect(await run.running).toBe(1);
	expect(spawn).not.toHaveBeenCalled();
});

it("does not pass world selection or credentials to the tester", async () => {
	vi.stubEnv("SPELLKAVE_URL", "http://world");
	vi.stubEnv("SPELLKAVE_CONNECT_TOKEN", "private-value");
	vi.stubEnv("ANTHROPIC_API_KEY", "model-key");
	let env: NodeJS.ProcessEnv | undefined;
	expect(await invoke(["agent", "tester"], { spawn: exiting(0, options => { env = options.env; }) }).running).toBe(0);
	expect(env).not.toHaveProperty("SPELLKAVE_URL");
	expect(env).not.toHaveProperty("SPELLKAVE_CONNECT_TOKEN");
	expect(env).toMatchObject({ ANTHROPIC_API_KEY: "model-key", SPELLKAVE_HOME: root });
});

it("points the tester at the running sk", async () => {
	const run = invoke(["agent", "tester", "--print-command"], { skCommand: undefined });
	expect(await run.running).toBe(0);
	expect(run.out.join("")).toContain(JSON.stringify([process.execPath, ...process.execArgv, process.argv[1]]));
});

it.each(["strict", "wide"])("runs headless (%s), writes a private transcript and returns pi's exit code", async cut => {
	const transcript = join(root, "run.jsonl");
	const spawn = exiting(7, options => {
		const stdio = options.stdio as [string, number, string];
		expect([stdio[0], stdio[2]]).toEqual(["ignore", "inherit"]);
		writeSync(stdio[1], '{"type":"session"}\n');
	});
	const run = invoke(["agent", "tester", "--cut", cut, "--headless", "--brief", brief, "--model", "a/b", "--transcript", transcript], { spawn });
	expect(await run.running).toBe(7);
	const argv = spawn.mock.calls[0]![1];
	expect(argv.slice(-5)).toEqual(["--print", "--mode", "json", "--no-session", `@${brief}`]);
	expect(valuesOf(argv, "--model")).toEqual(["a/b"]);
	expect(readFileSync(transcript, "utf8")).toBe('{"type":"session"}\n');
	expect(statSync(transcript).mode & 0o777).toBe(0o600);
});

it("streams the headless JSON to stdout without --transcript", async () => {
	const spawn = exiting(0);
	expect(await invoke(["agent", "tester", "--headless", `--brief=${brief}`], { spawn }).running).toBe(0);
	expect(spawn.mock.calls[0]![2].stdio).toEqual(["ignore", "inherit", "inherit"]);
});

it.each(["missing", "empty"])("refuses a %s brief before spawning", async kind => {
	const path = join(root, kind);
	if (kind === "empty") writeFileSync(path, "");
	const spawn = vi.fn(), run = invoke(["agent", "tester", "--headless", "--brief", path], { spawn });
	expect(await run.running).toBe(1);
	expect(spawn).not.toHaveBeenCalled();
});

it("never overwrites an existing transcript", async () => {
	const spawn = vi.fn(), run = invoke(["agent", "tester", "--headless", "--brief", brief, "--transcript", brief], { spawn });
	expect(await run.running).toBe(1);
	expect(readFileSync(brief, "utf8")).toBe("Follow the tutorial.\n");
	expect(spawn).not.toHaveBeenCalled();
});

it("removes the empty transcript when pi cannot start", async () => {
	const transcript = join(root, "run.jsonl");
	const run = invoke(["agent", "tester", "--headless", "--brief", brief, "--transcript", transcript], { spawn: () => { throw new Error("ENOENT"); } });
	expect(await run.running).toBe(1);
	expect(existsSync(transcript)).toBe(false);
});

it("refuses to start an agent from the tester's sk tool", async () => {
	vi.stubEnv("SK_AGENT_TOOL", "1");
	const spawn = vi.fn(), run = invoke(["--format", "jsonl", "agent", "tester", "--cut", "wide"], { spawn });
	expect(await run.running).toBe(1);
	expect(run.out[0]).toContain("cannot start another agent");
	expect(spawn).not.toHaveBeenCalled();
	expect(await invoke(["help", "agent", "tester"]).running).toBe(0);
});

it("resolves the installed tester extension", () => {
	expect(resolveAgentExtension("tester")).toBe(createRequire(import.meta.url).resolve("@spellkave/host/pi-tools/tester"));
});
