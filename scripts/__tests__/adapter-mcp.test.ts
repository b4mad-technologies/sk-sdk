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
const handler = async (name: string, args: unknown, _options?: import("../../packages/spellkave-tool-contracts/src/operation.ts").OperationInvocationOptions) => ({ content: [{ type: "text" as const, text: JSON.stringify({ name, args }) }] });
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
			for (const contract of contracts.filter(tool => tool.name !== DOCS_TOOL)) {
				expect(JSON.stringify(actual.find(tool => tool.name === contract.name)!.inputSchema)).toBe(JSON.stringify(contract.parameters));
			}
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

describe("MCP invocation ports", () => {
	const name = toolContractsForRole("PLAYER").find(tool => Object.keys((tool.parameters as { properties?: object }).properties ?? {}).length === 0)!.name;
	it("sends numbered requested progress separately and keeps legacy results identical", async () => {
		const result = { content: [{ type: "text" as const, text: "Saved" }], structuredContent: { saved: true } };
		for (const token of [undefined, "probe", 0]) {
			const { reply, messages } = await mcpRequest(() => createPlayerMcpServer((_name, _args, options) => {
				expect(options?.signal).toBeInstanceOf(AbortSignal);
				options?.progress?.({ message: "One" }); options?.progress?.({ message: "Two" });
				return result;
			}), "tools/call", { name, arguments: {}, ...(token === undefined ? {} : { _meta: { progressToken: token } }) });
			expect(reply.result).toEqual(result);
			const progress = messages.filter(message => message.method === "notifications/progress");
			expect(progress.map((message: any) => message.params)).toEqual(token === undefined ? [] : [
				{ progressToken: token, progress: 1, message: "One" }, { progressToken: token, progress: 2, message: "Two" },
			]);
		}
	});
});

