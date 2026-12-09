import { describe, expect, it, vi } from "vitest";
import { Type } from "typebox";
import { defineOperation, OperationError, ToolArgumentValidationError, ToolCapabilityUnavailableError, type OperationOutcome } from "@spellkave/tool-contracts/operation";
import { operationVerb, type SkContext } from "../index.ts";
import { createNodeOperationHost } from "../node-operation-host.ts";

const parameters = Type.Object({});
const host = createNodeOperationHost(process.env, process.cwd());
const record = vi.fn();
const ctx: SkContext = { out: { record, err() {}, hint() {}, format: "jsonl" }, host: { ...host, run() { throw new Error("sync process called"); } }, config: {}, resolveConnection() { throw new Error("no connection"); } };

describe("operation CLI adapter", () => {
	it.each<[OperationOutcome<number>, number]>([
		[{ kind: "ok", value: 42 }, 0],
		[{ kind: "rejected", code: "not_your_turn", message: "Wait" }, 2],
		[{ kind: "ok", value: 42, findings: [{ code: "lint", message: "Check" }] }, 3],
	])("renders the returned outcome and maps its exit status", async (outcome, status) => {
		const operation = defineOperation({ world: "none", name: "probe", description: "Probe", parameters, async run() { return outcome; } });
		expect(await operationVerb(operation, {}).run({}, ctx)).toBe(status);
		expect(record).toHaveBeenLastCalledWith(outcome);
	});
	it.each([
		[new ToolArgumentValidationError("probe", []), 1],
		[new ToolCapabilityUnavailableError("probe", "test"), 2],
		[new OperationError("configuration", "missing"), 1],
		[new OperationError("process", "failed"), 2],
	] as const)("maps typed failures", async (error, status) => {
		const operation = defineOperation({ world: "none", name: "probe", description: "Probe", parameters, async run(): Promise<OperationOutcome<never>> { throw error; } });
		expect(await operationVerb(operation, {}).run({}, ctx)).toBe(status);
	});
	it("passes injected cancellation/progress and keeps rendering in the adapter", async () => {
		const progress = vi.fn(); const render = vi.fn(); const signal = new AbortController().signal;
		const operation = defineOperation({ world: "none", name: "probe", description: "Probe", parameters, async run(_, context) {
			expect(context.signal).toBe(signal); context.progress?.({ code: "working", message: "Working" });
			return { kind: "ok" as const, value: context.host.now() };
		} });
		const verb = operationVerb(operation, { context: () => ({ host, signal, progress, config: {} }), render });
		expect(await verb.run({}, ctx)).toBe(0); expect(progress).toHaveBeenCalledOnce(); expect(render).toHaveBeenCalledOnce();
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
