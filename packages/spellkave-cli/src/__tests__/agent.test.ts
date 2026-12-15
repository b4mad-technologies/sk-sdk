import { EventEmitter } from "node:events";
import type { ChildProcess } from "node:child_process";
import { createRequire } from "node:module";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { buildAgentArgv, resolveAgentExtension, runAgentCommand, type AgentLaunchPorts } from "../agent.ts";
import { runCli } from "../cli.ts";
import { collect } from "./helpers.ts";

const lockdown = ["--no-approve", "--no-builtin-tools", "--no-extensions", "--no-mcp", "--no-skills", "--no-context-files", "--no-prompt-templates", "--tools", "spellkave_*"];
let privateRoot: string;
beforeEach(() => {
	privateRoot = mkdtempSync(join(tmpdir(), "sk-agent-test-"));
	vi.stubEnv("SPELLKAVE_HOME", privateRoot);
});
afterEach(() => { vi.unstubAllEnvs(); rmSync(privateRoot, { recursive: true, force: true }); });

it.each(["dm", "player"] as const)("builds the complete %s lock-down with no ambient resolution", role => {
	expect(buildAgentArgv({ role, extension: "/installed/role.ts" })).toEqual(["-e", "/installed/role.ts", ...lockdown, ...(role === "dm" ? ["--sk-tool-loading", "on-demand"] : [])]);
	expect(buildAgentArgv({ role, extension: "/installed/role.ts", profile: "hosted-persona", model: "provider/model", extraArgs: ["--thinking", "high", "hello"] }))
		.toEqual(["-e", "/installed/role.ts", ...lockdown, "--sk-profile", "hosted-persona", "--model", "provider/model", ...(role === "dm" ? ["--sk-tool-loading", "on-demand"] : []), "--thinking", "high", "hello"]);
});

it("enables publisher only for DM", () => {
	expect(buildAgentArgv({ role: "dm", extension: "/dm.ts", profile: "demo", localPublisher: true })).toEqual(["-e", "/dm.ts", ...lockdown, "--sk-profile", "demo", "--sk-owner", "--sk-tool-loading", "on-demand"]);
	expect(() => buildAgentArgv({ role: "player", extension: "/player.ts", localPublisher: true })).toThrow("requires dm");
});

it("passes both tool loading modes explicitly for DM only", () => {
	expect(buildAgentArgv({ role: "dm", extension: "/dm.ts", toolLoading: "all" })).toEqual(["-e", "/dm.ts", ...lockdown, "--sk-tool-loading", "all"]);
	expect(buildAgentArgv({ role: "dm", extension: "/dm.ts", profile: "demo", toolLoading: "on-demand", extraArgs: ["hello"] }))
		.toEqual(["-e", "/dm.ts", ...lockdown, "--sk-profile", "demo", "--sk-tool-loading", "on-demand", "hello"]);
	expect(buildAgentArgv({ role: "player", extension: "/player.ts", toolLoading: "on-demand" })).toEqual(["-e", "/player.ts", ...lockdown]);
});

const refused = [
	"-e", "--extension", "--extension=foreign.ts", "-t", "--tools", "--tools=*", "-a", "--approve", "--approve=true",
	"--builtin-tools", "--extensions", "--mcp", "--skills", "--skill", "--context-files", "--prompt-templates", "--prompt-template",
	"--no-approve=false", "--no-builtin-tools=false", "--no-extensions=false", "--no-mcp=false", "--no-skills=false", "--no-context-files=false", "--no-prompt-templates=false",
	"--sk-owner", "--sk-local-publisher", "--sk-profile", "--profile", "--sk-tool-loading", "--sk-tool-loading=all", "--api-key=private-value", "--api-key", "--token", "--bearer-token", "--connect-token",
];
it.each(refused)("refuses unsafe extra %s even after a nested separator", flag => {
	expect(() => buildAgentArgv({ role: "player", extension: "/role.ts", extraArgs: ["--", flag] })).toThrow("cannot override");
});

it.each(["dm", "player"] as const)("resolves the installed %s host package export", role => {
	expect(resolveAgentExtension(role)).toBe(createRequire(import.meta.url).resolve(`@spellkave/host/pi-tools/${role}`));
	expect(resolveAgentExtension(role)).toMatch(/\.(ts|js)$/);
});

