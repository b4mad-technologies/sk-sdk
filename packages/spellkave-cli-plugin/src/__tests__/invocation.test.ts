import { runOperationCli, type SkNode } from "../index.ts";
import { expect, it, vi } from "vitest";
import { withOperationInvocation, operationVerb, type OperationInterruptSource, type SkContext } from "../index.ts";
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import { defineOperation, OperationError } from "@spellkave/tool-contracts/operation";
import { Type } from "typebox";

function deferred<T>() {
	let resolve!: (value: T) => void;
	const promise = new Promise<T>(done => { resolve = done; });
	return { promise, resolve };
}
function interrupts() {
	const listeners = new Set<() => void>();
	const source: OperationInterruptSource = { subscribe(listener) {
		listeners.add(listener); return () => { listeners.delete(listener); };
	} };
	return { source, listeners, interrupt() { for (const listener of listeners) listener(); } };
}

it("interrupts a pending host run and releases an exclusive lock only after settlement", async () => {
	const events = interrupts(), started = deferred<void>(), settled = deferred<void>();
	const closing = deferred<void>(), closeStarted = deferred<void>();
	const host = createMemoryOperationHost({ effects: { run: async (_command, _args, options) => {
		started.resolve();
		await new Promise<void>(resolve => options.signal.addEventListener("abort", () => resolve(), { once: true }));
		await settled.promise;
		throw new OperationError("aborted", "Child cancelled");
	} } });
	const close = vi.fn(async () => { closeStarted.resolve(); await closing.promise; });
	const running = withOperationInvocation({ interrupts: events.source, open: () => host, close }, async (host, signal) => {
		host.writeFile("lock", "owned", { exclusive: true });
		try { await host.run("fake-child", [], { signal }); }
		finally { host.remove("lock"); }
	});
	const rejected = expect(running).rejects.toMatchObject({ reason: "aborted" });
	await started.promise;
	events.interrupt();
	expect(host.files.has("lock")).toBe(true); expect(close).not.toHaveBeenCalled();
	settled.resolve(); await closeStarted.promise;
	expect(host.files.has("lock")).toBe(false); expect(events.listeners.size).toBe(1);
	closing.resolve(); await rejected;
	expect(close).toHaveBeenCalledOnce(); expect(events.listeners.size).toBe(0);
});

it("does not acquire or run when pre-aborted", async () => {
	const events = interrupts(), controller = new AbortController(); controller.abort();
	const open = vi.fn(), close = vi.fn(), run = vi.fn();
	await expect(withOperationInvocation({ signal: controller.signal, interrupts: events.source, open, close }, run)).rejects.toMatchObject({ reason: "aborted" });
	expect(open).not.toHaveBeenCalled(); expect(run).not.toHaveBeenCalled(); expect(close).not.toHaveBeenCalled();
	expect(events.listeners.size).toBe(0);
});

it("awaits acquisition after cancellation and closes a late resource exactly once", async () => {
	const events = interrupts(), acquisition = deferred<string>();
	const close = vi.fn(), run = vi.fn();
	const running = withOperationInvocation({ interrupts: events.source, open: () => acquisition.promise, close }, run);
	const rejected = expect(running).rejects.toMatchObject({ reason: "aborted" });
	events.interrupt(); acquisition.resolve("resource"); await rejected;
	expect(close).toHaveBeenCalledExactlyOnceWith("resource"); expect(run).not.toHaveBeenCalled(); expect(events.listeners.size).toBe(0);
});

it.each(["success", "open", "run", "close"])("restores real listener count after %s", async failure => {
	const count = process.listenerCount("SIGINT"), close = vi.fn(() => { if (failure === "close") throw new Error("close"); });
	const running = withOperationInvocation({ open() { if (failure === "open") throw new Error("open"); return 42; }, close },
		async value => { if (failure === "run") throw new Error("run"); return value; });
	if (failure === "success") expect(await running).toBe(42);
	else await expect(running).rejects.toThrow(failure);
	expect(close).toHaveBeenCalledTimes(failure === "open" ? 0 : 1);
	expect(process.listenerCount("SIGINT")).toBe(count);
});

it.each(["human", "jsonl", "toon"] as const)("streams progress to stderr before completion in %s", async format => {
	const events = interrupts(), started = deferred<void>(), finish = deferred<void>();
	const err = vi.fn(), record = vi.fn(), host = createMemoryOperationHost();
	const ctx: SkContext = { out: { format, err, record, hint() {} }, config: {},
		host, resolveConnection() { throw new Error("connection"); } };
	const operation = defineOperation({ name: "progress", description: "Progress", world: "none", parameters: Type.Object({}),
		async run(_, context) { context.progress?.({ message: "Working" }); started.resolve(); await finish.promise; return { kind: "ok", value: 42 }; } });
	const running = invoke(operationVerb(operation, { interrupts: events.source }), {}, ctx);
	await started.promise;
	expect(err).toHaveBeenCalledExactlyOnceWith("Working"); expect(record).not.toHaveBeenCalled();
	finish.resolve(); expect(await running).toBe(0);
	expect(record).toHaveBeenCalledExactlyOnceWith({ kind: "operation_result", operation: "progress", outcome: { kind: "ok", value: 42 } });
	expect(events.listeners.size).toBe(0);
});

