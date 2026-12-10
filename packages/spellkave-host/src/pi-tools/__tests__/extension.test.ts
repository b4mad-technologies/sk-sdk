import { describe, expect, it, vi } from "vitest";
import { Type } from "typebox";
import { getToolContract } from "@spellkave/tool-contracts";
import { installPiExtension, type SpellkavePiApi } from "../extension.ts";
import { registerCallerPiTools, type CallerPiApi, type PiToolDefinition } from "../index.ts";
import { createRenewablePiConnection, PiConnectionError } from "../renewable-connection.ts";
import { SessionAuthenticationError } from "../../world-binding.ts";
import { OpenSessionTimeoutError } from "../../session-errors.ts";
import { SeatUnavailable, type PiRole } from "../profile.ts";
import type { PiConnectionOptions } from "../connection.ts";

function fixture(role: PiRole = "PLAYER") {
	const handlers = new Map<string, (event: unknown, ctx?: unknown) => unknown>();
	const tools = new Map<string, PiToolDefinition>();
	const flags = new Map<string, string | boolean>();
	const registeredFlags: string[] = [];
	let active = ["bash", "read", "mcp__other"];
	const sendMessage = vi.fn();
	const api = {
		on: (name: string, handler: (event: unknown) => unknown) => handlers.set(name, handler),
		registerTool: (tool: PiToolDefinition) => tools.set(tool.name, tool),
		setActiveTools: (names: string[]) => { active = names; }, getActiveTools: () => active,
		registerFlag: (name: string) => registeredFlags.push(name), getFlag: (name: string) => flags.get(name), sendMessage,
	} as unknown as SpellkavePiApi;
	const profile = { url: "http://127.0.0.1:3000", db: "offline", actorId: "hero", token: "private-token" };
	const resolve = vi.fn(() => profile);
	const close = vi.fn();
	let available = true;
	const execute = vi.fn(async () => ({ content: [{ type: "text" as const, text: "private outcome" }], details: {} }));
	const open = vi.fn(async (_api: CallerPiApi, options: PiConnectionOptions) => {
		const binding = registerCallerPiTools(api, {
			tools: () => available ? ["spellkave_scene", "spellkave_define_entity_type"].map(name => ({
				...getToolContract(name), parameters: Type.Object({}), execute,
			})) : [], close,
		}, options);
		return { ...binding, refresh: async () => binding.refresh() };
	});
	installPiExtension(api, role, { resolve, open });
	const fire = async (name: string, event: unknown = {}) => handlers.get(name)?.(event, {});
	return { api, flags, registeredFlags, sendMessage, resolve, open, close, execute, tools, fire, revoke: () => { available = false; } };
}

