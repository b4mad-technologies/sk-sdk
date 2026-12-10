import { runOperationCli, type SkNode } from "../index.ts";
import { expect, it, vi } from "vitest";
import { Type } from "typebox";
import { defineOperation, OperationError, type OperationHost, type OperationProcessResult } from "@spellkave/tool-contracts/operation";
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import * as plugin from "../index.ts";

const { spawn } = vi.hoisted(() => ({ spawn: vi.fn(() => { throw new Error("Node spawn must not run in memory-host tests"); }) }));
vi.mock("node:child_process", () => ({ spawn }));

function context(host: OperationHost): plugin.SkContext {
	return { host, config: {}, out: { format: "jsonl", record: vi.fn(), err: vi.fn(), hint: vi.fn() },
		resolveConnection() { throw new Error("No world granted"); } };
}
const parameters = Type.Object({});

it("runs through the exact supplied host, awaits captured status, and keeps writes in memory", async () => {
	let deliveredSignal: AbortSignal | undefined;
	const run = vi.fn(async (_command: string, _args: readonly string[], options: { signal: AbortSignal }): Promise<OperationProcessResult> => {
		deliveredSignal = options.signal;
		await Promise.resolve();
		return { status: 7, stdout: "captured", stderr: "diagnostic" };
	});
	const host = createMemoryOperationHost({ cwd: "/memory", files: { input: "before" }, effects: { run } });
	const ctx = context(host);
	const operation = defineOperation({ name: "write", description: "Write", world: "none", parameters,
		async run(_, invocation) {
			expect(invocation.host).toBe(host);
			const result = await invocation.host.run("fake-child", ["argument"], { signal: invocation.signal });
			expect(deliveredSignal).toBe(invocation.signal);
			invocation.host.writeFile("output", `${invocation.host.readFile("input")}:${result.stdout}`);
			return { kind: "ok", value: result };
		} });
	expect(await invoke(plugin.operationVerb(operation), {}, ctx)).toBe(0);
	expect(run).toHaveBeenCalledOnce();
	expect(host.files.get("output")).toBe("before:captured");
	expect(ctx.out.record).toHaveBeenCalledWith(expect.objectContaining({ outcome: { kind: "ok", value: { status: 7, stdout: "captured", stderr: "diagnostic" } } }));
	expect(spawn).not.toHaveBeenCalled();
});

it("reports a supplied filesystem failure without replacing its host", async () => {
	const host = { ...createMemoryOperationHost(), writeFile() { throw new OperationError("filesystem", "Injected write failure"); } };
	const ctx = context(host);
	const operation = defineOperation({ name: "write", description: "Write", world: "none", parameters,
		async run(_, { host }) { host.writeFile("output", "value"); return { kind: "ok", value: true }; } });
	expect(await invoke(plugin.operationVerb(operation), {}, ctx)).toBe(1);
	expect(ctx.out.record).toHaveBeenCalledWith(expect.objectContaining({ reason: "filesystem", message: "Injected write failure" }));
	expect(spawn).not.toHaveBeenCalled();
});

it("cancels the supplied async process effect and releases its memory lock before returning", async () => {
	let interrupt!: () => void;
	let ready!: () => void;
	const started = new Promise<void>(resolve => { ready = resolve; });
	const unsubscribe = vi.fn();
	const host = createMemoryOperationHost({ effects: { run: async (_command, _args, { signal }) => {
		ready();
		return new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(new OperationError("aborted", "Fake child cancelled")), { once: true }));
	} } });
	const ctx = context(host);
	const operation = defineOperation({ name: "lock", description: "Lock", world: "none", parameters,
		async run(_, { host, signal }) {
			host.writeFile("lock", "owned", { exclusive: true });
			try { return { kind: "ok", value: await host.run("fake-child", [], { signal }) }; }
			finally { host.remove("lock"); }
		} });
	const pending = invoke(plugin.operationVerb(operation, { interrupts: { subscribe(listener) { interrupt = listener; return unsubscribe; } } }), {}, ctx);
	await started;
	expect(host.exists("lock")).toBe(true);
	interrupt();
	expect(await pending).toBe(1);
	expect(host.exists("lock")).toBe(false);
	expect(unsubscribe).toHaveBeenCalledOnce();
	expect(ctx.out.record).toHaveBeenCalledWith(expect.objectContaining({ reason: "aborted" }));
	expect(spawn).not.toHaveBeenCalled();
});

it("removes the synchronous host API and requires async runs with cancellation", () => {
	for (const name of ["HostDeps", "RunResult", "createNodeHost"]) expect(plugin).not.toHaveProperty(name);
	const host = createMemoryOperationHost();
	if (false) {
		// @ts-expect-error captured process execution requires options.signal
		host.run("child", []);
		// @ts-expect-error options without a signal do not grant cancellation
		host.run("child", [], { cwd: "/memory" });
		// @ts-expect-error a synchronous process implementation is not an OperationHost
		const synchronous: OperationHost = { ...host, run: () => ({ status: 0, stdout: "", stderr: "" }) };
		// @ts-expect-error legacy factory removed without an alias
		plugin.createNodeHost();
		// @ts-expect-error legacy host type removed without an alias
		const legacy: import("../index.ts").HostDeps = host;
		// @ts-expect-error captured result type moved to the operation contract
		const result: import("../index.ts").RunResult = {};
		void [synchronous, legacy, result];
	}
});

function invoke(verb: Extract<SkNode, { kind: "verb" }>, params: unknown, ctx: plugin.SkContext) { return runOperationCli(verb.operation, params, ctx, verb); }