describe("MCP private tuple validation", () => {
	const pair = Type.Tuple([Type.String({ minLength: 1 }), Type.Integer({ minimum: 1 })]);
	const cases = [
		{ name: "tuple", parameters: Type.Object({ pair }), valid: { pair: ["x", 2] }, invalid: [{ pair: [] }, { pair: ["x"] }, { pair: ["x", 2, true] }, { pair: [2, "x"] }, { pair: ["", 0] }] },
		{ name: "nested", parameters: Type.Object({ rows: Type.Array(Type.Object({ pair: Type.Tuple([pair, Type.Boolean()]) })) }), valid: { rows: [{ pair: [["x", 2], true] }] }, invalid: [{ rows: [{ pair: [["x"], true] }] }, { rows: [{ pair: [["x", 2], 1] }] }] },
		{ name: "union", parameters: Type.Object({ choice: Type.Union([pair, Type.Object({ label: Type.String() }, { additionalProperties: false })]) }), valid: { choice: { label: "alternate" } }, invalid: [{ choice: ["x", false] }, { choice: { label: 1 } }, { choice: { label: "x", extra: true } }] },
		{ name: "empty tuple", parameters: Type.Object({ pair: Type.Tuple([]) }), valid: { pair: [] }, invalid: [{ pair: ["x"] }] },
		{ name: "modern keywords", parameters: Type.Unsafe({ type: "object", properties: { pair, modern: { type: "array", prefixItems: [{ type: "boolean" }], items: false }, counts: { type: "array", contains: { type: "integer" }, minContains: 2, maxContains: 2 } }, required: ["pair", "modern", "counts"], unevaluatedProperties: false }), valid: { pair: ["x", 2], modern: [true], counts: [1, 2, "x"] }, invalid: [{ pair: ["x", 2], modern: [1], counts: [1, 2] }, { pair: ["x", 2], modern: [true, false], counts: [1, 2] }, { pair: ["x", 2], modern: [true], counts: [1] }, { pair: ["x", 2], modern: [true], counts: [1, 2, 3] }, { pair: ["x", 2], modern: [true], counts: [1, 2], extra: true }] },
		{ name: "references", parameters: Type.Unsafe({ type: "object", $defs: { pair }, properties: { pair: { $ref: "#/$defs/pair" }, first: { $ref: "#/$defs/pair/items/0" } }, required: ["pair", "first"] }), valid: { pair: ["x", 2], first: "y" }, invalid: [{ pair: ["x", 2], first: 1 }, { pair: ["x"], first: "y" }] },
		{ name: "URI-encoded reference", parameters: Type.Unsafe({ type: "object", $defs: { pair }, properties: { first: { $ref: "#/%24defs/pair/items/0" } }, required: ["first"] }), valid: { first: "x" }, invalid: [{ first: 1 }] },
		{ name: "relative resource IDs", parameters: Type.Unsafe({ type: "object", $id: "https://example.invalid/root/", $defs: { resource: { $id: "nested", $defs: { pair } } }, properties: { first: { $ref: "https://example.invalid/root/nested#/$defs/pair/items/0" } }, required: ["first"] }), valid: { first: "x" }, invalid: [{ first: 1 }] },
		{ name: "definitions", parameters: Type.Unsafe({ type: "object", definitions: { pair }, properties: { pair: { $ref: "#/definitions/pair" } }, required: ["pair"] }), valid: { pair: ["x", 2] }, invalid: [{ pair: ["x", 2, false] }, { pair: ["x"] }] },
		{ name: "nested item references", parameters: Type.Unsafe({ type: "object", $defs: { nested: Type.Tuple([pair]) }, properties: { first: { $ref: "#/$defs/nested/items/0/items/0" } }, required: ["first"] }), valid: { first: "x" }, invalid: [{ first: 1 }, { first: "" }] },
		{ name: "annotation data", parameters: Type.Object({ items: pair, value: Type.Unsafe({ const: { items: [{ type: "string" }] }, default: { items: [{ type: "string" }] } }) }, { examples: [{ items: ["x", 2], value: { items: [{ type: "string" }] } }] }), valid: { items: ["x", 2], value: { items: [{ type: "string" }] } }, invalid: [{ items: ["x", 2], value: { prefixItems: [{ type: "string" }] } }] },
		{ name: "tuple rest", parameters: Type.Unsafe({ type: "object", properties: { pair: { type: "array", items: [{ type: "string" }], additionalItems: { type: "integer" } } } }), valid: { pair: ["x", 2, 3] }, invalid: [{ pair: ["x", "bad"] }, { pair: [1] }] },
		{ name: "embedded resource references", parameters: Type.Unsafe({ type: "object", $defs: { resource: { $id: "urn:tuple:resource", type: "object", $defs: { pair }, properties: { first: { $ref: "#/$defs/pair/items/0" } }, required: ["first"] } }, properties: { nested: { $ref: "urn:tuple:resource" }, first: { $ref: "urn:tuple:resource#/$defs/pair/items/0" } }, required: ["nested", "first"] }), valid: { nested: { first: "x" }, first: "y" }, invalid: [{ nested: { first: 1 }, first: "y" }, { nested: { first: "x" }, first: 1 }] },
		{ name: "declared 2020-12", parameters: Type.Object({ pair }, { $schema: "https://json-schema.org/draft/2020-12/schema" }), valid: { pair: ["x", 2] }, invalid: [{ pair: ["x", "bad"] }] },
		{ name: "declared 2019-09", parameters: Type.Object({ pair }, { $schema: "https://json-schema.org/draft/2019-09/schema" }), valid: { pair: ["x", 2] }, invalid: [{ pair: ["x", "bad"] }] },
		{ name: "declared draft-07", parameters: Type.Object({ pair }, { $schema: "http://json-schema.org/draft-07/schema#" }), valid: { pair: ["x", 2] }, invalid: [{ pair: ["x", "bad"] }] },
	] as const;
	for (const fixture of cases) {
		it(`${fixture.name}: preserves wire schema, delegates valid input and refuses invalid input before invocation`, async () => {
			const contract = { ...getToolContract(DOCS_TOOL), name: "spellkave_tuple_probe", parameters: fixture.parameters };
			const before = JSON.stringify(contract.parameters);
			probes.set(contract.name, contract);
			const tools = await listed([contract.name]);
			const advertised = tools.find(tool => tool.name === contract.name)!.inputSchema;
			expect(JSON.stringify(advertised)).toBe(before);
			const invoke = vi.fn(handler);
			const call = (args: unknown) => mcpRequest(() => createPlayerMcpServer(invoke, undefined, [contract.name]), "tools/call", { name: contract.name, arguments: args });
			const { reply } = await call(fixture.valid);
			expect(reply.error).toBeUndefined();
			expect(reply.result).toEqual(await handler(contract.name, fixture.valid));
			expect(invoke).toHaveBeenCalledExactlyOnceWith(contract.name, fixture.valid, expect.objectContaining({ signal: expect.any(AbortSignal) }));
			invoke.mockClear();
			for (const args of fixture.invalid) {
				const { reply } = await call(args);
				expect(reply.error).toBeUndefined();
				expect(reply.result).toMatchObject({ isError: true });
				expect(reply.result.content[0].text).toMatch(/validation|invalid/i);
				expect(invoke).not.toHaveBeenCalled();
			}
			expect(JSON.stringify(contract.parameters)).toBe(before);
		});
	}
});
