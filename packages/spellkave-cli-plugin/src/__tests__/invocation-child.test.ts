import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { expect, it, vi } from "vitest";
const { spawn } = vi.hoisted(() => ({ spawn: vi.fn() }));
vi.mock("node:child_process", () => ({ spawn, spawnSync: vi.fn() }));
import { createNodeOperationHost, withOperationInvocation } from "../index.ts";

it.each([false, true])("awaits child close after error (cancelled=%s)", async cancelled => {
	const child = Object.assign(new EventEmitter(), { stdout: new PassThrough(), stderr: new PassThrough() });
	let signal!: AbortSignal;
	let interrupt!: () => void;
	let started!: () => void;
	const ready = new Promise<void>(resolve => { started = resolve; });
	spawn.mockImplementationOnce((_command, _args, options) => { signal = options.signal; started(); return child; });
	const close = vi.fn(), unsub = vi.fn();
	const host = createNodeOperationHost({}, "/memory");
	const running = withOperationInvocation({ open: () => host, close, interrupts: { subscribe(fn) { interrupt = fn; return unsub; } } },
		(host, signal) => host.run("fake-child", [], { signal }));
	const rejected = expect(running).rejects.toMatchObject({ reason: cancelled ? "aborted" : "process" });
	await ready;
	if (cancelled) interrupt();
	expect(signal.aborted).toBe(cancelled);
	child.emit("error", new Error("child failed"));
	await Promise.resolve();
	expect(close).not.toHaveBeenCalled(); expect(unsub).not.toHaveBeenCalled();
	child.emit("close", null, cancelled ? "SIGTERM" : null);
	await rejected;
	expect(close).toHaveBeenCalledOnce(); expect(unsub).toHaveBeenCalledOnce();
});
