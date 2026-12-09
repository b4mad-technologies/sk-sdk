import { afterEach, describe, expect, it, vi } from "vitest";
import { createAuthorFacingOperations } from "@spellkave/author-tools";
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import { OperationError, type OperationContext } from "@spellkave/tool-contracts/operation";
import type { RosterOperationOutcome } from "@spellkave/tool-contracts/runtime";
import { runAuthorOperation } from "../author-operation-dispatch.ts";
import { createRecordIo } from "../output.ts";
import { collect } from "./helpers.ts";

vi.mock("@spellkave/author-tools", async importOriginal => ({
	...await importOriginal<object>(), createAuthorFacingOperations: vi.fn(),
}));
afterEach(() => vi.restoreAllMocks());
const result = { content: [{ type: "text" as const, text: "Complete" }], details: { ok: true } };
const ok = { kind: "ok" as const, value: result };
function deferred<T>() {
	let resolve!: (value: T) => void;
	const promise = new Promise<T>(done => { resolve = done; });
	return { promise, resolve };
}
function invocation(run: (ctx: OperationContext<"per-call" | "none">) => Promise<RosterOperationOutcome<typeof result>>, connected = true) {
	const collected = collect();
	const close = vi.fn(async () => {});
	const host = createMemoryOperationHost();
	const listeners = new Set<() => void>();
	const interrupts = { subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; } };
	const author = { workspace: { readToml: () => null, writeToml: () => "scratch" } };
	const resource = { author, ...(connected ? { connection: { url: "http://127.0.0.1:1", db: "offline", profile: undefined } } : {}), close };
	const open = vi.fn(async (_signal: AbortSignal) => resource);
	vi.mocked(createAuthorFacingOperations).mockImplementation(options => [{ name: "probe", run: async (_params: unknown, ctx: OperationContext<"per-call" | "none">) => {
		expect(options.world).toBe(connected ? "per-call" : "none");
		expect(ctx.host).toBe(host); expect(ctx.config).toEqual({});
		expect(options.context(ctx as never)).toBe(author);
		if (connected) expect("world" in ctx ? ctx.world : undefined).toMatchObject({ kind: "per-call", connection: resource.connection, client: author });
		else expect("world" in ctx).toBe(false);
		return run(ctx);
	} }] as ReturnType<typeof createAuthorFacingOperations>);
	const render = vi.fn((value: unknown) => { expect(close).toHaveBeenCalledOnce(); collected.io.out(JSON.stringify(value)); });
	const renderError = vi.fn((error: Error) => { collected.io.out(JSON.stringify({ kind: "error", message: error.message })); });
	return { ...collected, close, resource, open, listeners, render, renderError,
		options: { name: "probe", params: {}, config: {}, io: createRecordIo(collected.io, "jsonl"), ports: { host, interrupts }, open, render, renderError },
		interrupt() { for (const listener of listeners) listener(); },
	};
}

describe("AUTHOR invocation ownership", () => {
	it.each([false, true])("runs with the explicit world grant and closes once (connected %s)", async connected => {
		const test = invocation(async () => ok, connected);
		expect(await runAuthorOperation(test.options)).toBe(0);
		expect(test.close).toHaveBeenCalledOnce(); expect(test.listeners.size).toBe(0);
		expect(test.render).toHaveBeenCalledWith(result, false, test.resource);
	});
	it.each(["rejected", "throw"] as const)("awaits one close after %s", async kind => {
		const closed = deferred<void>();
		const closing = deferred<void>();
		const test = invocation(async () => { if (kind === "throw") throw new Error("offline failure"); return { kind: "rejected", code: "rejected", message: "Refused", result }; });
		test.close.mockImplementation(async () => { closing.resolve(); await closed.promise; });
		const pending = runAuthorOperation(test.options);
		await closing.promise;
		expect(test.render).not.toHaveBeenCalled(); expect(test.renderError).not.toHaveBeenCalled(); expect(test.listeners.size).toBe(1);
		closed.resolve(); expect(await pending).toBe(kind === "rejected" ? 2 : 1);
		expect(test.close).toHaveBeenCalledOnce(); expect(test.listeners.size).toBe(0);
	});
	it("restores the interrupt source when acquisition throws", async () => {
		const test = invocation(async () => ok);
		test.open.mockRejectedValue(new Error("Acquisition failed"));
		expect(await runAuthorOperation(test.options)).toBe(1);
		expect(test.close).not.toHaveBeenCalled(); expect(test.listeners.size).toBe(0); expect(test.render).not.toHaveBeenCalled();
	});
	it("emits only an error when cleanup fails after a successful operation", async () => {
		const test = invocation(async () => ok);
		test.close.mockRejectedValue(new Error("Cleanup failed"));
		expect(await runAuthorOperation(test.options)).toBe(1);
		expect(test.close).toHaveBeenCalledOnce(); expect(test.render).not.toHaveBeenCalled(); expect(test.listeners.size).toBe(0);
		expect(test.renderError).toHaveBeenCalledWith(expect.objectContaining({ message: "Cleanup failed" }), test.resource, false);
	});

	it("skips acquisition when pre-aborted", async () => {
		const test = invocation(async () => ok); const controller = new AbortController(); controller.abort();
		expect(await runAuthorOperation({ ...test.options, ports: { ...test.options.ports, signal: controller.signal } })).toBe(1);
		expect(test.open).not.toHaveBeenCalled(); expect(test.close).not.toHaveBeenCalled(); expect(test.listeners.size).toBe(0);
	});
	it("closes a resource returned after interruption during acquisition without executing", async () => {
		const acquired = deferred<ReturnType<typeof invocation>["resource"]>();
		const called = vi.fn(async () => ok); const test = invocation(called);
		test.open.mockImplementation(() => acquired.promise);
		const pending = runAuthorOperation(test.options);
		test.interrupt(); acquired.resolve(test.resource);
		expect(await pending).toBe(1); expect(called).not.toHaveBeenCalled(); expect(test.close).toHaveBeenCalledOnce(); expect(test.listeners.size).toBe(0);
	});
	it("propagates interrupt to the running body and waits for close", async () => {
		const entered = deferred<void>();
		const test = invocation(async ctx => { entered.resolve(); await new Promise<void>(resolve => ctx.signal.addEventListener("abort", () => resolve(), { once: true })); throw new OperationError("aborted", "Cancelled"); });
		const pending = runAuthorOperation(test.options); await entered.promise; test.interrupt();
		expect(await pending).toBe(1); expect(test.close).toHaveBeenCalledOnce(); expect(test.listeners.size).toBe(0); expect(test.render).not.toHaveBeenCalled();
	});
	it.each(["human", "jsonl", "toon"] as const)("streams progress only to stderr before completion in %s", async format => {
		const entered = deferred<void>(); const complete = deferred<void>();
		const test = invocation(async ctx => { ctx.progress?.({ message: "Working" }); entered.resolve(); await complete.promise; return ok; });
		const pending = runAuthorOperation({ ...test.options, io: createRecordIo(test.io, format) });
		await entered.promise; expect(test.err).toEqual(["Working"]); expect(test.out).toEqual([]);
		complete.resolve(); expect(await pending).toBe(0); expect(test.out.join("\n")).not.toContain("Working");
	});
});
