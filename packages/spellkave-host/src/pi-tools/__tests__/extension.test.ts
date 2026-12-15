import { describe, expect, it, vi } from "vitest";
import { Type } from "typebox";
import { getToolContract, TOOL_LOADER } from "@spellkave/tool-contracts";
import { installPiExtension, type SpellkavePiApi } from "../extension.ts";
import { registerCallerPiTools, type CallerPiApi, type PiToolDefinition } from "../index.ts";
import { createRenewablePiConnection, PiConnectionError } from "../renewable-connection.ts";
import { SessionAuthenticationError } from "../../world-binding.ts";
import { OpenSessionTimeoutError } from "../../session-errors.ts";
import { SeatUnavailable, WorldOwnerRequired, type PiRole } from "../profile.ts";
import type { PiConnectionOptions } from "../connection.ts";

const DEFAULT_TOOLS = ["spellkave_scene", "spellkave_define_entity_type"];
function fixture(role: PiRole = "PLAYER", { names = DEFAULT_TOOLS, env = {} as Record<string, string | undefined> } = {}) {
	const handlers = new Map<string, (event: unknown, ctx?: unknown) => unknown>();
	const tools = new Map<string, PiToolDefinition>();
	const flags = new Map<string, string | boolean>();
	const registeredFlags: string[] = [];
	let active = ["bash", "read", "mcp__other"];
	const sendMessage = vi.fn();
	const activeCalls: string[][] = [];
	const registered: string[] = [];
	const api = {
		on: (name: string, handler: (event: unknown) => unknown) => handlers.set(name, handler),
		registerTool: (tool: PiToolDefinition) => { registered.push(tool.name); tools.set(tool.name, tool); },
		setActiveTools: (next: string[]) => { activeCalls.push([...next]); active = next; }, getActiveTools: () => active,
		registerFlag: (name: string) => registeredFlags.push(name), getFlag: (name: string) => flags.get(name), sendMessage,
	} as unknown as SpellkavePiApi;
	const profile = { url: "http://127.0.0.1:3000", db: "offline", actorId: "hero", token: "private-token" };
	const resolve = vi.fn((): PiConnectionOptions["profile"] => profile);
	const close = vi.fn();
	let available = true;
	const execute = vi.fn(async () => ({ content: [{ type: "text" as const, text: "private outcome" }], details: {} }));
	const open = vi.fn(async (delivered: CallerPiApi, options: PiConnectionOptions) => {
		const binding = registerCallerPiTools(delivered, {
			tools: () => available ? names.map(name => ({
				...getToolContract(name), parameters: Type.Object({}), execute,
			})) : [], close,
		}, options);
		return { ...binding, refresh: async () => binding.refresh() };
	});
	installPiExtension(api, role, { resolve, open, env });
	const fire = async (name: string, event: unknown = {}) => handlers.get(name)?.(event, {});
	const prompt = async (overrides = {}) => {
		const systemPromptOptions = { customPrompt: "", hiddenTools: [],
			toolSnippets: Object.fromEntries([...tools].map(([name, tool]) => [name, tool.promptSnippet])),
			toolGuidelines: Object.fromEntries([...tools].map(([name, tool]) => [name, tool.promptGuidelines ?? []])),
			promptGuidelines: [], sections: {} as Record<string, string>, ...overrides };
		await fire("before_agent_start", { systemPromptOptions });
		return { systemPromptOptions };
	};
	return { api, flags, registeredFlags, sendMessage, resolve, open, close, execute, tools, fire, prompt, activeCalls, registered,
		revoke: () => { available = false; } };
}

