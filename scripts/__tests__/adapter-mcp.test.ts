import { fromJsonSchema } from "@modelcontextprotocol/server";

import { Type } from "typebox";
import { Check } from "typebox/value";
import { schemaWitness } from "../lib/adapter-schema-witness.ts";
import { describe, expect, it, vi } from "vitest";
import { adapterConformance, context } from "../lib/adapter-conformance-fixtures.ts";
import { getToolContract, TOOL_CONTRACTS, toolContractsForRole, DOCS_TOOL, type ToolContract } from "../../packages/spellkave-tool-contracts/src/index.ts";
import { bindRosterOperations, type RosterOperation, type RosterToolResult } from "../../packages/spellkave-tool-contracts/src/runtime/index.ts";
import type { TSchema } from "typebox";
import type { OperationWorldNeed } from "../../packages/spellkave-tool-contracts/src/operation.ts";
import { createSessionToolHandler, type PlayerSessionClient } from "../../packages/spellkave-player-mcp/src/daemon-handler.ts";
import { createPlayerMcpServer } from "../../packages/spellkave-player-mcp/src/tools.ts";
import { mcpExchange, mcpRequest } from "../lib/adapter-mcp-wire.ts";
import { assertMcpDelegation, assertMcpSurfaces } from "../lib/adapter-surface-gate.ts";

// Test-only registry extension. The production descriptor, registration, schema
// conversion, wire parser and result mapper all run unchanged.
const probes = vi.hoisted(() => new Map<string, ToolContract>());
vi.mock("../../packages/spellkave-tool-contracts/src/index.ts", async original => {
	const actual = await original<typeof import("../../packages/spellkave-tool-contracts/src/index.ts")>();
	return { ...actual, getToolContract: (name: string) => probes.get(name) ?? actual.getToolContract(name) };
});

adapterConformance("MCP descriptor, wire and session delivery", {
	unsupportedShapes: ["tuple"],
	async call(operation, params, options = {}) {
		const invocation = { ...context(options.signal), ...(options.progress ? { progress: options.progress } : {}),
			...(operation.world === "none" ? {} : { world: { kind: operation.world, connection: { url: "memory", db: "test", profile: undefined }, client: {} } }) };
		const contract = { ...getToolContract("spellkave_docs"), name: "spellkave_adapter_probe", parameters: operation.parameters };
		probes.set(contract.name, contract);
		const [tool] = bindRosterOperations(invocation as never, () => [{ ...operation, roster: contract } as unknown as RosterOperation<TSchema, RosterToolResult, OperationWorldNeed>]);
		const client: PlayerSessionClient = { async invoke(_name, args) { return { id: 1, ok: true, result: await tool!.execute("probe-call", args) }; } };
		const handler = createSessionToolHandler(client);
		const { reply } = await mcpRequest(() => createPlayerMcpServer(handler, undefined, [contract.name]), "tools/call", { name: contract.name, arguments: params });
		if (reply.error) return { status: "error", error: reply.error };
		const result = reply.result;
		if (!result.isError) return { status: "ok", value: { content: result.content, details: result.structuredContent } };
		if (result.structuredContent?.code === "rejected") {
			expect(result).toMatchObject({ isError: true, content: [{ type: "text", text: "Refused" }], structuredContent: { ok: false, code: "rejected", message: "Not permitted" } });
			return { status: "rejected" };
		}
		if (result.structuredContent === undefined) {
			expect(result.content[0].text).toMatch(/validation|invalid/i);
			return { status: "error", error: result.content };
		}
		expect(result).toMatchObject({ isError: true, structuredContent: { error: { category: "internal", code: "internal_error", message: "The PLAYER tool call failed." } } });
		return { status: "error", error: result.structuredContent };
	},
});

