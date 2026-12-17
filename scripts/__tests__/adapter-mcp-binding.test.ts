import { describe, expect, it, vi } from "vitest";
import { TOOL_CONTRACTS } from "../../packages/spellkave-tool-contracts/src/index.ts";
import { createSessionToolHandler, type PlayerSessionClient } from "../../packages/spellkave-player-mcp/src/daemon-handler.ts";
import { createPlayerMcpServer } from "../../packages/spellkave-player-mcp/src/tools.ts";
import { mcpRequest } from "../lib/adapter-mcp-wire.ts";

// Synthetic concurrency observations; no authentication credentials or world access.
const observation = { world_instance_id: "synthetic", generation: "5", actor_id: "7", body_entity_id: "107" };
const cases = [
	["spellkave_manipulate", { target_ref: "entity:107", action_id: "first_cell/feed", control_token: observation }],
	["spellkave_move", { edge_id: "7", control_token: observation }],
	["spellkave_sense", { query_kind: "look", visibility: "Local", control_token: observation }],
	["spellkave_session_close", { session_id: "7", outcome: "completed", control_tokens: [observation, { ...observation, actor_id: "8", body_entity_id: "108" }] }],
	["spellkave_take_npc_control", { actor_id: "7", presence_actor_id: "1", world_instance_id: "synthetic", expected_generation: "5", request_id: "synthetic", reason: "offline test" }],
	["spellkave_return_npc_control", { actor_id: "7", world_instance_id: "synthetic", expected_generation: "5", request_id: "synthetic", reason: "offline test" }],
	["spellkave_grant_role", { role: "viewer", subject: "recipient", extent_kind: "bundle", extent: "proof" }],
	["spellkave_list_grants", { role: "viewer" }],
	["spellkave_offer_control", { identity: "recipient" }],
	["spellkave_withdraw_control", { identity: "recipient" }],
	["spellkave_bind_actor", { bundle: "first_cell", entity_key: "cell", identity: "$sender", role: "primary" }],
] as const;
const keys = new Set(["actorId", "actor_id", "binding", "database", "db", "identity", "role", "url"]);
function fixture() {
	const binding = Object.freeze({ actorId: "held-body", identity: "held-caller", db: "held-world", url: "https://offline.invalid" });
	const routed: unknown[] = [];
	const invoke = vi.fn<PlayerSessionClient["invoke"]>(async () => {
		routed.push(binding);
		return { id: 1, ok: true, result: { content: [{ type: "text", text: "Unchanged" }], details: { accepted: true } } };
	});
	return { binding, routed, invoke, handler: createSessionToolHandler({ invoke }) };
}

describe("canonical MCP operation fields beside a fixed session binding", () => {
	it.each(cases)("%s forwards declared subject fields over the real MCP wire", async (name, args) => {
		const f = fixture();
		const { reply } = await mcpRequest(() => createPlayerMcpServer(f.handler, undefined, [name]), "tools/call", { name, arguments: args });
		expect(reply.error).toBeUndefined();
		expect(reply.result).toEqual({ content: [{ type: "text", text: "Unchanged" }], structuredContent: { accepted: true } });
		expect(f.invoke).toHaveBeenCalledOnce();
		expect(f.invoke.mock.calls[0]?.slice(0, 2)).toEqual([name, args]);
		expect(f.routed).toEqual([f.binding]);
	});

	it.each([...keys])("refuses an undeclared top-level %s before the fixed client", async key => {
		const f = fixture();
		const result = await f.handler("spellkave_manipulate", { target_ref: "entity:107", action_id: "first_cell/feed", [key]: "other" });
		expect(result).toMatchObject({ isError: true, structuredContent: { error: { code: "binding_override_denied" } } });
		expect(f.invoke).not.toHaveBeenCalled();
	});

	it.each([
		{ control_token: { ...observation, identity: "other" } },
		{ control_token: { ...observation, actor_id: { actor_id: "8" } } },
		{ control_token: { ...observation, actor_id: "not-a-decimal-id" } },
		{ control_token: { ...observation, extra: { actor_id: "8" } } },
		{ other: { control_token: observation } },
		{ payload: [{ actor_id: "8" }] },
	])("does not exempt a declared parent or an unrelated path (%#)", async extra => {
		const f = fixture();
		const result = await f.handler("spellkave_manipulate", { target_ref: "entity:107", action_id: "first_cell/feed", ...extra });
		expect(result).toMatchObject({ isError: true, structuredContent: { error: { code: "binding_override_denied" } } });
		expect(f.invoke).not.toHaveBeenCalled();
	});

	it("rejects undeclared private fields in array items while preserving original observations", async () => {
		const f = fixture();
		const args = { session_id: "7", outcome: "completed", control_tokens: [observation, { ...observation, actor_id: "8", body_entity_id: "108", db: "other" }] };
		const rejected = await f.handler("spellkave_session_close", args);
		expect(rejected).toMatchObject({ isError: true, structuredContent: { error: { code: "binding_override_denied" } } });
		expect(f.invoke).not.toHaveBeenCalled();
		const { reply } = await mcpRequest(() => createPlayerMcpServer(f.handler, undefined, ["spellkave_session_close"]), "tools/call", { name: "spellkave_session_close", arguments: args });
		expect(reply.result.isError).toBe(true);
		expect(f.invoke).not.toHaveBeenCalled();
	});

	it.each([
		{ target_ref: "entity:107", action_id: "first_cell/feed", control_token: { ...observation, role: "other" } },
		{ target_ref: "entity:107", action_id: "first_cell/feed", db: "other" },
	])("the wire schema refuses undeclared binding fields before invocation (%#)", async args => {
		const f = fixture();
		const { reply } = await mcpRequest(() => createPlayerMcpServer(f.handler, undefined, ["spellkave_manipulate"]), "tools/call", { name: "spellkave_manipulate", arguments: args });
		expect(reply.result.isError).toBe(true);
		expect(f.invoke).not.toHaveBeenCalled();
	});
});

function declaredPaths(schema: any, path: string): string[] {
	if (!schema || typeof schema !== "object") return [];
	return [
		...Object.entries(schema.properties ?? {}).flatMap(([key, child]) => [
			...(keys.has(key) ? [`${path}.${key}`] : []), ...declaredPaths(child, `${path}.${key}`),
		]),
		...(schema.items && !Array.isArray(schema.items) ? declaredPaths(schema.items, `${path}[]`) : []),
		...(schema.anyOf ?? []).flatMap((child: unknown) => declaredPaths(child, path)),
	];
}
function argumentPaths(value: unknown, path: string): string[] {
	if (Array.isArray(value)) return value.flatMap(child => argumentPaths(child, `${path}[]`));
	if (!value || typeof value !== "object") return [];
	return Object.entries(value).flatMap(([key, child]) => [...(keys.has(key) ? [`${path}.${key}`] : []), ...argumentPaths(child, `${path}.${key}`)]);
}
it("covers every canonical declaration of binding-like fields", () => {
	const declared = TOOL_CONTRACTS.flatMap(contract => declaredPaths(contract.parameters, contract.name));
	const covered = cases.flatMap(([name, args]) => argumentPaths(args, name));
	expect([...new Set(covered)].sort()).toEqual([...new Set(declared)].sort());
});
