import { expect, it } from "vitest";
import { Type } from "typebox";
import { projectRosterResponse, projectRosterResult } from "@spellkave/tool-contracts/runtime";
import { ReducerRefusalError } from "@spellkave/world-client";
import { SessionDispatcher, type InvokableTool } from "../../node/daemon.ts";

const binding = { url: "offline", db: "fixture", identity: "fixture", actorId: "fixture" };

it("classifies direct and daemon results identically without opening a socket", async () => {
	const result = { content: [{ type: "text" as const, text: "Refused" }], details: { ok: true, receipt: {
		status: "dispatched", outcome: "rejected", move: { status: "rejected", failure_kind: "out_of_range", refusal_code: "MOVE-CODE" },
	} } };
	const tool: InvokableTool = { name: "fixture", parameters: Type.Object({}), async execute() { return result; } };
	const dispatcher = new SessionDispatcher({ binding, tools: [tool] });
	const response = await dispatcher.handle({ id: 1, op: "invoke", tool: "fixture", args: {} });
	expect(response.ok).toBe(true); // Protocol success does not imply world acceptance.
	expect(projectRosterResponse(response)).toEqual(projectRosterResult(result));
	const outcome = projectRosterResponse(response);
	if (outcome.kind !== "rejected") throw new Error("Expected refusal");
	expect(outcome.result).toBe(result);
});

it("projects a decoded typed refusal but leaves arbitrary tool failures as infrastructure", async () => {
	const refusal = new ReducerRefusalError("SERVER-CODE", "Refused", false, {});
	const tool: InvokableTool = { name: "fixture", parameters: Type.Object({}), async execute() { throw refusal; } };
	const dispatcher = new SessionDispatcher({ binding, tools: [tool] });
	const response = await dispatcher.handle({ id: 1, op: "invoke", tool: "fixture", args: {} });
	expect(projectRosterResponse(response)).toMatchObject({ kind: "rejected", code: "rejected", refusal_code: "SERVER-CODE", result: { details: { status: "rejected", retryable: false } } });
	tool.execute = async () => { throw new Error("Transport failed"); };
	const failed = await dispatcher.handle({ id: 2, op: "invoke", tool: "fixture", args: {} });
	expect(() => projectRosterResponse(failed)).toThrow(expect.objectContaining({ reason: "connection" }));
});
