import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { Type } from "typebox";
import { expect, it } from "vitest";
import { serveDaemon, type InvokableTool } from "../../packages/spellkave-host/src/node/daemon.ts";
import { SessionDaemonClient } from "../../packages/spellkave-host/src/node/client.ts";
import { createPlayerMcpServer } from "../../packages/spellkave-player-mcp/src/tools.ts";
import { createSessionToolHandler } from "../../packages/spellkave-player-mcp/src/daemon-handler.ts";
import { mcpRequest } from "../lib/adapter-mcp-wire.ts";
import type { RosterOperation } from "../../packages/spellkave-tool-contracts/src/runtime/operation.ts";
import { bindRosterOperations } from "../../packages/spellkave-tool-contracts/src/runtime/operation-delivery.ts";
import { defineOperation, OperationError } from "../../packages/spellkave-tool-contracts/src/operation.ts";
import { createMemoryOperationHost } from "../../packages/spellkave-tool-contracts/src/operation-testing.ts";
import { getToolContract } from "../../packages/spellkave-tool-contracts/src/index.ts";

function deferred() { let resolve!: () => void; const promise = new Promise<void>(r => { resolve = r; }); return { promise, resolve }; }
const name = "spellkave_self_summary";
const result = { content: [{ type: "text" as const, text: "Saved" }], details: { saved: true } };
async function daemon(tools: readonly InvokableTool[]) {
	const root = mkdtempSync(join(tmpdir(), "sk-call-"));
	const socketPath = join(root, "session.sock");
	const handle = await serveDaemon({ socketPath, binding: { url: "offline", db: "fixture", identity: "synthetic", actorId: "1" }, tools });
	return { dispatcher: handle.dispatcher, client: new SessionDaemonClient({ socketPath, spawned: false }), async close() { await handle.close(); rmSync(root, { force: true, recursive: true }); } };
}

it("MCP progress travels through the daemon and native binder with increasing numbers and unchanged results", async () => {
	const operation = defineOperation({ name, description: "Progress", parameters: Type.Object({}), world: "none", async run(_params, ctx) {
		ctx.progress?.({ message: "First" }); ctx.progress?.({ message: "Second" });
		return { kind: "ok", value: result } as const;
	} });
	const roster: RosterOperation<typeof operation.parameters, typeof result, "none"> = { ...operation, roster: getToolContract(name),
		async run(params, ctx) { const outcome = await operation.run(params, ctx); if (outcome.kind !== "ok") throw new Error("Unexpected rejection"); return outcome; },
	};
	const tools = bindRosterOperations({ host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal }, () => [roster]);
	const f = await daemon(tools);
	try {
		const handler = createSessionToolHandler(f.client);
		for (const token of [undefined, "call-progress"]) {
			const { reply, messages } = await mcpRequest(() => createPlayerMcpServer(handler, undefined, [name]), "tools/call", { name, arguments: {}, ...(token ? { _meta: { progressToken: token } } : {}) });
			expect(reply.result).toEqual({ content: result.content, structuredContent: result.details });
			expect(messages.filter(m => m.method === "notifications/progress").map((m: any) => m.params)).toEqual(token ? [
				{ progressToken: token, progress: 1, message: "First" }, { progressToken: token, progress: 2, message: "Second" },
			] : []);
		}
	} finally { await f.close(); }
});

it("cancelling an MCP request stops cooperative background work, retains saved changes and serves the next call", async () => {
	const started = deferred(), stopped = deferred();
	let saved = 0, later = 0, calls = 0;
	const f = await daemon([{ name, parameters: Type.Object({}), async execute(_id, _params, options) {
		calls++;
		if (calls > 1) return result;
		saved++;
		started.resolve();
		const signal = options!.signal!;
		await new Promise<void>(resolve => { if (signal.aborted) resolve(); else signal.addEventListener("abort", () => resolve(), { once: true }); });
		stopped.resolve();
		if (signal.aborted) throw new OperationError("aborted", "Cancelled");
		later++;
		return result;
	} }]);
	const handler = createMcpHandler(() => createPlayerMcpServer(createSessionToolHandler(f.client), undefined, [name]), { legacy: "stateless" });
	try {
		const controller = new AbortController();
		const request = handler.fetch(new Request("http://localhost/mcp", { method: "POST", headers: { accept: "application/json, text/event-stream", "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: {} } }), signal: controller.signal })).then(async response => { await response.text(); }).catch(() => {});
		await started.promise;
		controller.abort();
		await stopped.promise;
		await request;
		expect({ saved, later }).toEqual({ saved: 1, later: 0 });
		expect(await f.client.status()).toMatchObject({ ok: true, result: { subscribed: true } });
		expect(await f.client.invoke(name, {})).toMatchObject({ ok: true, result });
		expect(calls).toBe(2);
	} finally { await handler.close(); await f.close(); }
});

it("cancels a queued call before its body while another invocation and the held session survive", async () => {
	const started = deferred(), release = deferred();
	let calls = 0;
	const f = await daemon([{ name, parameters: Type.Object({}), async execute() {
		calls++; if (calls === 1) { started.resolve(); await release.promise; } return result;
	} }]);
	try {
		const running = f.client.invoke(name, {});
		await started.promise;
		const controller = new AbortController();
		const queued = f.dispatcher.handle({ id: 77, op: "invoke", tool: name, args: {} }, { signal: controller.signal });
		controller.abort(new OperationError("aborted", "Cancelled"));
		release.resolve();
		expect(await queued).toMatchObject({ ok: false, error: { code: "tool_error" } });
		expect(await running).toMatchObject({ ok: true, result });
		expect(await f.client.invoke(name, {})).toMatchObject({ ok: true, result });
		expect(calls).toBe(2);
	} finally { release.resolve(); await f.close(); }
});

it("MCP cancellation notifications cancel only their target on a connected transport", async () => {
	const { InMemoryTransport } = await import("@modelcontextprotocol/server");
	const started = deferred(), stopped = deferred();
	let calls = 0;
	const f = await daemon([{ name, parameters: Type.Object({}), async execute(_id, _params, options) {
		if (++calls > 1) return result;
		started.resolve();
		const signal = options!.signal!;
		await new Promise<void>(resolve => signal.aborted ? resolve() : signal.addEventListener("abort", () => resolve(), { once: true }));
		stopped.resolve();
		throw new OperationError("aborted", "Cancelled");
	} }]);
	const server = createPlayerMcpServer(createSessionToolHandler(f.client), undefined, [name]);
	const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
	const replies = new Map<number, (message: any) => void>();
	clientTransport.onmessage = message => {
		if ("id" in message && typeof message.id === "number") replies.get(message.id)?.(message);
	};
	const request = (id: number, method: string, params: Record<string, unknown>) => new Promise<any>((resolve, reject) => {
		replies.set(id, resolve);
		void clientTransport.send({ jsonrpc: "2.0", id, method, params }).catch(reject);
	});
	try {
		await server.connect(serverTransport); await clientTransport.start();
		await request(0, "initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "offline", version: "1" } });
		const first = request(1, "tools/call", { name, arguments: {} });
		await started.promise;
		const other = request(2, "tools/call", { name, arguments: {} });
		await clientTransport.send({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: 1 } });
		await stopped.promise;
		expect((await other).result).toEqual({ content: result.content, structuredContent: result.details });
		// MCP cancellation need not produce a terminal reply to the cancelled caller.
		void first;
		expect(calls).toBe(2);
	} finally { await server.close(); await clientTransport.close(); await f.close(); }
});
