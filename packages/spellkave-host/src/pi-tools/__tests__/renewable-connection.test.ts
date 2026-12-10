import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Type } from "typebox";
import { createRenewablePiConnection, PiConnectionError, type PiTransport } from "../renewable-connection.ts";
import type { CallerPiApi, PiToolDefinition } from "../index.ts";

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(0); });
afterEach(() => vi.useRealTimers());
function fixture() {
	const tools = new Map<string, PiToolDefinition>();
	const handlers = new Map<string, Parameters<NonNullable<CallerPiApi["on"]>>[1]>();
	let active: string[] = [];
	const signal = new AbortController();
	const close = vi.fn();
	const execute = vi.fn(async (_id: string, _args: unknown, _signal?: AbortSignal) => ({ content: [{ type: "text" as const, text: "ok" }], details: {} }));
	const measured = vi.fn();
	let admitted = true;
	const pi: CallerPiApi = {
		registerTool: tool => tools.set(tool.name, tool), setActiveTools: names => { active = names; },
		on: (name, handler) => { handlers.set(name, handler); return () => handlers.delete(name); },
	};
	const open = vi.fn(async (api: CallerPiApi): Promise<PiTransport> => {
		const expiresAt = Date.now() + 3_600_000;
		const unlisten = api.on?.("tool_result", measured);
		api.registerTool({ name: "spellkave_scene", label: "Scene", description: "Scene", parameters: Type.Object({}),
			executionMode: "sequential", execute: async (...args) => {
				if (Date.now() >= expiresAt) throw new Error("stale transport");
				return execute(...args);
			} });
		return { expiresAt, renewable: true,
			refresh() { const names = admitted ? ["spellkave_scene"] : []; api.setActiveTools(names); return names; },
			close() { close(); if (typeof unlisten === "function") unlisten(); },
		};
	});
	return { pi, open, signal, tools, handlers, close, execute, measured, active: () => active, revoke: () => { admitted = false; } };
}
describe("lease replacement without replaying world operations", () => {
	it("reconnects after an idle gap on the same refresh and refreshes the new roster", async () => {
		const f = fixture(); const connection = await createRenewablePiConnection(f.pi, f.signal.signal, f.open);
		vi.setSystemTime(3_600_001);
		expect(await connection.refresh()).toEqual(["spellkave_scene"]);
		expect(f.open).toHaveBeenCalledTimes(2); expect(f.close).toHaveBeenCalledOnce();
		connection.close();
	});
	it("renews just before expiry and dispatches a retained Pi handle through the new transport", async () => {
		const f = fixture(); const connection = await createRenewablePiConnection(f.pi, f.signal.signal, f.open);
		const retained = f.tools.get("spellkave_scene")!;
		vi.setSystemTime(3_580_000);
		await retained.execute("renew", {});
		expect(f.open).toHaveBeenCalledTimes(2); expect(f.execute).toHaveBeenCalledOnce();
		expect(f.tools.get("spellkave_scene")).toBe(retained);
		connection.close();
	});
	it("serializes concurrent calls across one reconnect and keeps one metrics listener", async () => {
		const f = fixture(); const connection = await createRenewablePiConnection(f.pi, f.signal.signal, f.open);
		vi.setSystemTime(3_600_001);
		await Promise.all([f.tools.get("spellkave_scene")!.execute("one", {}), f.tools.get("spellkave_scene")!.execute("two", {})]);
		expect(f.open).toHaveBeenCalledTimes(2); expect(f.execute).toHaveBeenCalledTimes(2);
		f.handlers.get("tool_result")!({ toolCallId: "one", toolName: "spellkave_scene", input: {}, content: [], isError: false });
		expect(f.measured).toHaveBeenCalledOnce();
		connection.close(); expect(f.handlers.size).toBe(0);
	});
	it("refuses a retained handle when renewed authority no longer admits it", async () => {
		const f = fixture(); const connection = await createRenewablePiConnection(f.pi, f.signal.signal, f.open);
		f.revoke(); vi.setSystemTime(3_600_001);
		await expect(f.tools.get("spellkave_scene")!.execute("revoked", {})).rejects.toThrow("authority_unavailable");
		expect(f.execute).not.toHaveBeenCalled(); expect(f.active()).toEqual([]);
		connection.close();
	});
	it("names a failed lease reconnect without exposing the underlying transport error", async () => {
		const f = fixture(); const connection = await createRenewablePiConnection(f.pi, f.signal.signal, f.open);
		f.open.mockRejectedValueOnce(new Error("private-token private-endpoint")); vi.setSystemTime(3_600_001);
		await expect(connection.refresh()).rejects.toMatchObject({ reason: "lease_reconnect_failed", message: expect.stringContaining("lease expired and reconnecting failed") });
		expect(f.active()).toEqual([]); connection.close();
	});
	it("does not replay a dispatched mutation when its receipt fails", async () => {
		const f = fixture(); const connection = await createRenewablePiConnection(f.pi, f.signal.signal, f.open);
		f.execute.mockRejectedValueOnce(new Error("receipt unobserved"));
		await expect(f.tools.get("spellkave_scene")!.execute("mutation", {})).rejects.toThrow("receipt unobserved");
		expect(f.execute).toHaveBeenCalledOnce(); expect(f.open).toHaveBeenCalledOnce(); connection.close();
	});
	it("does not extend a bearer expiry, and closes a reconnect completed after shutdown", async () => {
		const f = fixture(); const connection = await createRenewablePiConnection(f.pi, f.signal.signal, f.open);
		vi.setSystemTime(3_600_001);
		f.open.mockRejectedValueOnce(new PiConnectionError("credential_expired"));
		await expect(connection.refresh()).rejects.toMatchObject({ reason: "credential_expired" }); connection.close();
		const g = fixture(); const second = await createRenewablePiConnection(g.pi, g.signal.signal, g.open);
		vi.setSystemTime(7_200_002);
		let release!: () => void;
		g.open.mockImplementationOnce(async () => {
			await new Promise<void>(resolve => { release = resolve; });
			return { expiresAt: 10_800_000, renewable: true, refresh: () => [], close: g.close };
		});
		const reconnecting = second.refresh(); second.close(); release();
		await expect(reconnecting).rejects.toThrow("session closed"); expect(g.close).toHaveBeenCalledTimes(2);
	});
});