describe("role extension lifecycle (offline)", () => {
	it("refuses first without a seat, tells the model, then loads tools on the next message", async () => {
		const f = fixture();
		f.resolve.mockImplementationOnce(() => { throw new SeatUnavailable(); });
		await f.fire("session_start");
		expect(f.api.getActiveTools()).toEqual([]);
		expect(f.open).not.toHaveBeenCalled();
		expect(f.sendMessage.mock.calls[0]![0].content).toContain("No player seat exists");
		f.resolve.mockImplementationOnce(() => { throw new SeatUnavailable(); });
		expect(await f.fire("before_agent_start")).toMatchObject({ message: { content: expect.stringContaining("No player seat exists") } });
		await f.fire("before_agent_start");
		expect(f.api.getActiveTools()).toEqual(["spellkave_scene"]);
		expect(f.tools.has("spellkave_define_entity_type")).toBe(false);
		expect(f.registeredFlags).not.toContain("sk-local-publisher");
		expect(f.open.mock.calls[0]![1]).toMatchObject({ role: "PLAYER", localPublisher: false, measure: undefined });
	});
	it("holds one caller session, narrows AUTHOR tools and forwards only owner flags", async () => {
		const f = fixture("AUTHOR");
		f.flags.set("sk-profile", "chosen"); f.flags.set("sk-local-publisher", true);
		await f.fire("session_start"); await f.fire("before_agent_start");
		expect(f.resolve).toHaveBeenCalledWith("AUTHOR", "chosen");
		expect(f.open).toHaveBeenCalledOnce();
		expect(f.open.mock.calls[0]![1].localPublisher).toBe(true);
		expect(f.api.getActiveTools()).toContain("spellkave_define_entity_type");
		expect(f.api.getActiveTools()).not.toContain("bash");
	});
	it("blocks foreign calls and revokes retained definitions through the canonical adapter", async () => {
		const f = fixture(); await f.fire("session_start");
		expect(await f.fire("tool_call", { toolName: "bash" })).toMatchObject({ block: true });
		expect(await f.fire("tool_call", { toolName: "spellkave_scene" })).toBeUndefined();
		f.revoke(); await f.fire("before_agent_start");
		expect(f.api.getActiveTools()).toEqual([]);
		await expect(f.tools.get("spellkave_scene")!.execute("stale", {})).rejects.toThrow("authority_unavailable");
	});
	it("sanitizes setup errors, clears tools and closes on shutdown", async () => {
		const f = fixture();
		f.open.mockRejectedValueOnce(new Error("private-token private-endpoint"));
		await f.fire("session_start");
		expect(JSON.stringify(f.sendMessage.mock.calls)).not.toContain("private-token");
		expect(f.api.getActiveTools()).toEqual([]);
		await f.fire("before_agent_start"); await f.fire("session_shutdown");
		expect(f.close).toHaveBeenCalledOnce();
		expect(f.open.mock.calls[1]![1].signal.aborted).toBe(true);
		expect(await f.fire("tool_call", { toolName: "spellkave_scene" })).toMatchObject({ block: true });
	});
	it("closes an acquisition that completes after shutdown", async () => {
		const f = fixture();
		let release!: () => void;
		f.open.mockImplementationOnce(async () => {
			await new Promise<void>(resolve => { release = resolve; });
			return { refresh: async () => [], close: f.close };
		});
		const starting = f.fire("session_start");
		await f.fire("session_shutdown"); release(); await starting;
		expect(f.close).toHaveBeenCalledOnce(); expect(f.api.getActiveTools()).toEqual([]);
	});
});

it.each([
	[new PiConnectionError("credential_expired"), "selected credential expired"],
	[new PiConnectionError("lease_reconnect_failed"), "lease expired and reconnecting failed"],
	[new SessionAuthenticationError("private-token private-endpoint"), "credential is missing or invalid"],
	[new OpenSessionTimeoutError("ready", 10, "private-token private-endpoint"), "connection timed out"],
])("names a safe setup cause without forwarding private errors", async (error, cause) => {
	const f = fixture(); f.open.mockRejectedValueOnce(error);
	await f.fire("session_start");
	const status = f.sendMessage.mock.calls[0]![0].content;
	expect(status).toContain(cause); expect(status).not.toContain("private-token"); expect(status).not.toContain("private-endpoint");
	expect(f.api.getActiveTools()).toEqual([]);
});

it("continues the first owner turn after an expired local lease without an unavailable status", async () => {
	vi.useFakeTimers({ toFake: ["Date"] });
	try {
		vi.setSystemTime(0);
		const f = fixture();
		const acquire = vi.fn(async (api: CallerPiApi) => ({
			...registerCallerPiTools(api, { tools: () => [{ ...getToolContract("spellkave_scene"), parameters: Type.Object({}), execute: f.execute }], close: f.close }, { role: "PLAYER" }),
			expiresAt: Date.now() + 3_600_000, renewable: true,
		}));
		f.open.mockImplementationOnce(async (api, options) => createRenewablePiConnection(api, options.signal, acquire));
		await f.fire("session_start");
		vi.setSystemTime(3_600_001);
		expect(await f.fire("before_agent_start")).toBeUndefined();
		expect(f.sendMessage).not.toHaveBeenCalled(); expect(acquire).toHaveBeenCalledTimes(2);
		expect(f.api.getActiveTools()).toEqual(["spellkave_scene"]);
		await f.fire("session_shutdown");
	} finally { vi.useRealTimers(); }
});
