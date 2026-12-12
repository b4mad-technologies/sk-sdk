import { runOperationCli, type SkNode } from "../index.ts";
import { describe, expect, it, vi } from "vitest";
import { Type } from "typebox";
import { defineOperation, OperationError, ToolArgumentValidationError, ToolCapabilityUnavailableError, type OperationOutcome } from "@spellkave/tool-contracts/operation";
import { operationVerb, createNodeOperationHost, type SkContext } from "../index.ts";

import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";

const parameters = Type.Object({});
const host = createNodeOperationHost(process.env, process.cwd());
const record = vi.fn();
const ctx: SkContext = { out: { record, err() {}, hint() {}, format: "jsonl" }, host: createMemoryOperationHost(), config: {}, resolveConnection() { throw new Error("no connection"); } };

describe("operation CLI adapter", () => {
	it.each<[OperationOutcome<number, "world_exists">, boolean, number]>([
		[{ kind: "ok", value: 42 }, false, 0],
		[{ kind: "rejected", code: "world_exists", message: "Already exists" }, false, 2],
		[{ kind: "ok", value: 42, findings: [{ code: "lint", message: "Check" }] }, false, 0],
		[{ kind: "ok", value: 42, findings: [{ code: "lint", message: "Check" }] }, true, 3],
	])("renders results; only rejection is 2 and findings need explicit opt-in", async (outcome, failOnFindings, status) => {
		const operation = defineOperation({ rejections: ["world_exists"] as const, world: "none", name: "probe", description: "Probe", parameters, async run() { return outcome; } });
		expect(await invoke(operationVerb(operation, { failOnFindings }), {}, ctx)).toBe(status);
		expect(record).toHaveBeenLastCalledWith({ kind: "operation_result", operation: "probe", outcome });
	});
	it.each([
		[new ToolArgumentValidationError("probe", [{ path: "/name", message: "Expected string" }]), "usage"],
		[new ToolCapabilityUnavailableError("probe", "test"), "infra"],
		[new OperationError("configuration", "missing"), "usage"],
		[new OperationError("connection", "failed"), "infra"],
		[new OperationError("filesystem", "failed"), "infra"],
		[new OperationError("process", "failed"), "infra"],
		[new OperationError("aborted", "cancelled"), "infra"],
	] as const)("keeps thrown failures at exit 1 with structured diagnostics", async (error, scope) => {
		const operation = defineOperation({ world: "none", name: "probe", description: "Probe", parameters, async run(): Promise<OperationOutcome<never>> { throw error; } });
		expect(await invoke(operationVerb(operation), {}, ctx)).toBe(1);
		expect(record).toHaveBeenLastCalledWith(expect.objectContaining({ kind: "error", command: "probe", scope, message: expect.stringContaining(error.message) }));
		const diagnostic = record.mock.lastCall![0];
		if (error instanceof ToolArgumentValidationError) {
			expect(diagnostic.issues).toEqual(error.issues);
			expect(diagnostic.message).toContain("/name Expected string");
		}
		if (error instanceof OperationError) expect(diagnostic.reason).toBe(error.reason);
		if (error instanceof ToolCapabilityUnavailableError) expect(diagnostic.capability).toBe("test");
		const renderer = vi.fn((_error: unknown, context: SkContext, canonical: Readonly<Record<string, unknown>>) => context.out.record(canonical));
		expect(await invoke(operationVerb(operation, { renderError: renderer }), {}, ctx)).toBe(1);
		expect(renderer).toHaveBeenLastCalledWith(error, expect.anything(), diagnostic);
		expect(record).toHaveBeenLastCalledWith(diagnostic);
		// Existing two-argument renderers retain their own output and exit behavior.
		const legacy = vi.fn((failure: unknown, context: SkContext) => context.out.record({ kind: "legacy", sameError: failure === error }));
		expect(await invoke(operationVerb(operation, { renderError: legacy }), {}, ctx)).toBe(1);
		expect(record).toHaveBeenLastCalledWith({ kind: "legacy", sameError: true });
	});
	it.each([
		[Object.assign(new Error("offline"), { name: "OperationError", reason: "connection", [Symbol.for("@spellkave/tool-contracts/OperationError")]: true }), "infra", { reason: "connection" }],
		[Object.assign(new Error("missing"), { name: "OperationError", reason: "configuration", [Symbol.for("@spellkave/tool-contracts/OperationError")]: true }), "usage", { reason: "configuration" }],
		[Object.assign(new Error("invalid"), { name: "ToolArgumentValidationError", toolName: "probe", issues: [{ path: "/id", message: "required" }], [Symbol.for("@spellkave/tool-contracts/ToolArgumentValidationError")]: true }), "usage", { issues: [{ path: "/id", message: "required" }] }],
	] as const)("classifies branded errors without a local constructor prototype", async (error, scope, fields) => {
		const operation = defineOperation({ world: "none", name: "probe", description: "Probe", parameters, async run(): Promise<OperationOutcome<never>> { throw error; } });
		expect(Object.getPrototypeOf(error)).toBe(Error.prototype);
		expect(await invoke(operationVerb(operation), {}, ctx)).toBe(1);
		expect(record).toHaveBeenLastCalledWith(expect.objectContaining({ kind: "error", command: "probe", scope, ...fields }));
	});
	it("passes injected cancellation/progress and keeps rendering in the adapter", async () => {
		const progress = vi.fn(); const render = vi.fn(); const signal = new AbortController().signal;
		const operation = defineOperation({ world: "none", name: "probe", description: "Probe", parameters, async run(_, context) {
			expect(context.signal.aborted).toBe(false); context.progress?.({ message: "Working" });
			return { kind: "ok" as const, value: context.host.now() };
		} });
		const verb = operationVerb(operation, { render });
		expect(await invoke(verb, {}, { ...ctx, host, signal, progress })).toBe(0); expect(progress).toHaveBeenCalledOnce(); expect(render).toHaveBeenCalledOnce();
	});
	it("runs asynchronously, captures nonzero status and throws typed spawn/cancellation errors", async () => {
		const signal = new AbortController().signal;
		const running = host.run(process.execPath, ["-e", "console.log('out'); console.error('err'); process.exitCode = 7"], { signal });
		expect(running).toBeInstanceOf(Promise);
		expect(await running).toEqual({ status: 7, stdout: "out\n", stderr: "err\n" });
		await expect(host.run("/missing-operation-executable", [], { signal })).rejects.toMatchObject({ reason: "process" });
		const controller = new AbortController();
		const waiting = host.run(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], { signal: controller.signal });
		controller.abort();
		await expect(waiting).rejects.toMatchObject({ reason: "aborted" });
	});
});