describe("role extension lifecycle (offline)", () => {
	it("reports the owner refusal and leaves no tools active before the first turn", async () => {
		const f = fixture("AUTHOR");
		f.flags.set("sk-owner", true);
		f.open.mockRejectedValue(new WorldOwnerRequired());
		await f.fire("session_start");
		expect(f.open.mock.calls[0]![1].owner).toBe(true);
		expect(f.api.getActiveTools()).toEqual([]);
		expect(f.sendMessage.mock.calls[0]![0].content).toBe("you do not own this world; ask the operator to assign you as owner");
		expect(await f.fire("before_agent_start")).toMatchObject({ message: { content: "you do not own this world; ask the operator to assign you as owner" } });
	});
	it("notices the direct Pi alias once and enables owner semantics", async () => {
		const notice = vi.spyOn(console, "error").mockImplementation(() => {});
		try {
			const f = fixture("AUTHOR"); f.flags.set("sk-local-publisher", true);
			await f.fire("session_start"); await f.fire("before_agent_start");
			expect(f.open.mock.calls[0]![1].owner).toBe(true);
			expect(notice).toHaveBeenCalledExactlyOnceWith("--sk-local-publisher is deprecated; use --sk-owner. The alias will be removed next release.");
		} finally { notice.mockRestore(); }
	});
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

describe("AUTHOR tool loading", () => {
	const AUTHOR_TOOLS = ["spellkave_docs", "spellkave_define_entity_type", "spellkave_stage_scene"];
	const turn = async (f: ReturnType<typeof fixture>) => { await f.fire("session_start"); await f.fire("before_agent_start"); };

	it("keeps the default sequence: every offered tool, no loader, the same setActiveTools calls", async () => {
		const expected = [["bash", "read", "mcp__other"], [], AUTHOR_TOOLS, [], AUTHOR_TOOLS];
		for (const configure of [() => {}, (f: ReturnType<typeof fixture>) => f.flags.set("sk-tool-loading", "all")]) {
			const f = fixture("AUTHOR", { names: AUTHOR_TOOLS });
			configure(f);
			await turn(f);
			expect([["bash", "read", "mcp__other"], ...f.activeCalls]).toEqual(expected);
			expect(f.registered).toEqual(AUTHOR_TOOLS);
			expect(f.open.mock.calls[0]![0]).toBe(f.api);
		}
	});
	it("starts on-demand with core plus the loader and blocks a tool whose group is not loaded", async () => {
		const f = fixture("AUTHOR", { names: AUTHOR_TOOLS });
		f.flags.set("sk-tool-loading", "on-demand");
		await turn(f);
		expect(f.api.getActiveTools()).toEqual(["spellkave_docs", TOOL_LOADER.name]);
		expect(f.registered).toEqual([TOOL_LOADER.name, ...AUTHOR_TOOLS]);
		expect(f.tools.get(TOOL_LOADER.name)!.description).toBe(TOOL_LOADER.description);
		expect(await f.fire("tool_call", { toolName: "spellkave_define_entity_type" })).toMatchObject({ block: true });
		expect(f.registeredFlags).toContain("sk-tool-loading");
	});
	it("loads a group mid-turn: the loader appends it, the guard lets it through, and a repeat load still answers", async () => {
		const f = fixture("AUTHOR", { names: AUTHOR_TOOLS });
		f.flags.set("sk-tool-loading", "on-demand");
		await turn(f);
		expect(await f.fire("tool_call", { toolName: TOOL_LOADER.name })).toBeUndefined();
		const result = await f.tools.get(TOOL_LOADER.name)!.execute("load", { groups: ["scenes", "catalog"] });
		expect(result.content[0]).toMatchObject({ text: expect.stringContaining("Added tools: spellkave_stage_scene, spellkave_define_entity_type.") });
		expect(f.api.getActiveTools()).toEqual(["spellkave_docs", TOOL_LOADER.name, "spellkave_stage_scene", "spellkave_define_entity_type"]);
		expect(await f.fire("tool_call", { toolName: "spellkave_define_entity_type" })).toBeUndefined();
		await f.fire("before_agent_start");
		expect(f.api.getActiveTools()).toEqual(["spellkave_docs", TOOL_LOADER.name, "spellkave_stage_scene", "spellkave_define_entity_type"]);
		const again = await f.tools.get(TOOL_LOADER.name)!.execute("again", { groups: ["scenes"] });
		expect(again.content[0]).toMatchObject({ text: expect.stringContaining("Already loaded: scenes.") });
		expect(f.api.getActiveTools()).toContain(TOOL_LOADER.name);
		expect(f.registered.filter(name => name === TOOL_LOADER.name)).toHaveLength(1);
	});
	it("names the group and the loader call when the model calls a tool that is not loaded", async () => {
		const f = fixture("AUTHOR", { names: AUTHOR_TOOLS });
		f.flags.set("sk-tool-loading", "on-demand");
		await turn(f);
		expect(await f.fire("tool_call", { toolName: "spellkave_stage_scene" })).toEqual({ block: true,
			reason: "spellkave_stage_scene is in tool group 'scenes', which is not loaded. Call spellkave_load_tools with groups: ['scenes'] first." });
		expect(await f.fire("tool_call", { toolName: "bash" })).toEqual({ block: true, reason: "Only the selected caller-authorized Spellkave tools are available." });
	});
	it("keeps a verified roster active through a successful on-demand refresh", async () => {
		const f = fixture("AUTHOR", { names: AUTHOR_TOOLS });
		f.flags.set("sk-tool-loading", "on-demand");
		await turn(f);
		const before = f.activeCalls.length;
		await f.fire("before_agent_start");
		expect(f.activeCalls.slice(before)).not.toContainEqual([]);
		expect(f.api.getActiveTools()).toEqual(["spellkave_docs", TOOL_LOADER.name]);
	});
	it("reads the environment after the flag, and the flag wins", async () => {
		const fromEnv = fixture("AUTHOR", { names: AUTHOR_TOOLS, env: { SPELLKAVE_AUTHOR_TOOL_LOADING: "on-demand" } });
		await turn(fromEnv);
		expect(fromEnv.api.getActiveTools()).toEqual(["spellkave_docs", TOOL_LOADER.name]);
		const flagWins = fixture("AUTHOR", { names: AUTHOR_TOOLS, env: { SPELLKAVE_AUTHOR_TOOL_LOADING: "on-demand" } });
		flagWins.flags.set("sk-tool-loading", "all");
		await turn(flagWins);
		expect(flagWins.api.getActiveTools()).toEqual(AUTHOR_TOOLS);
	});
	it("refuses an unknown mode before opening a connection", async () => {
		const f = fixture("AUTHOR", { names: AUTHOR_TOOLS });
		f.flags.set("sk-tool-loading", "lazy");
		await f.fire("session_start");
		expect(f.open).not.toHaveBeenCalled();
		expect(f.api.getActiveTools()).toEqual([]);
		expect(f.sendMessage.mock.calls[0]![0].content).toContain("--sk-tool-loading must be all or on-demand");
	});
	it("never gives a PLAYER session the loader or the flag", async () => {
		const f = fixture("PLAYER", { env: { SPELLKAVE_AUTHOR_TOOL_LOADING: "on-demand" } });
		await turn(f);
		expect(f.registeredFlags).not.toContain("sk-tool-loading");
		expect(f.api.getActiveTools()).toEqual(["spellkave_scene"]);
		expect(f.registered).not.toContain(TOOL_LOADER.name);
	});
	function renewable(f: ReturnType<typeof fixture>, offer: { names: string[] }) {
		const acquire = vi.fn(async (api: CallerPiApi) => ({
			...registerCallerPiTools(api, { tools: () => offer.names.map(name => ({ ...getToolContract(name), parameters: Type.Object({}), execute: f.execute })), close: f.close }, { role: "AUTHOR" }),
			expiresAt: Date.now() + 3_600_000, renewable: true,
		}));
		let connection: Awaited<ReturnType<typeof createRenewablePiConnection>> | undefined;
		f.open.mockImplementationOnce(async (api, options) => connection = await createRenewablePiConnection(api, options.signal, acquire));
		return { acquire, connection: () => connection! };
	}
	it("keeps loaded groups across a lease renewal that changes authority", async () => {
		vi.useFakeTimers({ toFake: ["Date"] });
		try {
			vi.setSystemTime(0);
			const f = fixture("AUTHOR", { names: AUTHOR_TOOLS });
			f.flags.set("sk-tool-loading", "on-demand");
			const offer = { names: ["spellkave_docs", "spellkave_stage_scene"] };
			const { acquire } = renewable(f, offer);
			await f.fire("session_start");
			const loaded = await f.tools.get(TOOL_LOADER.name)!.execute("load", { groups: ["scenes", "catalog"] });
			expect(loaded.details).toMatchObject({ loaded: ["scenes"], unavailable: ["catalog"] });
			offer.names = ["spellkave_docs", "spellkave_define_entity_type"];
			vi.setSystemTime(3_600_001);
			await f.fire("before_agent_start");
			expect(acquire).toHaveBeenCalledTimes(2);
			expect(f.api.getActiveTools()).toEqual(["spellkave_docs", TOOL_LOADER.name, "spellkave_define_entity_type"]);
			expect(await f.fire("tool_call", { toolName: "spellkave_define_entity_type" })).toBeUndefined();
			expect(await f.fire("tool_call", { toolName: "spellkave_stage_scene" })).toMatchObject({ block: true });
			await f.tools.get("spellkave_define_entity_type")!.execute("call", {});
			expect(f.execute).toHaveBeenCalledOnce();
			await f.fire("session_shutdown");
		} finally { vi.useRealTimers(); }
	});
	it("lets a tool granted mid-turn through the guard once a call re-resolves authority", async () => {
		const f = fixture("AUTHOR", { names: AUTHOR_TOOLS });
		f.flags.set("sk-tool-loading", "on-demand");
		const offer = { names: ["spellkave_docs"] };
		renewable(f, offer);
		await turn(f);
		await f.tools.get(TOOL_LOADER.name)!.execute("load", { groups: ["catalog"] });
		offer.names = ["spellkave_docs", "spellkave_define_entity_type"];
		expect(await f.fire("tool_call", { toolName: "spellkave_define_entity_type" })).toMatchObject({ block: true });
		await f.tools.get("spellkave_docs")!.execute("docs", {});
		expect(await f.fire("tool_call", { toolName: "spellkave_define_entity_type" })).toBeUndefined();
		expect(f.api.getActiveTools()).toEqual(["spellkave_docs", TOOL_LOADER.name, "spellkave_define_entity_type"]);
	});
	it("re-resolves authority before a load, and fails with session closed once the transport is gone", async () => {
		const f = fixture("AUTHOR", { names: AUTHOR_TOOLS });
		f.flags.set("sk-tool-loading", "on-demand");
		const offer = { names: ["spellkave_docs"] };
		const { connection } = renewable(f, offer);
		await turn(f);
		offer.names = ["spellkave_docs", "spellkave_stage_scene"];
		const loaded = await f.tools.get(TOOL_LOADER.name)!.execute("load", { groups: ["scenes"] });
		expect(loaded.details).toMatchObject({ loaded: ["scenes"], added: ["spellkave_stage_scene"] });
		connection().close();
		await expect(f.tools.get(TOOL_LOADER.name)!.execute("late", { groups: ["map"] })).rejects.toThrow(/^session_closed:/);
		expect(f.api.getActiveTools()).toEqual([]);
		expect(await f.fire("tool_call", { toolName: "spellkave_docs" })).toMatchObject({ block: true });
	});
});


it.each(["AUTHOR", "PLAYER"] as const)("sets a short %s role prompt with active tools and rules", async role => {
	const f = fixture(role);
	const name = role === "AUTHOR" ? "spellkave_define_entity_type" : "spellkave_scene";
	await f.fire("session_start");
	const result = await f.prompt({
		hiddenTools: [], toolSnippets: { [name]: "Observe your scene", bash: "Run shell commands" },
		toolGuidelines: { [name]: [`Use ${name} to observe.`], bash: ["Run bash."] },
		promptGuidelines: ["Keep the owner informed.", `Use ${name} to observe.`], sections: { docs: "Pi docs" },
	});
	expect(result.systemPromptOptions.customPrompt).toContain(role === "AUTHOR" ? "DM and world author" : "Spellkave player");
	expect(result.systemPromptOptions.sections.tools).toContain(`- ${name}: Observe your scene`);
	expect(result.systemPromptOptions.sections.rules).toContain(`Use ${name} to observe.`);
	expect(result.systemPromptOptions.sections.rules!.match(new RegExp(`Use ${name}`, "g"))).toHaveLength(1);
	expect(result.systemPromptOptions.sections.rules).toContain("Keep the owner informed.");
	expect(result.systemPromptOptions.sections.docs).toBe("");
	expect(JSON.stringify(result.systemPromptOptions.sections)).not.toContain("bash");
});

it("updates the prompt tool list after a group loads and clears it on a connection failure", async () => {
	const f = fixture("AUTHOR", { names: ["spellkave_docs", "spellkave_define_entity_type"] });
	f.flags.set("sk-tool-loading", "on-demand");
	await f.fire("session_start");
	const first = await f.prompt();
	expect(first.systemPromptOptions.sections.tools).toContain(TOOL_LOADER.promptSnippet);
	expect(first.systemPromptOptions.sections.tools).not.toContain("spellkave_define_entity_type");
	await f.tools.get(TOOL_LOADER.name)!.execute("load", { groups: ["catalog"] });
	const next = await f.prompt();
	expect(next.systemPromptOptions.sections.tools).toContain("spellkave_define_entity_type");
	await f.fire("session_shutdown");
	const closed = await f.prompt();
	expect(closed.systemPromptOptions.sections.tools).toBe("(none)");
});

it("names the resolved context on connection failure without private transport details", async () => {
	const f = fixture("AUTHOR");
	f.resolve.mockReturnValueOnce({ profileName: "tutorial-author", url: "http://127.0.0.1", db: "offline", actorId: "hero", token: "private-token" });
	f.open.mockRejectedValueOnce(new Error("private-token private-endpoint"));
	await f.fire("session_start");
	expect(f.sendMessage.mock.calls[0]![0].content).toContain('profile "tutorial-author": cannot connect');
	expect(f.sendMessage.mock.calls[0]![0].content).toContain("sk config get-contexts");
	expect(JSON.stringify(f.sendMessage.mock.calls)).not.toContain("private-token");
});
