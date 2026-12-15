// Source and installed-package acceptance: no world, socket, account or credential.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { dirname, extname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { queryToolDef, projectExplorationManifest } from "@spellkave/author-tools";
import { bindTool } from "@spellkave/tool-contracts/runtime";
import { createLiveAuthorTarget } from "@spellkave/host/authoring";
import { runCli } from "@spellkave/cli";

const require = createRequire(import.meta.url);
const mcpEntry = require.resolve("@spellkave/player-mcp");
const privateModule = name => import(pathToFileURL(join(dirname(mcpEntry), name + extname(mcpEntry))).href);
const { createPlayerMcpServer } = await privateModule("tools");
const { createSessionToolHandler } = await privateModule("daemon-handler");
const workspace = { readToml: () => null, writeToml: () => { throw Error("read only"); } };

async function sharedRead(target, params, readsAsPublisher = false, exploration) {
	const bound = bindTool(queryToolDef, { context: { workspace, target, ...(exploration ? { exploration } : {}) }, capabilities: {} });
	const handler = createSessionToolHandler({ async invoke(_name, params) {
		return { id: 1, ok: true, result: await bound.execute("query", params) };
	} });
	const direct = await bound.execute("query", params);
	const records = [];
	const status = await runCli(["--workspace", process.cwd(), "--live", "--format", "jsonl", "query", "--json", JSON.stringify(params)],
		{ out: line => records.push(JSON.parse(line)), err: () => {} },
		async () => ({ target, ...(exploration ? { exploration } : {}), readsAsPublisher, connectedIdentity: "fixture", close() {} }),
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
assert.ok(["all", "availability", "owner", "publisher", "player", "tags"].includes(scenario));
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
	: ["owner", "publisher", "player"].includes(scenario) ? [scenario] : [];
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
		for (const params of [{}, { kind: "actors", fields: "preferred" }, { kind: "actors", id: "fixture/actor", refs: "none" },
			// The empty-scene guide's owner fallback: an empty scratch plus admitted live inventory.
			...(persona === "owner" ? [{ source: "live", kind: "actors", fields: "preferred" }] : [])]) {
			const details = await sharedRead(target, params, persona === "publisher");
			if (state === "incomplete" || state === "unmapped") {
				assert.equal(details.ok, false);
				assert.equal(details.reason, "reader_unavailable");
				assert.equal("actors" in details.read_coverage.row_counts, false);
				assert.equal("items" in details, false);
				assert.equal("found" in details, false);
				assert.equal(JSON.stringify(details).includes("Fixture actor"), false);
			} else {
				if (params.source === "live") {
					assert.equal(details.source, "workspace+live");
					assert.deepEqual(details.read_coverage.unavailable_kinds, []);
				}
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
if (scenario === "all" || scenario === "tags") {
	const marker = "demo.playable";
	const snapshot = await projectExplorationManifest({
		entities: [{ entity_key: "demo/hero", name: "Hero", bundle_id: "demo" }],
		actors: [{ entity_key: "demo/hero", name: "Hero", bundle_id: "demo" }],
		entity_tag: [{ entity_key: "demo/hero", tag: marker, bundle_id: "demo", source: "manifest" }],
	}, { source: "live", source_id: "tag-fixture", world: null, world_instance: null, connection_epoch: "fixture-v1" });
	const exploration = { snapshot: async () => snapshot };
	const target = createLiveAuthorTarget({ db: {} });
	for (const request of [{ operation: "summary", tags: [marker] },
		{ operation: "search", kind: "entities", tags: [marker] },
		{ operation: "search", kind: "actors", tags: [marker] },
		{ operation: "search", collection: "instances", tags: [marker] },
		{ operation: "search", tags: [marker] }]) {
		const details = await sharedRead(target, { explore: request }, false, exploration);
		const records = [];
		const flags = [...(request.kind ? ["--kind", request.kind] : []),
			...(request.collection ? ["--collection", request.collection] : []), "--tag", marker];
		const nativeStatus = await runCli(["--workspace", process.cwd(), "--live", "--format", "jsonl",
			"explore", request.operation, "--source", "live", ...flags],
			{ out: line => records.push(JSON.parse(line)), err: () => {} },
			async () => ({ target, exploration, readsAsPublisher: false, connectedIdentity: "fixture", close() {} }),
			undefined, { plugins: { entries: [], load: async () => { throw Error("no plugins"); } } });
		const native = records.at(-1);
		assert.equal(nativeStatus, details.ok === false ? 2 : 0);
		assert.equal(native.kind, "explore_result");
		for (const key of ["items", "summary", "source", "page", "completeness"])
			assert.deepEqual(native[key], details[key], `sk explore must retain ${key}`);
		assert.equal(details.completeness, "complete");
		if (request.operation === "summary") {
			assert.deepEqual(details.summary.find(row => row.collection === "instances").tag_counts, [{ tag: marker, count: 1 }]);
		} else if (request.kind || request.collection) {
			assert.deepEqual(details.items.map(row => row.ref), [{ kind: request.kind ?? "entities", id: "demo/hero", bundle: "demo" }]);
		} else assert.deepEqual(details.items, []);
	}
}
console.log(`Query read coverage and authored actor inventory (${scenario}): package, CLI and MCP parity passed offline`);
