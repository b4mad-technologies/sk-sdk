import { expect, it, vi } from "vitest";
import { getToolContract } from "../index.ts";
import type { OperationContext, OperationWorldNeed } from "../operation.ts";
import { createMemoryOperationHost } from "../operation-testing.ts";
import { bindRosterOperations, defineTool, operationFromTool, projectRosterResult } from "../runtime/index.ts";

function fixture<W extends OperationWorldNeed>(world: W, result: { content: { type: "text"; text: string }[]; details: Record<string, unknown>; terminate?: boolean }, signal = new AbortController().signal) {
	const client = { close: vi.fn() }, host = createMemoryOperationHost();
	const invocation = { host, config: {}, signal, ...(world === "none" ? {} : { world: {
		kind: world, connection: { url: "offline", db: "fixture", profile: undefined }, client,
	} }) } as unknown as OperationContext<W, typeof client>;
	const name = world === "session" ? "spellkave_self_summary" : "spellkave_docs";
	const run = vi.fn(async (_client: typeof client, _params: unknown, _id: string) => result);
	const definition = defineTool({ contract: name, schema: getToolContract(name).parameters, run });
	const ports = vi.fn((ctx: OperationContext<W, typeof client>) => {
		expect(ctx.host).toBe(host); expect(ctx.config).toBe(invocation.config);
		return { context: client, capabilities: {} };
	});
	const tool = bindRosterOperations(invocation, toolCallId => [operationFromTool(definition, {
		world, ports, toolCallId, outcome: projectRosterResult,
	})])[0]!;
	return { tool, client, ports, run };
}

it.each(["none", "per-call", "session"] as const)("keeps complete ok/rejected/usage envelopes for %s without owning the client", async world => {
	for (const details of [{ ok: true }, { ok: false, code: "rejected" }, { ok: false, code: "usage", message: "Repair the arguments" }]) {
		const result = { content: [{ type: "text" as const, text: "Complete original answer" }], details, terminate: true };
		const h = fixture(world, result);
		expect(await h.tool.execute("first", {})).toBe(result);
		expect(await h.tool.execute("second", {})).toBe(result);
		expect(h.run.mock.calls.map(call => call[2])).toEqual(["first", "second"]);
		expect(h.client.close).not.toHaveBeenCalled();
	}
});

it.each(["none", "per-call", "session"] as const)("checks cancellation before resolving %s ports", async world => {
	const h = fixture(world, { content: [], details: { ok: true } }, AbortSignal.abort());
	await expect(h.tool.execute("aborted", {})).rejects.toMatchObject({ reason: "aborted" });
	expect(h.ports).not.toHaveBeenCalled(); expect(h.run).not.toHaveBeenCalled(); expect(h.client.close).not.toHaveBeenCalled();
});
