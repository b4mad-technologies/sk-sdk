import { expect, expectTypeOf, it, vi } from "vitest";
import { Type } from "typebox";
import { defineOperation, type OperationWorld } from "@spellkave/tool-contracts/operation";
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import { defineGroup, defineVerb, operationVerb, runOperationCli, type SkContext, type OperationInterruptSource } from "../index.ts";

function deferred<T>() {
	let resolve!: (value: T) => void;
	const promise = new Promise<T>(done => { resolve = done; });
	return { promise, resolve };
}
function setup() {
	const listeners = new Set<() => void>();
	const interrupts: OperationInterruptSource = { subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; } };
	const record = vi.fn(), err = vi.fn();
	const ctx: SkContext = { host: createMemoryOperationHost(), config: {}, interrupts,
		out: { format: "jsonl", record, err, hint() {} }, resolveConnection() { throw new Error("unused"); } };
	return { ctx, record, err, listeners, interrupt() { for (const listener of listeners) listener(); } };
}
const parameters = Type.Object({ name: Type.String() });

it("runs a typed per-call grant and awaits exactly one close before rendering", async () => {
	const kind = "per-call";
	const { ctx, listeners, record } = setup(), client = { read: () => 42 };
	const closing = deferred<void>(), finish = deferred<void>();
	let acquiredSignal: AbortSignal | undefined;
	const op = defineOperation({ name: "read", description: "Read", world: kind, parameters,
		rejections: ["missing"] as const,
		async run(params, context: import("@spellkave/tool-contracts/operation").OperationContext<typeof kind, typeof client>) {
			expect(context.signal).toBe(acquiredSignal); expect(context.host).toBe(ctx.host);
			expect(context.world.client).toBe(client); expect(params.name).toBe("Ada");
			return { kind: "ok", value: context.world.client.read() };
		} });
	const close = vi.fn(async () => { closing.resolve(); await finish.promise; });
	const verb = operationVerb(op, { positionals: ["name"], acquire(params, context, signal) {
		expectTypeOf(params.name).toEqualTypeOf<string>(); expect(context).toBe(ctx); acquiredSignal = signal;
		return { world: { kind, connection: { url: "memory", db: "test", profile: undefined }, client }, close };
	}, render(outcome, context) {
		if (outcome.kind === "ok") expectTypeOf(outcome.value).toEqualTypeOf<number>();
		else expectTypeOf(outcome.code).toEqualTypeOf<"missing">();
		context.out.record({ kind: "rendered", outcome });
	} });
	expect(defineGroup({ name: "connected", description: "Connected", children: [verb] }).children[0]).toBe(verb);
	expect("run" in verb).toBe(false); expect(close).not.toHaveBeenCalled();
	const running = runOperationCli(verb.operation, { name: "Ada" }, ctx, verb);
	await closing.promise; expect(record).not.toHaveBeenCalled(); expect(listeners.size).toBe(1);
	finish.resolve(); expect(await running).toBe(0);
	expect(close).toHaveBeenCalledOnce(); expect(record).toHaveBeenCalledOnce(); expect(listeners.size).toBe(0);
});

it("validates direct parameters and handles pre-abort before acquisition", async () => {
	const { ctx, listeners } = setup(), acquire = vi.fn(), run = vi.fn();
	const op = defineOperation({ name: "read", description: "Read", world: "session", parameters, run });
	expect(await runOperationCli(op, { name: 7 } as never, ctx, { acquire })).toBe(1);
	const controller = new AbortController(); controller.abort();
	expect(await runOperationCli(op, { name: "Ada" }, { ...ctx, signal: controller.signal }, { acquire })).toBe(1);
	expect(acquire).not.toHaveBeenCalled(); expect(run).not.toHaveBeenCalled(); expect(listeners.size).toBe(0);
});