function fakeChild() {
	const child = Object.assign(new EventEmitter(), { kill: vi.fn() });
	return { child, spawn: vi.fn<NonNullable<AgentLaunchPorts["spawn"]>>(() => child as unknown as ChildProcess) };
}
const noPlugins = { entries: [], load: vi.fn() };
function invoke(args: string[], ports: AgentLaunchPorts, invocation?: Parameters<typeof runAgentCommand>[2]["invocation"]) {
	const capture = collect();
	const running = runCli(args, capture.io, undefined, undefined, { plugins: noPlugins, agentLaunch: { verifyOwner: async () => {}, ...ports }, invocation });
	return { ...capture, running };
}

it.each([0, 7, 42])("forwards child exit %s through CLI dispatch with inherited stdio", async code => {
	vi.stubEnv("SK_PI_BINARY", "/custom/pi");
	const fake = fakeChild();
	fake.spawn.mockImplementationOnce((..._args) => { queueMicrotask(() => fake.child.emit("close", code, null)); return fake.child as unknown as ChildProcess; });
	const capture = invoke(["agent", "dm", "demo", "--local-publisher", "--model", "provider/model", "--", "--thinking", "high"], { spawn: fake.spawn, resolveExtension: () => "/installed/dm.ts" });
	expect(await capture.running).toBe(code);
	expect(fake.spawn).toHaveBeenCalledExactlyOnceWith("/custom/pi", ["-e", "/installed/dm.ts", ...lockdown, "--sk-profile", "demo", "--model", "provider/model", "--sk-owner", "--sk-tool-loading", "on-demand", "--thinking", "high"], { stdio: "inherit" });
	expect(capture.out).toEqual([]);
});

it.each(["global", "local", "positional"])("passes the %s profile without reading persona files", async spelling => {
	vi.stubEnv("SK_PI_BINARY", "pi");
	const args = spelling === "global" ? ["--profile", "persona", "agent", "player"] : ["agent", "player", ...(spelling === "local" ? ["--profile=persona"] : ["persona"])];
	const spawn = vi.fn();
	const capture = invoke([...args, "--print-command"], { spawn, resolveExtension: () => "/role.ts" });
	expect(await capture.running).toBe(0);
	expect(capture.out.join("")).toContain("'--sk-profile' 'persona'");
	expect(spawn).not.toHaveBeenCalled();
});

it("previews the exact quoted argv, preserves pi help after --, and does not start anything", async () => {
	vi.stubEnv("SK_PI_BINARY", "/pi bin/pi");
	vi.stubEnv("SPELLKAVE_CONNECT_TOKEN", "private-environment-value");
	const spawn = vi.fn(), capture = invoke(["agent", "player", "--print-command", "--", "--help", "a'b", "$(never run)"], { spawn, resolveExtension: () => "/role path/player.ts" });
	expect(await capture.running).toBe(0);
	expect(capture.out).toEqual(["'/pi bin/pi' '-e' '/role path/player.ts' " + lockdown.map(s => `'${s}'`).join(" ") + " '--help' 'a'\\''b' '$(never run)'"]);
	expect(capture.out.join("")).not.toContain("private-environment-value");
	expect(spawn).not.toHaveBeenCalled();
});

it.each(["event", "throw"])("reports a fixed missing-pi infrastructure error (%s)", async kind => {
	vi.stubEnv("SK_PI_BINARY", "");
	const fake = fakeChild();
	fake.spawn.mockImplementationOnce(() => {
		const error = Object.assign(new Error("private spawn detail"), { code: "ENOENT" });
		if (kind === "throw") throw error;
		queueMicrotask(() => fake.child.emit("error", error)); return fake.child as unknown as ChildProcess;
	});
	const capture = invoke(["--format", "jsonl", "agent", "dm"], { spawn: fake.spawn, resolveExtension: () => "/dm.ts" });
	expect(await capture.running).toBe(1);
	expect(fake.spawn.mock.calls[0]?.[0]).toBe("pi");
	expect(JSON.parse(capture.out[0]!)).toMatchObject({ scope: "infra", message: expect.stringMatching(/Install @earendil-works\/pi-coding-agent or set SK_PI_BINARY/) });
	expect(capture.out.join("")).not.toContain("private spawn detail");
});