it("requires host acquisition for connected CLI adaptation", () => {
 const connected = defineOperation({ world: "session", name: "observe", description: "Observe", parameters, async run() { return { kind: "ok" as const, value: true }; } });
 if (false) {
  // @ts-expect-error connected operations require host acquisition
  operationVerb(connected);
 }
 expect(connected.world).toBe("session");
});

it("awaits async renderers and permits an output-only CLI context", async () => {
	const { projectOperationCli } = await import("../index.ts");
	const events: string[] = [];
	expect(await projectOperationCli({ name: "probe" }, { out: ctx.out }, Promise.resolve({ kind: "ok", value: 1 }), {
		async render() { await Promise.resolve(); events.push("rendered"); },
	})).toBe(0);
	expect(events).toEqual(["rendered"]);
	expect(await projectOperationCli({ name: "probe" }, { out: ctx.out }, Promise.reject(new OperationError("connection", "failed")), {
		async renderError(error) { await Promise.resolve(); events.push(error.message); },
	})).toBe(1);
	expect(events).toEqual(["rendered", "failed"]);
});

function invoke(verb: Extract<SkNode, { kind: "verb" }>, params: unknown, ctx: SkContext) { return runOperationCli(verb.operation, params, ctx, verb); }

it("reports a rejection before a custom renderer that omits its outcome", async () => {
	const { projectOperationCli } = await import("../index.ts");
	const events: string[] = [];
	const out = { ...ctx.out, rejected(code: string, message: string) { events.push(`${code}: ${message}`); } };
	expect(await projectOperationCli({ name: "probe" }, { out }, Promise.resolve({ kind: "rejected", code: "denied", message: "No access" }), {
		render() { events.push("details"); },
	})).toBe(2);
	expect(events).toEqual(["denied: No access", "details"]);
});