it("cancels acquisition, awaits late cleanup and never runs the body", async () => {
	const { ctx, listeners, interrupt, record } = setup();
	const acquired = deferred<{ world: OperationWorld<"per-call", unknown>; close(): Promise<void> }>();
	const closing = deferred<void>(), finish = deferred<void>(), run = vi.fn();
	const close = vi.fn(async () => { closing.resolve(); await finish.promise; });
	const op = defineOperation({ name: "read", description: "Read", world: "per-call", parameters, run });
	const running = runOperationCli(op, { name: "Ada" }, ctx, { acquire: () => acquired.promise });
	interrupt(); acquired.resolve({ world: { kind: "per-call", connection: { url: "memory", db: "test", profile: undefined }, client: {} }, close });
	await closing.promise; expect(record).not.toHaveBeenCalled(); expect(listeners.size).toBe(1);
	finish.resolve(); expect(await running).toBe(1);
	expect(run).not.toHaveBeenCalled(); expect(close).toHaveBeenCalledOnce(); expect(listeners.size).toBe(0);
	expect(record).toHaveBeenCalledWith(expect.objectContaining({ reason: "aborted" }));
});

it("rejects numeric operation statuses without rendering success", async () => {
	const { ctx, record } = setup();
	const op = defineOperation({ world: "none", name: "legacy", description: "Legacy", parameters,
		// @ts-expect-error a native operation cannot return an exit status
		async run() {
		return 0;
	} });
	expect(await runOperationCli(op, { name: "Ada" }, ctx)).toBe(1);
	expect(record).toHaveBeenCalledWith(expect.objectContaining({ reason: "configuration", message: expect.stringContaining("not a status code") }));
});

it("keeps descriptor and invocation types native", () => {
	const op = defineOperation({ world: "none", name: "read", description: "Read", parameters,
		async run({ name }) { return { kind: "ok", value: name }; } });
	const verb = defineVerb({ operation: op, positionals: ["name"] });
	if (false) {
		// @ts-expect-error verbs have no execution callback
		verb.run({}, {});
		// @ts-expect-error callback/status descriptors have been removed
		defineVerb({ name: "old", description: "Old", parameters, run: async () => 0 });
		// @ts-expect-error context belongs to invocation, not the descriptor
		operationVerb(op, { context: () => ({}) });
		// @ts-expect-error native parsed parameters retain schema inference
		runOperationCli(op, { name: 7 }, setup().ctx);
		// @ts-expect-error the old name/context/callback runner is removed
		runOperationCli({ name: "old" }, setup().ctx, async () => ({ kind: "ok", value: 1 }));
		// @ts-expect-error a none operation cannot acquire a connection
		operationVerb(op, { acquire: () => ({}) });
	}
	expect(verb.operation).toBe(op);
});


it("runs a typed session lease without closing the borrowed client", async () => {
	const { ctx } = setup(), client = { close: vi.fn(), read: () => "session" }, release = vi.fn();
	const op = defineOperation({ world: "session", name: "read", description: "Read", parameters,
		async run(_, context: import("@spellkave/tool-contracts/operation").OperationContext<"session", typeof client>) {
			expectTypeOf(context.world.kind).toEqualTypeOf<"session">();
			return { kind: "ok", value: context.world.client.read() };
		} });
	expectTypeOf(op.world).toEqualTypeOf<"session">();
	const verb = operationVerb(op, { acquire: () => ({ world: { kind: "session", connection: { url: "memory", db: "test", profile: undefined }, client }, close: release }) });
	expect(await runOperationCli(op, { name: "Ada" }, ctx, verb)).toBe(0);
	expect(release).toHaveBeenCalledOnce(); expect(client.close).not.toHaveBeenCalled();
	if (false) {
		// @ts-expect-error a session operation requires a session grant
		operationVerb(op, { acquire: () => ({ world: { kind: "per-call", connection: { url: "memory", db: "test", profile: undefined }, client }, close: release }) });
	}
});
