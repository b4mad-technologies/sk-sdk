// Supplied operation results and direct daemon frames pin MCP projection without hosting MCP.
// keep-file(K2): classification/envelope parity through injected ports and pure daemon dispatch
import { expect, it, vi } from "vitest";
import type { Response } from "@spellkave/host/node";
import { projectRosterResponse } from "@spellkave/tool-contracts/runtime";
import { createSessionToolHandler, type PlayerToolResult } from "../daemon-handler.ts";

const event = { kind: "dealt_hit", target_name: "Fixture", amount: 1, attacker_id: "hero-1", observed_at_tick: 17 };
const notice = { kind: "world_reset" as const, text: "World reset." };
const content = [{ type: "text" as const, text: "Original bytes" }, { type: "image" as const, data: "cG5n", mimeType: "image/png" }];
function receipt(outcome: string, move: Record<string, unknown> = {}) {
	return { ok: true, receipt: { status: "dispatched", outcome, move } };
}

it.each([
	[{}, false],
	[receipt("accepted", { status: "failed", player_message: "You fail." }), false],
	[receipt("travelling"), false],
	[receipt("unknown_future_outcome"), false],
	[{ reason: "rejected", failure_kind: "failed_roll" }, false],
	[receipt("rejected", { status: "rejected", failure_kind: "predicate_rejected", refusal_code: "MOVE-CODE" }), true],
	[receipt("unobserved", { status: "unobserved_timeout" }), true],
	[{ status: "unknown_handle", reason: "Refresh" }, true],
	[{ status: "rejected", host_code: "future_local" }, true],
	[{ status: "rejected", failure_kind: "predicate_rejected", refusal_code: "SERVER-CODE" }, true],
	[{ ok: false, code: "future_refusal" }, true],
	[{ ok: false, code: "baseline_unavailable", message: "Publisher baseline access required" }, true],
	[{ receipt: { status: "rejected", outcome: "rejected", host_code: "malformed_args", reason: "Self-correct" } }, true],
] as const)("shares native/daemon classification and keeps full MCP delivery %#", async (fields, rejected) => {
	const details = { ...fields, consequences: [event] };
	const result = { content, details, addedToolNames: ["added"], terminate: true };
	const response: Response<PlayerToolResult> = { id: 1, ok: true, result, pushes: [event], notices: [notice] };
	const before = JSON.stringify(response);
	expect(projectRosterResponse(response).kind).toBe(rejected ? "rejected" : "ok");
	const delivered = await createSessionToolHandler({ invoke: async () => response })("spellkave_scene", {});
	expect(delivered.isError === true).toBe(rejected);
	expect(delivered.content.slice(1, 3)).toEqual(content);
	expect(delivered.content[0]).toEqual({ type: "text", text: "Notice: World reset." });
	expect(delivered.content[3]).toMatchObject({ type: "text", text: expect.stringContaining("Consequence:") });
	expect(delivered.structuredContent).toMatchObject({ ...details, world_events: [event], session_notices: [notice] });
	expect(JSON.stringify(response)).toBe(before);
});

it("keeps complete content/details and event relays when native usage classification throws", async () => {
	const details = { ok: false, code: "usage", message: "Bad input", consequences: [event] };
	const response: Response<PlayerToolResult> = { id: 1, ok: true, result: { content, details }, pushes: [event], notices: [notice] };
	expect(() => projectRosterResponse(response)).toThrow(expect.objectContaining({ reason: "configuration" }));
	const delivered = await createSessionToolHandler({ invoke: async () => response })("spellkave_scene", {});
	expect(delivered.isError).toBe(true); expect(delivered.content.slice(1, 3)).toEqual(content);
	expect(delivered.structuredContent).toMatchObject({ ...details, world_events: [event], session_notices: [notice] });
});

it.each(["bad_request", "unknown_tool", "tool_error", "future_error"])("keeps %s frames as MCP errors with notices/pushes", async code => {
	const response: Response<PlayerToolResult> = { id: 1, ok: false, error: { code, message: "Supplied frame failure" }, pushes: [event], notices: [notice] };
	expect(() => projectRosterResponse(response)).toThrow();
	const delivered = await createSessionToolHandler({ invoke: async () => response })("spellkave_scene", {});
	expect(delivered.isError).toBe(true);
	expect(delivered.structuredContent).toMatchObject({ error: { code, message: "Supplied frame failure" }, world_events: [event], session_notices: [notice] });
});

it("keeps notices and pushes on malformed success envelopes", async () => {
	const response = { id: 1, ok: true, result: { content: [{ type: "image", data: "missing mime" }] }, pushes: [event], notices: [notice] } as unknown as Response<PlayerToolResult>;
	const delivered = await createSessionToolHandler({ invoke: async () => response })("spellkave_scene", {});
	expect(delivered.isError).toBe(true);
	expect(delivered.structuredContent).toMatchObject({ error: { code: "malformed_tool_result" }, world_events: [event], session_notices: [notice] });
});

it.each([false, true])("adds a maps link only for successful maps (rejected %s)", async rejected => {
	const resolveWorldSlug = vi.fn(async () => "fixture");
	const response: Response<PlayerToolResult> = { id: 1, ok: true, result: { content, details: { ok: !rejected } } };
	const handler = createSessionToolHandler({ invoke: async () => response }, undefined, undefined, undefined, undefined, { mapsBaseUrl: "https://maps.example", resolveWorldSlug });
	const delivered = await handler("spellkave_map", {});
	expect(delivered.content.some(block => block.type === "text" && block.text.startsWith("Interactive map:"))).toBe(!rejected);
	expect(resolveWorldSlug).toHaveBeenCalledTimes(rejected ? 0 : 1);
});

it("marks the native baseline refusal from direct daemon dispatch as isError true", async () => {
	const { SessionDispatcher } = await import("@spellkave/host/node");
	const { getToolContract } = await import("@spellkave/tool-contracts");
	const details = { ok: false, code: "baseline_unavailable", message: "Publisher baseline access required" };
	const result = { content: [{ type: "text" as const, text: details.message }], details };
	const dispatcher = new SessionDispatcher({
		binding: { url: "offline", db: "fixture", identity: "mine", actorId: "1" },
		tools: [{ ...getToolContract("spellkave_apply_manifest_delta"), execute: async () => result }],
	});
	const handler = createSessionToolHandler({ invoke: async (tool, args) => {
		const response = await dispatcher.handle({ id: 1, op: "invoke", tool, args });
		expect(response).toEqual({ id: 1, ok: true, result });
		return response as Response<PlayerToolResult>;
	} });
	const delivered = await handler("spellkave_apply_manifest_delta", { toml: "supplied input" });
	expect(delivered).toEqual({ isError: true, content: result.content, structuredContent: details });
});
