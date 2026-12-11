import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { createNodeOperationHost } from "../operation-node.ts";
import { createMemoryOperationHost } from "../operation-testing.ts";
import { requireInteractive, ToolCapabilityUnavailableError } from "../operation.ts";

vi.mock("node:child_process", { spy: true });

const roots: string[] = [];
const ttyDescriptors = [process.stdin, process.stdout].map(stream => Object.getOwnPropertyDescriptor(stream, "isTTY"));
const signal = new AbortController().signal;
function tty(stdin: boolean | undefined, stdout: boolean | undefined) {
	Object.defineProperty(process.stdin, "isTTY", { configurable: true, value: stdin });
	Object.defineProperty(process.stdout, "isTTY", { configurable: true, value: stdout });
}
function fixture() {
	tty(true, true);
	const root = realpathSync(mkdtempSync(join(tmpdir(), "interactive-host-"))); roots.push(root);
	const host = createNodeOperationHost({ HOST_VALUE: "host" }, root);
	return { root, host, run: requireInteractive(host, "test") };
}
afterEach(() => {
	[process.stdin, process.stdout].forEach((stream, index) => {
		const descriptor = ttyDescriptors[index];
		if (descriptor) Object.defineProperty(stream, "isTTY", descriptor);
		else Reflect.deleteProperty(stream, "isTTY");
	});
	vi.clearAllMocks();
	for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

it.each([[false, false], [true, false], [false, true], [undefined, true], [true, undefined]])(
	"omits terminal capability for stdin=%s stdout=%s", (stdin, stdout) => {
		tty(stdin, stdout);
		expect(createNodeOperationHost({}, process.cwd())).not.toHaveProperty("runInteractive");
	},
);

it("snapshots TTY presence when creating the host", () => {
	tty(true, true);
	const host = createNodeOperationHost({}, process.cwd());
	tty(false, false);
	expect(host.runInteractive).toBeTypeOf("function");
	const without = createNodeOperationHost({}, process.cwd());
	tty(true, true);
	expect(without).not.toHaveProperty("runInteractive");
});

it("inherits stdio, reports nonzero exits, and uses host cwd/env unless replaced", async () => {
	const { root, run } = fixture();
	const report = join(root, "report");
	const args = ["-e", `require('node:fs').writeFileSync(${JSON.stringify(report)}, JSON.stringify([process.cwd(), process.env.HOST_VALUE, process.env.CHILD_VALUE])); process.exitCode = 7`];
	expect(await run(process.execPath, args, { signal })).toEqual({ exitCode: 7, signal: null });
	expect(JSON.parse(readFileSync(report, "utf8"))).toEqual([root, "host", null]);
	expect(spawn).toHaveBeenLastCalledWith(process.execPath, args, { cwd: root, env: { HOST_VALUE: "host" }, signal, stdio: "inherit" });
	expect(await run(process.execPath, args, { signal, cwd: tmpdir(), env: { CHILD_VALUE: "child" } })).toEqual({ exitCode: 7, signal: null });
	expect(JSON.parse(readFileSync(report, "utf8"))).toEqual([realpathSync(tmpdir()), null, "child"]);
});

it("reports signal termination without rejecting", async () => {
	const { run } = fixture();
	expect(await run(process.execPath, ["-e", "process.kill(process.pid, 'SIGTERM')"], { signal }))
		.toEqual({ exitCode: null, signal: "SIGTERM" });
});

it("kills on abort and waits until the child has closed", async () => {
	const { root, host, run } = fixture();
	const pidFile = join(root, "pid");
	const controller = new AbortController();
	const result = run(process.execPath, ["-e", `require('node:fs').writeFileSync(${JSON.stringify(pidFile)}, String(process.pid)); setInterval(() => {}, 1000)`], { signal: controller.signal });
	try {
		const pid = await vi.waitFor(() => {
			const pid = Number(host.readFile(pidFile));
			expect(Number.isInteger(pid)).toBe(true);
			expect(pid).toBeGreaterThan(0);
			return pid;
		});
		controller.abort();
		expect(await result).toEqual({ exitCode: null, signal: "SIGTERM" });
		expect(host.kill(pid, 0)).toBe(false);
	} finally { controller.abort(); await result; }
});

it("handles an already aborted signal and rejects spawn failures", async () => {
	const { root, run } = fixture();
	expect(await run(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { signal: AbortSignal.abort() }))
		.toEqual({ exitCode: null, signal: "SIGTERM" });
	await expect(run(join(root, "missing"), [], { signal })).rejects.toMatchObject({ reason: "process" });
	await expect(run("", [], { signal })).rejects.toThrow();
});

it("omits the memory capability by default and accepts a recording scripted fake", async () => {
	expect(createMemoryOperationHost()).not.toHaveProperty("runInteractive");
	const fake = vi.fn<NonNullable<ReturnType<typeof createMemoryOperationHost>["runInteractive"]>>()
		.mockResolvedValueOnce({ exitCode: 3, signal: null })
		.mockResolvedValueOnce({ exitCode: null, signal: "SIGINT" });
	const host = createMemoryOperationHost({ effects: { runInteractive: fake } });
	const run = requireInteractive(host, "test");
	expect(await run("login", ["--otp"], { signal })).toEqual({ exitCode: 3, signal: null });
	expect(await run("login", [], { signal })).toEqual({ exitCode: null, signal: "SIGINT" });
	expect(fake.mock.calls).toEqual([["login", ["--otp"], { signal }], ["login", [], { signal }]]);
});

it("refuses missing capability with a typed tty diagnostic and binds supplied methods", async () => {
	const host = createMemoryOperationHost();
	expect(() => requireInteractive(host, "login")).toThrow(ToolCapabilityUnavailableError);
	expect(() => requireInteractive(host, "login")).toThrow(expect.objectContaining({
		code: "tool_capability_unavailable", capability: "tty", toolName: "login", message: "login needs an interactive terminal.",
	}));
	host.runInteractive = async function () { expect(this).toBe(host); return { exitCode: 0, signal: null }; };
	expect(await requireInteractive(host, "login")("login", [], { signal })).toEqual({ exitCode: 0, signal: null });
});
