// Source and installed-package acceptance: no world, socket, account or credential.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { dirname, extname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { queryToolDef } from "@spellkave/author-tools";
import { bindTool } from "@spellkave/tool-contracts/runtime";
import { createLiveAuthorTarget } from "@spellkave/host/authoring";
import { runCli } from "@spellkave/cli";

const require = createRequire(import.meta.url);
const mcpEntry = require.resolve("@spellkave/player-mcp");
const privateModule = name => import(pathToFileURL(join(dirname(mcpEntry), name + extname(mcpEntry))).href);
const { createPlayerMcpServer } = await privateModule("tools");
const { createSessionToolHandler } = await privateModule("daemon-handler");
const workspace = { readToml: () => null, writeToml: () => { throw Error("read only"); } };

for (const owner of [true, false]) {
	const target = createLiveAuthorTarget({ db: {
		actor: { iter: () => [{ actorId: 7n, name: "Fixture actor" }] },
		place_node: { iter: () => [] },
	}, readsAsPublisher: () => false, readsAsWorldAdmin: () => owner });
	const bound = bindTool(queryToolDef, { context: { workspace, target }, capabilities: {} });
	const handler = createSessionToolHandler({ async invoke(_name, params) {
		return { id: 1, ok: true, result: await bound.execute("query", params) };
	} });
	for (const params of [{}, { kind: "actors" }, { kind: "actors", id: "fixture/actor" },
		{ kind: "place_nodes" }, { kind: "place_nodes", id: "fixture/missing", refs: "none" }, { kind: "actors", source: "workspace" }]) {
		const direct = await bound.execute("query", params);
		const records = [];
		const status = await runCli(["--workspace", process.cwd(), "--live", "--format", "jsonl", "query", "--json", JSON.stringify(params)],
			{ out: line => records.push(JSON.parse(line)), err: () => {} },
			async () => ({ target, readsAsPublisher: false, connectedIdentity: "fixture", close() {} }),
			undefined, { plugins: { entries: [], load: async () => { throw Error("no plugins"); } } });
		assert.deepEqual(records.at(-1)?.details, direct.details, "CLI must retain query coverage");
		assert.equal(status, direct.details.ok === false ? 2 : 0);
		const mcp = createMcpHandler(() => createPlayerMcpServer(handler, undefined, ["spellkave_query"]), { legacy: "stateless" });
		try {
			const response = await mcp.fetch(new Request("http://localhost/mcp", { method: "POST",
				headers: { accept: "application/json, text/event-stream", "content-type": "application/json" },
				body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "spellkave_query", arguments: params } }) }));
			const text = await response.text();
			const messages = response.headers.get("content-type")?.includes("application/json") ? [JSON.parse(text)]
				: text.split("\n").filter(line => line.startsWith("data: ")).map(line => JSON.parse(line.slice(6)));
			const reply = messages.find(message => message.id === 1);
			assert.deepEqual(reply?.result?.structuredContent, direct.details, "MCP must retain query coverage");
			assert.equal(reply.result.isError === true, direct.details.ok === false);
		} finally { await mcp.close(); }
		if (params.source === "workspace") assert.deepEqual(direct.details.items, []);
		else if (params.kind === "place_nodes") {
			assert.deepEqual(direct.details.read_coverage, { scope: "caller", readable_kinds: ["place_nodes"], unavailable_kinds: [] });
			if (params.id) assert.equal(direct.details.found, false);
			else assert.deepEqual(direct.details.items, []);
		} else {
			assert.equal(direct.details.ok, false);
			assert.equal(direct.details.reason, "reader_unavailable");
			assert.ok(direct.details.read_coverage.unavailable_kinds.includes("actors"));
			assert.equal("items" in direct.details, false);
			assert.equal("found" in direct.details, false);
		}
	}
}
console.log("Query read coverage: package, CLI and MCP owner/restricted parity passed offline");