it("operationVerb cancels its default context and maps cancellation to exit 1", async () => {
	const events = interrupts(), started = deferred<void>(), record = vi.fn();
	const host = createMemoryOperationHost();
	const ctx: SkContext = { out: { format: "jsonl", err() {}, record, hint() {} }, config: {},
		host, resolveConnection() { throw new Error("connection"); } };
	const operation = defineOperation({ name: "cancel", description: "Cancel", world: "none", parameters: Type.Object({}),
		async run(_, { signal }) { started.resolve(); await new Promise<void>(resolve => signal.addEventListener("abort", () => resolve(), { once: true })); return { kind: "ok", value: true }; } });
	const running = invoke(operationVerb(operation, { interrupts: events.source }), {}, ctx);
	await started.promise; events.interrupt(); expect(await running).toBe(1);
	expect(record).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ kind: "error", reason: "aborted" }));
	expect(events.listeners.size).toBe(0);
});

it("unsubscribes after cooperative acquisition rejects on cancellation", async () => {
	const events = interrupts(), close = vi.fn(), run = vi.fn();
	const running = withOperationInvocation({ interrupts: events.source, close, open: signal =>
		new Promise<void>((_resolve, reject) => signal.addEventListener("abort", () => reject(new OperationError("aborted", "Acquisition cancelled")), { once: true })),
	}, run);
	const rejected = expect(running).rejects.toMatchObject({ reason: "aborted" });
	events.interrupt(); await rejected;
	expect(close).not.toHaveBeenCalled(); expect(run).not.toHaveBeenCalled(); expect(events.listeners.size).toBe(0);
});

it("combines caller cancellation with invocation cancellation", async () => {
	const events = interrupts(), caller = new AbortController(), started = deferred<void>(), close = vi.fn();
	const running = withOperationInvocation({ signal: caller.signal, interrupts: events.source, open: () => 42, close }, async (_resource, signal) => {
		started.resolve(); await new Promise<void>(resolve => signal.addEventListener("abort", () => resolve(), { once: true }));
		return 42;
	});
	const rejected = expect(running).rejects.toMatchObject({ reason: "aborted" });
	await started.promise; caller.abort(); await rejected;
	expect(close).toHaveBeenCalledOnce(); expect(events.listeners.size).toBe(0);
});

it("keeps cancellation active while asynchronous close is pending", async () => {
	const events = interrupts(), closing = deferred<void>(), finish = deferred<void>();
	const close = vi.fn(async () => { closing.resolve(); await finish.promise; });
	const running = withOperationInvocation({ interrupts: events.source, open: () => 42, close }, async value => value);
	const rejected = expect(running).rejects.toMatchObject({ reason: "aborted" });
	await closing.promise; events.interrupt(); finish.resolve(); await rejected;
	expect(close).toHaveBeenCalledOnce(); expect(events.listeners.size).toBe(0);
});


it("first interrupt cancels cooperatively; second warns and forces exit 130 during cleanup", async () => {
	const events = interrupts(), closing = deferred<void>(), finish = deferred<void>();
	const stderr = vi.fn(), exit = vi.fn();
	const close = vi.fn(async () => { closing.resolve(); await finish.promise; });
	const running = withOperationInvocation({ interrupts: events.source, open: () => 42, close, stderr, exit }, async value => value);
	const rejected = expect(running).rejects.toMatchObject({ reason: "aborted" });
	await closing.promise;
	events.interrupt(); expect(stderr).not.toHaveBeenCalled(); expect(exit).not.toHaveBeenCalled();
	events.interrupt();
	expect(stderr).toHaveBeenCalledExactlyOnceWith("Interrupted again; forcing exit. Cleanup may be incomplete.");
	expect(exit).toHaveBeenCalledExactlyOnceWith(130);
	expect(stderr.mock.invocationCallOrder[0]).toBeLessThan(exit.mock.invocationCallOrder[0]!);
	events.interrupt(); expect(exit).toHaveBeenCalledOnce();
	finish.resolve(); await rejected;
	expect(close).toHaveBeenCalledOnce(); expect(events.listeners.size).toBe(0);
});

it.each(["human", "jsonl", "toon"] as const)("second interrupt warns on CLI stderr and invokes exit 130 in %s", async format => {
	const events = interrupts(), started = deferred<void>(), finish = deferred<void>();
	const err = vi.fn(), record = vi.fn(), exit = vi.fn(), host = createMemoryOperationHost();
	const ctx: SkContext = { out: { format, err, record, hint() {} }, config: {},
		host, resolveConnection() { throw new Error("connection"); } };
	const operation = defineOperation({ name: "cancel", description: "Cancel", world: "none", parameters: Type.Object({}),
		async run(_, { signal }) { started.resolve(); await finish.promise; expect(signal.aborted).toBe(true); return { kind: "ok", value: true }; } });
	const running = invoke(operationVerb(operation, { interrupts: events.source, exit }), {}, ctx);
	await started.promise;
	events.interrupt(); expect(exit).not.toHaveBeenCalled(); expect(err).not.toHaveBeenCalled();
	events.interrupt(); expect(exit).toHaveBeenCalledExactlyOnceWith(130);
	expect(err).toHaveBeenCalledExactlyOnceWith("Interrupted again; forcing exit. Cleanup may be incomplete.");
	expect(record).not.toHaveBeenCalled();
	// The injected exit returns, allowing this test to settle and inspect cleanup.
	finish.resolve(); expect(await running).toBe(1); expect(events.listeners.size).toBe(0);
});

function invoke(verb: Extract<SkNode, { kind: "verb" }>, params: unknown, ctx: SkContext) { return runOperationCli(verb.operation, params, ctx, verb); }
