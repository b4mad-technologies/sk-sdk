import { expect, it, vi } from "vitest";
import tester, { runSk, skArguments, SK_AGENT_TOOL_ENV, type RunSk, type TesterPiApi } from "../tester.ts";

function load(run: RunSk, flag: string | undefined = '["/node","/sk.js"]') {
	const tools: Parameters<TesterPiApi["registerTool"]>[0][] = [];
	tester({ registerFlag: () => {}, getFlag: () => flag, registerTool: tool => { tools.push(tool); } }, run);
	return tools;
}

it("registers exactly one tool and returns exit code and output", async () => {
	const run = vi.fn<RunSk>(async () => ({ exitCode: 2, stdout: "out", stderr: "err" }));
	const tools = load(run);
	expect(tools.map(tool => tool.name)).toEqual(["sk"]);
	const result = await tools[0]!.execute("1", { argv: ["sk", "help", "a; rm -rf /"] });
	expect(run).toHaveBeenCalledExactlyOnceWith(["/node", "/sk.js"], ["help", "a; rm -rf /"], undefined);
	expect(result.content[0]!.text).toBe("exit code: 2\nstdout:\nout\nstderr:\nerr");
	expect(result.details).toEqual({ exitCode: 2 });
});

it.each([
	undefined, "sk help", [], ["bash", "-c", "ls"], ["/bin/sh"], ["./sk"], ["/usr/local/bin/sk"],
	["sk help"], ["env", "sk"], ["sk", 1], ["sk", "a\0b"],
])("refuses anything but an sk invocation: %j", async argv => {
	const run = vi.fn<RunSk>();
	await expect(load(run)[0]!.execute("1", { argv })).rejects.toThrow("only runs sk");
	expect(run).not.toHaveBeenCalled();
});

it.each([undefined, "", "sk", "[]", "[1]"])("does not run without a configured sk command: %j", async flag => {
	const run = vi.fn<RunSk>();
	const tools: Parameters<TesterPiApi["registerTool"]>[0][] = [];
	tester({ registerFlag: () => {}, getFlag: () => flag, registerTool: tool => { tools.push(tool); } }, run);
	await expect(tools[0]!.execute("1", { argv: ["sk"] })).rejects.toThrow("not configured");
	expect(run).not.toHaveBeenCalled();
});

// A Node one-liner stands in for sk: it prints what it received.
const echo = [process.execPath, "-e", `process.stdout.write(JSON.stringify([process.argv.slice(1), process.env.${SK_AGENT_TOOL_ENV}])); process.stderr.write("warn"); process.exitCode = 3`, "--"];

it("passes arguments literally, without a shell, and marks the child", async () => {
	const args = skArguments(["sk", "$(whoami)", "|", ">", "*"]);
	const result = await runSk(echo, args);
	expect(result).toEqual({ exitCode: 3, stdout: JSON.stringify([["$(whoami)", "|", ">", "*"], "1"]), stderr: "warn" });
});

it("bounds long output and keeps both ends", async () => {
	const result = await runSk([process.execPath, "-e", `process.stdout.write("A".repeat(50000) + "Z".repeat(50000))`], []);
	expect(result.stdout.length).toBeLessThan(41_000);
	expect(result.stdout).toMatch(/^A+\n\[\.\.\. 60000 characters omitted \.\.\.\]\nZ+$/);
});
