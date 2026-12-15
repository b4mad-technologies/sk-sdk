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

async function sharedRead(target, params, readsAsPublisher = false) {
	const bound = bindTool(queryToolDef, { context: { workspace, target }, capabilities: {} });
	const handler = createSessionToolHandler({ async invoke(_name, params) {
		return { id: 1, ok: true, result: await bound.execute("query", params) };
	} });
	const direct = await bound.execute("query", params);
	const records = [];
	const status = await runCli(["--workspace", process.cwd(), "--live", "--format", "jsonl", "query", "--json", JSON.stringify(params)],
		{ out: line => records.push(JSON.parse(line)), err: () => {} },
		async () => ({ target, readsAsPublisher, connectedIdentity: "fixture", close() {} }),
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
	return direct.details;
}

const scenario = process.argv[2] ?? "all";
assert.ok(["all", "availability", "owner", "publisher", "player"].includes(scenario));
if (scenario === "all" || scenario === "availability") {
	for (const owner of [true, false]) {
		const target = createLiveAuthorTarget({ db: {
			actor: { iter: () => [{ actorId: 7n, name: "Fixture actor" }] },
			place_node: { iter: () => [] },
		}, readsAsPublisher: () => false, readsAsWorldAdmin: () => owner });
		for (const params of [{}, { kind: "actors" }, { kind: "actors", id: "fixture/actor" },
			{ kind: "place_nodes" }, { kind: "place_nodes", id: "fixture/missing", refs: "none" }, { kind: "actors", source: "workspace" }]) {
			const direct = { details: await sharedRead(target, params) };
			if (params.source === "workspace") assert.deepEqual(direct.details.items, []);
			else if (params.kind === "place_nodes") {
				assert.deepEqual(direct.details.read_coverage, { scope: "caller", readable_kinds: ["place_nodes"], unavailable_kinds: [], row_counts: { place_nodes: 0 } });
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
}
const personas = scenario === "all" ? ["owner", "publisher", "player"]
	: scenario === "availability" ? [] : [scenario];
for (const persona of personas) {
	for (const state of ["empty", "populated", "incomplete", "unmapped"]) {
		const populated = state !== "empty";
		const db = {
			actor: { iter: () => populated ? [{ actorId: 7n, currentBody: 41n, name: "Fixture actor" }] : [] },
			entity: { iter: () => populated ? [{ entityId: 41n, kind: "player" }] : [] },
			manifest_authored_entity: { iter: () => populated && state !== "unmapped"
				? [{ entityId: 41n, manifestKey: "fixture:fixture/actor", bundleId: "fixture" }] : [] },
			manifest_authored_entity_coverage: { iter: () => [{ status: state === "incomplete" ? "incomplete" : "complete", projectionVersion: 1 }] },
		};
		const target = createLiveAuthorTarget({ db, readsAsPublisher: () => persona === "publisher", readsAsWorldAdmin: () => persona === "owner" });
		for (const params of [{}, { kind: "actors", fields: "preferred" }, { kind: "actors", id: "fixture/actor", refs: "none" }]) {
			const details = await sharedRead(target, params, persona === "publisher");
			if (state === "incomplete" || state === "unmapped") {
				assert.equal(details.ok, false);
				assert.equal(details.reason, "reader_unavailable");
				assert.equal("actors" in details.read_coverage.row_counts, false);
				assert.equal("items" in details, false);
				assert.equal("found" in details, false);
				assert.equal(JSON.stringify(details).includes("Fixture actor"), false);
			} else {
				assert.equal(details.read_coverage.row_counts.actors, populated ? 1 : 0);
				assert.ok(details.read_coverage.readable_kinds.includes("actors"));
				if (params.id) {
					assert.equal(details.found, populated);
					if (populated) assert.deepEqual([details.source, details.row.actor_id, details.row.current_body], ["live", "7", "41"]);
				} else if (params.kind) {
					assert.deepEqual(details.items, populated ? [{ id: "fixture/actor", bundle_id: "fixture", name: "Fixture actor", actor_id: "7", current_body: "41" }] : []);
				}
			}
		}
	}
}
console.log(`Query read coverage and authored actor inventory (${scenario}): package, CLI and MCP parity passed offline`);