it.each([
	["agent"], ["agent", "author"], ["agent", "player", "--local-publisher"], ["agent", "player", "--owner"],
	["agent", "dm", "--model"], ["agent", "dm", "one", "two"], ["agent", "dm", "--profile", "one", "two"],
	["--profile", "one", "agent", "dm", "two"], ["agent", "dm", "--unknown"],
	...refused.map(flag => ["agent", "player", "--print-command", "--", flag]),
])("returns usage 1 without resolving or spawning: %j", async args => {
	const spawn = vi.fn(), resolveExtension = vi.fn(), capture = invoke(["--format", "jsonl", ...args], { spawn, resolveExtension });
	expect(await capture.running).toBe(1);
	expect(JSON.parse(capture.out[0]!)).toMatchObject({ scope: "usage" });
	expect(capture.out.join("")).not.toContain("private-value");
	expect(spawn).not.toHaveBeenCalled(); expect(resolveExtension).not.toHaveBeenCalled();
});

it("uses shared interrupt handling and awaits pi without sending a kill", async () => {
	const fake = fakeChild(), capture = collect(); let interrupt!: () => void;
	const unsub = vi.fn(), exit = vi.fn();
	const running = runAgentCommand(["dm"], capture.io, { env: {}, ports: { spawn: fake.spawn, resolveExtension: () => "/dm.ts" }, invocation: { interrupts: { subscribe(listener) { interrupt = listener; return unsub; } }, exit } });
	await vi.waitFor(() => expect(fake.spawn).toHaveBeenCalledOnce());
	interrupt(); expect(fake.child.kill).not.toHaveBeenCalled(); expect(unsub).not.toHaveBeenCalled(); expect(exit).not.toHaveBeenCalled();
	interrupt(); expect(exit).toHaveBeenCalledWith(130);
	fake.child.emit("close", 130, null);
	await expect(running).rejects.toMatchObject({ reason: "aborted" });
	expect(unsub).toHaveBeenCalledOnce(); expect(fake.child.kill).not.toHaveBeenCalled();
});

it("maps a child signal to the conventional exit code", async () => {
	const fake = fakeChild(), capture = collect();
	fake.spawn.mockImplementationOnce(() => { queueMicrotask(() => fake.child.emit("close", null, "SIGTERM")); return fake.child as unknown as ChildProcess; });
	expect(await runAgentCommand(["player"], capture.io, { env: {}, ports: { spawn: fake.spawn, resolveExtension: () => "/role.ts" } })).toBe(143);
});

it.each(["agent", "agent dm", "agent player", "agent dm --help"])("exposes generated help for %s without spawning", async topic => {
	const spawn = vi.fn(), capture = invoke(topic.includes("--help") ? topic.split(" ") : ["help", ...topic.split(" ")], { spawn });
	expect(await capture.running).toBe(0); expect(capture.out.join("\n")).toContain("SK_PI_BINARY"); expect(spawn).not.toHaveBeenCalled();
});

it.each([
	["unset", undefined, "on-demand"],
	["all", "all", "all"],
	["on-demand", "on-demand", "on-demand"],
])("passes the resolved author.tool-loading (%s) to the dm extension", async (_label, value, passed) => {
	vi.stubEnv("SK_PI_BINARY", "pi");
	if (value !== undefined) vi.stubEnv("SPELLKAVE_AUTHOR_TOOL_LOADING", value);
	const spawn = vi.fn();
	const dm = invoke(["agent", "dm", "--print-command"], { spawn, resolveExtension: () => "/dm.ts" });
	expect(await dm.running).toBe(0);
	expect(dm.out.join("")).toBe(["pi", "-e", "/dm.ts", ...lockdown, "--sk-tool-loading", passed].map(token => `'${token}'`).join(" "));
	const player = invoke(["agent", "player", "--print-command"], { spawn, resolveExtension: () => "/player.ts" });
	expect(await player.running).toBe(0);
	expect(player.out.join("")).not.toContain("--sk-tool-loading");
	expect(spawn).not.toHaveBeenCalled();
});

