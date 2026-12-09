import { expect, it } from "vitest";
import { snapshotDbFromRows } from "@spellkave/world-client/testing";
import { operationFromTool } from "@spellkave/tool-contracts/runtime";
import type { OperationContext } from "@spellkave/tool-contracts/operation";
import { spellkaveToolDefinitions, type SpellkaveToolContext } from "../tools.ts";

it("adapts the real status and events tools without changing their result envelopes", async () => {
	const toolContext: SpellkaveToolContext = { db: snapshotDbFromRows({}) };
	const context: OperationContext<"session"> = {
		world: { kind: "session", connection: { url: "offline", db: "fixture", profile: undefined }, client: toolContext },
		signal: new AbortController().signal, config: {},
		host: { cwd: "/memory", env: {}, now: () => 0, readFile: () => null, exists: () => false, writeFile() {}, run: async () => ({ status: 0, stdout: "", stderr: "" }) },

	};
	// Tuple entries are the real execution definitions, not substitute test bodies.
	const status = operationFromTool(spellkaveToolDefinitions[1], {
		world: "session", ports: () => ({ context: toolContext, capabilities: {} }),
		toolCallId: () => "operation-test", outcome: result => ({ kind: "ok", value: result }),
	});
	const events = operationFromTool(spellkaveToolDefinitions[2], {
		world: "session", ports: () => ({ context: toolContext, capabilities: {} }),
		toolCallId: () => "operation-test", outcome: result => ({ kind: "ok", value: result }),
	});
	expect(status.rejections).toEqual(expect.arrayContaining(["not_connected", "rejected", "unobserved"]));
	const statusResult = await status.run({}, context);
	const eventsResult = await events.run({}, context);
	expect(statusResult).toMatchObject({ kind: "ok", value: { details: { status: null } } });
	expect(eventsResult).toMatchObject({ kind: "ok", value: { details: { events: [] } } });
	expect(() => operationFromTool(spellkaveToolDefinitions[3], {
		world: "none", ports: () => ({ context: toolContext, capabilities: {} }),
		toolCallId: () => "invalid", outcome: result => ({ kind: "ok", value: result }),
	})).toThrow("Invalid world lifetime");
});
