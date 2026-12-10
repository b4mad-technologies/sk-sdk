import { expect, expectTypeOf, it, vi } from "vitest";
import { DOCS_PARAMS, SCENE_TARGETS_PARAMS } from "../schemas.ts";
import { defineTool, operationFromTool, projectRosterResult, projectRosterResponse, type RosterOperationOutcome } from "../runtime/index.ts";
import { type OperationContext, type OperationOutcome } from "../operation.ts";
import { createMemoryOperationHost } from "../operation-testing.ts";

function result(details: unknown) {
	return { content: [{ type: "text" as const, text: "Original response" }, { type: "image" as const, data: "synthetic", mimeType: "image/png" }],
		details, addedToolNames: ["extra"], terminate: true };
}
function receipt(outcome: string, verb: Record<string, unknown> = {}) {
	return { ok: true, receipt: { status: "dispatched", outcome, move: verb } };
}

it.each([
	[{}, "ok", undefined],
	[{ ok: true, differences: true }, "ok", undefined],
	[receipt("accepted", { status: "failed", failure_kind: "failed_roll", player_message: "You fail." }), "ok", undefined],
	[receipt("travelling"), "ok", undefined],
	[receipt("unknown_future_outcome"), "ok", undefined],
	[{ reason: "rejected", failure_kind: "failed_roll" }, "ok", undefined],
	[{ ok: false, code: "not_publisher" }, "rejected", "rejected"],
	[{ ok: false, code: "new_code" }, "rejected", "rejected"],
	[{ code: "not_publisher" }, "ok", undefined],
	[{ status: "not_connected" }, "rejected", "not_connected"],
	[{ status: "unknown_handle", reason: "Refresh" }, "rejected", "unknown_handle"],
	[{ outcome: "rejected", host_code: "not_configured" }, "rejected", "not_configured"],
	[{ status: "rejected", host_code: "future_local" }, "rejected", "unrecognized_host_code"],
	[{ status: "rejected", refusal_code: "SERVER-CODE", failure_kind: "precondition_failed" }, "rejected", "rejected"],
	[receipt("rejected", { status: "rejected", refusal_code: "MOVE-CODE", failure_kind: "predicate_rejected" }), "rejected", "rejected"],
	[receipt("unobserved", { status: "unobserved_timeout" }), "rejected", "unobserved"],
] as const)("projects structured roster details %# without losing the complete result", (details, kind, code) => {
	const original = result(details), before = JSON.stringify(original);
	Object.freeze(original); Object.freeze(original.content); Object.freeze(details);
	const outcome = projectRosterResult(original);
	expect(outcome.kind).toBe(kind);
	if (outcome.kind === "ok") expect(outcome.value).toBe(original);
	else {
		expect(outcome.code).toBe(code); expect(outcome.result).toBe(original);
		expect(outcome.result.content).toBe(original.content); expect(outcome.result.details).toBe(details);
	}
	expect(JSON.stringify(original)).toBe(before);
	expect(projectRosterResponse({ ok: true, result: original })).toEqual(outcome);
});

it("retains server provenance and original text/images without manufacturing a host code", () => {
	const original = result(receipt("rejected", { failure_kind: "predicate_rejected", refusal_code: "MOVE-CODE", player_message: "Blocked" }));
	const outcome = projectRosterResult(original);
	expect(outcome).toEqual({ kind: "rejected", code: "rejected", message: "Blocked", failure_kind: "predicate_rejected", refusal_code: "MOVE-CODE", result: original });
	expect(outcome).not.toHaveProperty("host_code");
});

it("keeps unknown local diagnostics separate from server provenance", () => {
	const original = result(receipt("rejected", { host_code: "foreign", failure_kind: "server-kind", refusal_code: "SERVER-CODE" }));
	expect(projectRosterResult(original)).toMatchObject({ kind: "rejected", code: "unrecognized_host_code", result: original });
	expect(projectRosterResult(original)).not.toHaveProperty("failure_kind");
	expect(projectRosterResult(original)).not.toHaveProperty("refusal_code");
});

it("carries findings only as advisory success metadata", () => {
	const original = result({ ok: true, differences: true });
	const findings = [{ code: "differences", message: "Rows differ" }];
	expect(projectRosterResult(original, { findings })).toEqual({ kind: "ok", value: original, findings });
});

it("throws typed usage failures and does not infer a world refusal from MCP isError", () => {
	expect(() => projectRosterResult(result({ ok: false, code: "usage", message: "Bad input" }))).toThrow(expect.objectContaining({ reason: "configuration" }));
	const delivery = { isError: true, content: [{ type: "text", text: "rejected" }] };
	expect(projectRosterResult(delivery)).toEqual({ kind: "ok", value: delivery });
});

it.each(["bad_request", "unknown_tool", "tool_error", "future_error", undefined])("keeps daemon error %s thrown instead of inventing a world refusal", code => {
	const response = { ok: false as const, error: { message: "Error frame", ...(code === undefined ? {} : { code }) } };
	expect(() => projectRosterResponse(response)).toThrow(expect.objectContaining({ reason: code === "bad_request" || code === "unknown_tool" ? "configuration" : "connection" }));
});