it("validates author.tool-loading only for sk agent dm, so a bad value leaves other commands working", async () => {
	vi.stubEnv("SK_PI_BINARY", "pi");
	vi.stubEnv("SPELLKAVE_AUTHOR_TOOL_LOADING", "lazy");
	const spawn = vi.fn(), resolveExtension = vi.fn(() => "/role.ts");
	const dm = invoke(["--format", "jsonl", "agent", "dm", "--print-command"], { spawn, resolveExtension });
	expect(await dm.running).toBe(1);
	expect(JSON.parse(dm.out[0]!)).toMatchObject({ scope: "usage", message: expect.stringContaining('SPELLKAVE_AUTHOR_TOOL_LOADING must be all or on-demand; received "lazy"') });
	expect(resolveExtension).not.toHaveBeenCalled();
	const player = invoke(["agent", "player", "--print-command"], { spawn, resolveExtension });
	expect(await player.running).toBe(0);
	expect(player.out.join("")).toBe(["pi", "-e", "/role.ts", ...lockdown].map(token => `'${token}'`).join(" "));
	const help = invoke(["help"], { spawn });
	expect(await help.running).toBe(0);
	const path = invoke(["config", "path"], { spawn });
	expect(await path.running).toBe(0);
	const show = invoke(["--format", "jsonl", "config", "show"], { spawn });
	expect(await show.running).toBe(0);
	expect(show.out.join("\n")).toContain("lazy (invalid: expected all or on-demand)");
	expect(spawn).not.toHaveBeenCalled();
});


it.each(["all", "on-demand"])("CLI --tool-loading %s wins over config and environment", async mode => {
	vi.stubEnv("SPELLKAVE_AUTHOR_TOOL_LOADING", "invalid-overridden-value");
	const capture = invoke(["agent", "dm", `--tool-loading=${mode}`, "--print-command"], { resolveExtension: () => "/dm.ts" });
	expect(await capture.running).toBe(0);
	expect(capture.out.join("")).toContain(`'--sk-tool-loading' '${mode}'`);
});

it.each([
	["player", "--tool-loading", "all"], ["dm", "--tool-loading", "lazy"],
	["dm", "--tool-loading"], ["dm", "--tool-loading", "all", "--tool-loading", "on-demand"],
])("rejects invalid tool loading arguments: %j", async (...args) => {
	const spawn = vi.fn(), capture = invoke(["agent", ...args], { spawn });
	expect(await capture.running).toBe(1); expect(spawn).not.toHaveBeenCalled();
});


it.each(["all", "on-demand"])("honors an explicit global author.tool-loading %s", async mode => {
	vi.stubEnv("SPELLKAVE_AUTHOR_TOOL_LOADING", "");
	const capture = collect();
	expect(await runCli(["config", "set", "--global", "author.tool-loading", mode], capture.io, undefined, undefined, { plugins: noPlugins })).toBe(0);
	const dm = invoke(["agent", "dm", "--print-command"], { resolveExtension: () => "/dm.ts" });
	expect(await dm.running).toBe(0);
	expect(dm.out.join("")).toContain(`'--sk-tool-loading' '${mode}'`);
});


it("owner and the deprecated alias launch the same mode, with an alias notice", async () => {
	for (const flag of ["--owner", "--local-publisher"]) {
		const capture = invoke(["agent", "dm", "demo", flag, "--print-command"], { resolveExtension: () => "/dm.ts" });
		expect(await capture.running).toBe(0);
		expect(capture.out.join("")).toContain("'--sk-owner'");
		expect(capture.err.join("").includes("deprecated; use --owner")).toBe(flag === "--local-publisher");
	}
});


it.each(["--owner", "--local-publisher"])("refuses %s before starting pi and preserves the next step", async flag => {
	const fake = fakeChild();
	const verifyOwner = vi.fn(async () => { throw new Error("you do not own this world; ask the operator to assign you as owner"); });
	const capture = invoke(["agent", "dm", "demo", flag], { ...fake, verifyOwner, resolveExtension: () => "/dm.ts" });
	expect(await capture.running).toBe(1);
	expect(capture.err.join("")).toContain("you do not own this world; ask the operator to assign you as owner");
	expect(verifyOwner).toHaveBeenCalledWith(expect.objectContaining({ profile: "demo", signal: expect.any(AbortSignal) }));
	expect(fake.spawn).not.toHaveBeenCalled();
});
it("owner command preview does not check credentials or world authority", async () => {
	const verifyOwner = vi.fn();
	const capture = invoke(["agent", "dm", "demo", "--owner", "--print-command"], { verifyOwner, resolveExtension: () => "/dm.ts" });
	expect(await capture.running).toBe(0);
	expect(verifyOwner).not.toHaveBeenCalled();
});