const feedback = "spellkave_feedback";
const handler = async (name: string, args: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify({ name, args }) }] });
async function listed(names?: readonly string[], mutate?: (server: ReturnType<typeof createPlayerMcpServer>) => void) {
	const { reply } = await mcpRequest(() => { const server = createPlayerMcpServer(handler, undefined, names); mutate?.(server); return server; }, "tools/list");
	return reply.result.tools as { name: string; inputSchema: unknown }[];
}
function expected(contracts: readonly ToolContract[]) {
	return [{ name: DOCS_TOOL, inputSchema: getToolContract(DOCS_TOOL).parameters }, ...contracts.filter(tool => tool.name !== DOCS_TOOL).map(tool => ({ name: tool.name, inputSchema: tool.parameters })), { name: feedback, inputSchema: undefined }];
}
function normalized(tools: readonly { name: string; inputSchema: unknown }[]) {
	// The SDK adds JSON Schema dialect markers; feedback is a bounded local
	// operation outside the canonical registry and is checked separately.
	return tools.filter(tool => tool.name !== feedback).map(tool => {
		const { $schema: _dialect, ...schema } = tool.inputSchema as Record<string, unknown>;
		if (tool.name === DOCS_TOOL) {
			const removeDescriptions = (x: any): any => Array.isArray(x) ? x.map(removeDescriptions) : x && typeof x === "object" ? Object.fromEntries(Object.entries(x).filter(([key]) => key !== "description").map(([key, value]) => [key, removeDescriptions(value)])) : x;
			return { name: tool.name, inputSchema: removeDescriptions(schema) };
		}
		return { name: tool.name, inputSchema: schema };
	});
}
describe("MCP runtime registry gate", () => {
	it("covers every canonical contract and each permitted role roster", async () => {
		for (const contracts of [TOOL_CONTRACTS, ...(["PLAYER", "DM", "AUTHOR"] as const).map(toolContractsForRole)]) {
			const actual = await listed(contracts.map(tool => tool.name));
			assertMcpSurfaces(normalized(actual), normalized(expected(contracts).filter(tool => tool.name !== feedback)));
			expect(actual.filter(tool => tool.name === feedback)).toHaveLength(1);
		}
		const player = (await listed()).map(tool => tool.name);
		expect(player).toEqual([DOCS_TOOL, ...toolContractsForRole("PLAYER").map(tool => tool.name), feedback]);
		const authorOnly = TOOL_CONTRACTS.find(tool => tool.roles.includes("AUTHOR") && !tool.roles.includes("PLAYER") && tool.name !== DOCS_TOOL)!;
		const { reply } = await mcpRequest(() => createPlayerMcpServer(handler), "tools/call", { name: authorOnly.name, arguments: {} });
		expect(reply.result?.isError ?? Boolean(reply.error)).toBe(true);
	});
	it("rejects an added handwritten tool after proving it runs over MCP", async () => {
		const mutate = (server: ReturnType<typeof createPlayerMcpServer>) => server.registerTool("bypass", { inputSchema: fromJsonSchema(Type.Object({})) }, () => ({ content: [{ type: "text", text: "handwritten" }] }));
		const { reply } = await mcpRequest(() => { const server = createPlayerMcpServer(handler); mutate(server); return server; }, "tools/call", { name: "bypass", arguments: {} });
		expect(reply.result).toMatchObject({ content: [{ text: "handwritten" }] });
		const actual = await listed(undefined, mutate);
		expect(() => assertMcpSurfaces(normalized(actual), normalized(expected(toolContractsForRole("PLAYER")).filter(tool => tool.name !== feedback)))).toThrow("Unregistered");
	});
	it("detects a same-name callback bypass by calling every registered tool", async () => {
		// Membership alone cannot establish delegation. This behavioral gate
		// checks exact name/arguments at the real generic callback boundary.
		for (const contract of TOOL_CONTRACTS.filter(tool => tool.name !== DOCS_TOOL)) {
			const args = schemaWitness(contract.parameters);
			expect(Check(contract.parameters, args), contract.name).toBe(true);
			const calls: unknown[] = [];
			const { reply } = await mcpRequest(() => createPlayerMcpServer(async (...invocation) => { calls.push(invocation); return handler(...invocation); }, undefined, [contract.name]), "tools/call", { name: contract.name, arguments: args });
			expect(reply.result, contract.name).toEqual(await handler(contract.name, args));
			assertMcpDelegation(calls, contract.name, args);
		}
		const name = "spellkave_self_summary", calls: unknown[] = [];
		const { reply } = await mcpRequest(() => {
			const server = createPlayerMcpServer(async (...args) => { calls.push(args); return handler(...args); }, undefined, []);
			server.registerTool(name, { inputSchema: fromJsonSchema(Type.Object({})) }, () => ({ content: [{ type: "text", text: "handwritten" }] }));
			return server;
		}, "tools/call", { name, arguments: {} });
		expect(reply.result).toMatchObject({ content: [{ text: "handwritten" }] });
		expect(() => assertMcpDelegation(calls, name, {})).toThrow("bypasses operation registry");
	});
});

describe("bounded MCP transport exceptions", () => {
	it("does not forward SDK progress/cancellation context to the tool callback", async () => {
		const name = toolContractsForRole("PLAYER").find(tool => Object.keys((tool.parameters as { properties?: object }).properties ?? {}).length === 0)!.name;
		const calls: unknown[][] = [];
		const controller = new AbortController();
		let finished = false;
		const { messages } = await mcpExchange(() => createPlayerMcpServer(async (...args) => { calls.push(args); controller.abort(); await Promise.resolve(); finished = true; return handler(...args); }), "tools/call", { name, arguments: {}, _meta: { progressToken: "probe" } }, controller.signal);
		expect(calls).toEqual([[name, {}]]);
		expect(finished).toBe(true);
		expect(controller.signal.aborted).toBe(true);
		expect(messages.some(message => message.method === "notifications/progress")).toBe(false);
	});
});
