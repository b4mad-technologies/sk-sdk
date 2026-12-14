import { describe, expect, it, vi } from "vitest";
import { Type } from "typebox";
import { getToolContract, modelToolDescription } from "@spellkave/tool-contracts";
import { mkdtempSync, readFileSync, rmSync, statSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { registerCallerPiTools, createLocalPiMetricsSink, type PiToolDefinition, type PiToolMeasurement } from "../index.ts";

function fixture() {
	const tools = new Map<string, PiToolDefinition>();
	const pi = { registerTool: (tool: PiToolDefinition) => { tools.set(tool.name, tool); }, setActiveTools: vi.fn() };
	const result = { content: [{ type: "text" as const, text: "private result" }], details: { ok: true } };
	const execute = vi.fn(async () => result);
	const tool = { ...getToolContract("spellkave_scene"), parameters: Type.Object({}), execute };
	let available = true;
	const binding = { tools: () => available ? [tool] : [], close: vi.fn() };
	const measurements: PiToolMeasurement[] = [];
	const adapter = registerCallerPiTools(pi, binding, { role: "PLAYER", measure: row => measurements.push(row) });
	return { pi, tools, result, execute, tool, binding, measurements, adapter, revoke: () => { available = false; } };
}

describe("caller Pi delivery (offline)", () => {
	it("preserves schema/result identity and exclusively selects caller tools", async () => {
		const f = fixture();
		expect(f.adapter.refresh()).toEqual(["spellkave_scene"]);
		const tool = f.tools.get("spellkave_scene")!;
		expect(tool.parameters).toBe(f.tool.parameters);
		expect(f.pi.setActiveTools).toHaveBeenLastCalledWith(["spellkave_scene"]);
		expect(await tool.execute("call", {})).toBe(f.result);
		expect(f.execute).toHaveBeenCalledWith("call", {});
	});
	it("rechecks current authority for a cached Pi definition and refreshes the menu", async () => {
		const f = fixture(); f.adapter.refresh(); f.revoke();
		await expect(f.tools.get("spellkave_scene")!.execute("call", {})).rejects.toThrow("authority_unavailable");
		expect(f.execute).not.toHaveBeenCalled();
		expect(f.adapter.refresh()).toEqual([]);
		expect(f.measurements[0]!.failed).toBe(true);
	});
	it("gives Pi the model description: prose plus the contract's example calls", () => {
		const f = fixture();
		const explain = { ...getToolContract("spellkave_explain"), parameters: Type.Object({}), execute: f.execute };
		registerCallerPiTools(f.pi, { tools: () => [explain], close() {} }, { role: "AUTHOR" }).refresh();
		const description = f.tools.get("spellkave_explain")!.description;
		expect(description).toBe(modelToolDescription(explain));
		expect(description.startsWith(`${explain.description}\n\nExamples:\n- `)).toBe(true);
	});
	it("narrows the roster by role without granting authority", () => {
		const f = fixture();
		const authorOnly = { ...f.tool, roles: ["AUTHOR" as const] };
		const adapter = registerCallerPiTools(f.pi, { tools: () => [authorOnly], close() {} }, { role: "PLAYER" });
		expect(adapter.refresh()).toEqual([]);
	});
	it("serializes calls and refuses queued cancellation without executing it", async () => {
		const f = fixture(); f.adapter.refresh();
		let release!: () => void;
		f.execute.mockImplementationOnce(async () => { await new Promise<void>(resolve => { release = resolve; }); return f.result; });
		const tool = f.tools.get("spellkave_scene")!;
		const first = tool.execute("one", {});
		await Promise.resolve();
		const abort = new AbortController();
		const second = tool.execute("two", {}, abort.signal);
		expect(f.execute).toHaveBeenCalledTimes(1);
		abort.abort(); release(); await first;
		await expect(second).rejects.toThrow();
		expect(f.execute).toHaveBeenCalledTimes(1);
	});
	it("records sizes only, measures refusals and preserves thrown errors", async () => {
		const f = fixture(); f.adapter.refresh();
		const tool = f.tools.get("spellkave_scene")!;
		await tool.execute("secret-call-id", { token: "secret-input" });
		const error = new Error("secret-error"); f.execute.mockRejectedValueOnce(error);
		await expect(tool.execute("two", {})).rejects.toBe(error);
		f.execute.mockResolvedValueOnce({ ...f.result, details: { ok: false } });
		await tool.execute("three", {});
		expect(f.measurements.map(row => row.failed)).toEqual([false, true, true]);
		const json = JSON.stringify(f.measurements);
		expect(json).not.toContain("secret"); expect(json).not.toContain("private result");
		expect(f.measurements[0]!.input.estimatedTokens).toBe(Math.ceil(f.measurements[0]!.input.characters / 4));
	});
	it("delivers scratch lock refusals as Pi tool errors", async () => {
		const f = fixture();
		const message = "Scratch workspace write refused: another writer holds the lock '/tmp/scratch/manifest.toml.lock'. Timed out waiting for exclusive access; nothing was written.";
		const tool = { ...f.tool, execute: async () => ({ content: [{ type: "text" as const, text: message }], details: { ok: false, code: "workspace_locked", message } }) };
		registerCallerPiTools(f.pi, { tools: () => [tool], close() {} }, { role: "PLAYER" }).refresh();
		await expect(f.tools.get("spellkave_scene")!.execute("locked", {})).rejects.toThrow(message);
	});
	it("closes idempotently and rejects retained definitions", async () => {
		const f = fixture(); f.adapter.refresh(); f.adapter.close(); f.adapter.close();
		expect(f.binding.close).toHaveBeenCalledTimes(1);
		await expect(f.tools.get("spellkave_scene")!.execute("call", {})).rejects.toThrow("session_closed");
		expect(f.adapter.refresh()).toEqual([]);
	});
	it("does not retry or hide successful effects if optional metrics fail", async () => {
		const f = fixture();
		const adapter = registerCallerPiTools(f.pi, f.binding, { role: "PLAYER", measure() { throw new Error("disk full"); } });
		adapter.refresh();
		expect(await f.tools.get("spellkave_scene")!.execute("call", {})).toBe(f.result);
		expect(f.execute).toHaveBeenCalledTimes(1);
	});
	it("observes Pi validation failures before dispatch without double-counting executed calls", async () => {
		const f = fixture();
		let observe!: (event: { toolCallId: string; toolName: string; input: unknown; content: typeof f.result.content; details?: unknown; isError: boolean }) => void;
		const stop = vi.fn();
		const adapter = registerCallerPiTools({ ...f.pi, on: (_name, handler) => { observe = handler; return stop; } }, f.binding,
			{ role: "PLAYER", measure: row => f.measurements.push(row) });
		adapter.refresh();
		observe({ toolCallId: "invalid", toolName: "spellkave_scene", input: { secret: "not logged" }, content: [{ type: "text", text: "bad arguments" }], isError: true });
		await f.tools.get("spellkave_scene")!.execute("valid", {});
		observe({ toolCallId: "valid", toolName: "spellkave_scene", input: {}, ...f.result, isError: false });
		expect(f.measurements).toHaveLength(2);
		expect(f.measurements.map(row => row.failed)).toEqual([true, false]);
		expect(JSON.stringify(f.measurements)).not.toContain("not logged");
		adapter.close(); expect(stop).toHaveBeenCalledOnce();
	});
	it("creates private local JSONL and refuses symlink destinations", () => {
		const dir = mkdtempSync(join(tmpdir(), "pi-size-"));
		try {
			const path = join(dir, "sizes.jsonl"); const sink = createLocalPiMetricsSink(path);
			const row: PiToolMeasurement = { format: "spellkave-pi-size/v1", call: 1, tool: "spellkave_scene", input: { characters: 2, estimatedTokens: 1 }, result: { characters: 40, estimatedTokens: 10 }, failed: false };
			sink(row); sink(row);
			expect(readFileSync(path, "utf8").trim().split("\n").map(line => JSON.parse(line))).toEqual([row, row]);
			expect(statSync(path).mode & 0o777).toBe(0o600);
			const link = join(dir, "link"); symlinkSync(path, link);
			expect(() => createLocalPiMetricsSink(link)).toThrow();
		} finally { rmSync(dir, { recursive: true, force: true }); }
	});
});