const context: OperationContext = { signal: new AbortController().signal, config: {}, host: createMemoryOperationHost() };
const world = { kind: "session" as const, connection: { url: "offline", db: "fixture", profile: undefined }, client: {} };

it("runs unchanged local bodies and projects a lossless outcome", async () => {
	const original = result({ ok: false, reason: "Refused" });
	const body = vi.fn(async () => original);
	const definition = defineTool({ contract: "spellkave_docs", schema: DOCS_PARAMS, run: body });
	const operation = operationFromTool(definition, { world: "none", toolCallId: () => "test", ports: () => ({ context: {}, capabilities: {} }), outcome: value => projectRosterResult(value) });
	const outcome = await operation.run({}, context);
	expectTypeOf(outcome).toEqualTypeOf<RosterOperationOutcome<typeof original>>();
	if (outcome.kind === "rejected") { expectTypeOf(outcome.result).toEqualTypeOf<typeof original>(); expect(outcome.result).toBe(original); }
	expect(body).toHaveBeenCalledOnce();
	if (false) {
		// @ts-expect-error a roster rejection must retain its result
		const lossy: RosterOperationOutcome<typeof original> = { kind: "rejected", code: "rejected", message: "No" };
		const base: OperationOutcome<number, "rejected"> = { kind: "rejected", code: "rejected", message: "No" };
		void lossy; void base;
	}
});

it("preserves validation, world and other capability gates before body or projection", async () => {
	const run = vi.fn(async () => result({})), ports = vi.fn(() => ({ context: {}, capabilities: {} }));
	const outcome = vi.fn((value: ReturnType<typeof result>) => projectRosterResult(value));
	const definition = defineTool<{}, typeof SCENE_TARGETS_PARAMS, ReturnType<typeof result>, { read?: boolean }>({ contract: "spellkave_scene", schema: SCENE_TARGETS_PARAMS, requiredCapabilities: ["read"], run });
	const operation = operationFromTool(definition, { world: "session", toolCallId: () => "test", ports, outcome });
	await expect(operation.run({ kind: 7 } as never, { ...context, world })).rejects.toMatchObject({ name: "ToolArgumentValidationError" });
	await expect(operation.run({}, context as never)).rejects.toMatchObject({ capability: "world" });
	expect(ports).not.toHaveBeenCalled();
	await expect(operation.run({}, { ...context, world })).rejects.toMatchObject({ capability: "read" });
	expect(run).not.toHaveBeenCalled(); expect(outcome).not.toHaveBeenCalled();
});

it("propagates arbitrary body failures unchanged and never calls the projector", async () => {
	const error = new Error("Unclassified failure"), outcome = vi.fn((value: ReturnType<typeof result>) => projectRosterResult(value));
	const definition = defineTool({ contract: "spellkave_docs", schema: DOCS_PARAMS, async run() { throw error; } });
	const operation = operationFromTool(definition, { world: "none", toolCallId: () => "test", ports: () => ({ context: {}, capabilities: {} }), outcome });
	await expect(operation.run({}, context)).rejects.toBe(error); expect(outcome).not.toHaveBeenCalled();
});

it("rejects a lossy JavaScript projector at runtime", async () => {
	const definition = defineTool({ contract: "spellkave_docs", schema: DOCS_PARAMS, async run() { return result({ ok: false }); } });
	const operation = operationFromTool(definition, { world: "none", toolCallId: () => "test", ports: () => ({ context: {}, capabilities: {} }),
		outcome: () => ({ kind: "rejected", code: "rejected", message: "No result" } as never) });
	await expect(operation.run({}, context)).rejects.toThrow(TypeError);
});

it("classifies a structured publisher-baseline refusal without parsing its message", async () => {
	const { projectRosterFailure } = await import("../runtime/index.ts");
	const original = Object.assign(new Error("Publisher access required"), { code: "baseline_unavailable" });
	const result = { content: [], details: { ok: false } };
	const render = vi.fn(() => result);
	expect(projectRosterFailure(original, render)).toEqual({ kind: "rejected", code: "rejected", message: original.message, result });
	expect(render).toHaveBeenCalledWith({ code: "baseline_unavailable", message: original.message });
	render.mockClear();
	for (const error of [new Error("baseline_unavailable: prose alone"), Object.assign(new Error("other"), { code: "future_error" })]) {
		expect(projectRosterFailure(error, render)).toBeUndefined();
	}
	expect(render).not.toHaveBeenCalled();
});

it("validates text/image result envelopes without cloning or discarding metadata", async () => {
	const { isRosterToolResult } = await import("../runtime/index.ts");
	const raw = result({ ok: false });
	expect(isRosterToolResult(raw)).toBe(true);
	expect(isRosterToolResult({ content: [] })).toBe(true);
	for (const malformed of [null, [], {}, { content: "text" }, { content: [null] }, { content: [{ type: "text", text: 7 }] }, { content: [{ type: "image", data: "missing mime" }] }]) {
		expect(isRosterToolResult(malformed)).toBe(false);
	}
	expect(raw).toHaveProperty("addedToolNames", ["extra"]);
});
