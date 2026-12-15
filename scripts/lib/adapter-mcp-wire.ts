import { createMcpHandler, type McpServer } from "@modelcontextprotocol/server";

/** Real stateless MCP transport in memory, without sockets, daemons or worlds. */
export async function mcpExchange(server: () => McpServer, method: string, params: unknown = {}, signal?: AbortSignal) {
	const handler = createMcpHandler(server, { legacy: "stateless" });
	try {
		const response = await handler.fetch(new Request("http://localhost/mcp", { method: "POST", headers: { accept: "application/json, text/event-stream", "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), ...(signal ? { signal } : {}) }));
		const text = await response.text();
		const messages: Array<{ id?: number; result?: any; error?: { code: number; message: string }; method?: string }> = response.headers.get("content-type")?.includes("application/json") ? [JSON.parse(text)] : text.split("\n").filter(line => line.startsWith("data: ")).map(line => JSON.parse(line.slice(6)));
		const reply = messages.find(message => message.id === 1);
		return { reply, messages };
	} finally { await handler.close(); }
}

export async function mcpRequest(...args: Parameters<typeof mcpExchange>) {
	const { reply, messages } = await mcpExchange(...args);
	if (!reply) throw new Error("MCP response has no reply for request 1.");
	return { reply, messages };
}
