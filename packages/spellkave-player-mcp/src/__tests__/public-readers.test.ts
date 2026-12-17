import { expect, it } from "vitest";
import { publicReaders } from "@spellkave/world-client";
import { createAuthorFacingBoundTools } from "@spellkave/host/authoring";
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import { createSessionToolHandler, type PlayerToolResult } from "../daemon-handler.ts";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { createServer } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

// keep(K2): requires a loopback HTTP world and a separate CLI process to compare transports
it("returns the same public view through the package, CLI and MCP handler without game credentials", async () => {
	const home = mkdtempSync(join(tmpdir(), "public-views-"));
	const server = createServer((req, res) => {
		if (req.method !== "GET" || req.headers.authorization || req.headers.cookie) { res.writeHead(403).end(); return; }
		res.setHeader("Content-Type","application/json");
		if (req.url === "/v1/database/demo/route/public-readers") {
			res.end(JSON.stringify({version:1,readers:[{id:"sky",name:"Sky",graphs:["*"],states:[],clock:true,actors:false,ground_items:["garden/pebble"]}]}));
		} else if (req.url === "/v1/database/demo/route/public-readers?reader=sky") {
			res.end(JSON.stringify({version:1,reader:"sky",rows:{ground_items:[{entity_id:"9007199254740993",name:"Pebble",entity_def_id:"garden/pebble",place_node_id:"garden/path",quantity:"18446744073709551615"}],air_samples:[{nested:{value:"9007199254740993"}}],actors:[],entities:[],place_graphs:[],place_nodes:[],
				place_edges:[],actor_spatial_locations:[],object_state:[],world_time:[{id:"0",tick:"123",last_tick_at_micros:"1000"}]}}));
		} else res.writeHead(404).end();
	});
	try {
		await new Promise<void>(resolve => server.listen(0,"127.0.0.1",resolve));
		const address = server.address();
		if (!address || typeof address === "string") throw new Error("Missing test listener");
		const target = { url: "http://127.0.0.1:" + address.port, db: "demo" };
		const sdk = publicReaders(target);
		const tools = createAuthorFacingBoundTools({
			workspace: { readToml: () => null, writeToml: () => { throw new Error("no writes"); } },
			publicReaders: () => sdk,
		}, {host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal});
		const name = "spellkave_public_readers";
		const tool = tools.find(t => t.name === name)!;
		const handler = createSessionToolHandler({invoke: async (toolName, args) => {
			expect(toolName).toBe(name);
			const result = await tool.execute("public", args as never) as PlayerToolResult;
			return {id: 1, ok: true, result};
		}});
		for (const id of [undefined, "sky"]) {
			const expected = id ? await sdk.read(id) : { version: 1, readers: await sdk.discover() };
			const mcp = await handler(name, id ? {reader:id} : {});
			expect(mcp.structuredContent).toEqual(expected);
			const command = fileURLToPath(new URL("../../../spellkave-cli/bin/sk.js",import.meta.url));
			const { stdout } = await promisify(execFile)(process.execPath,[command,"--live","--format","json","public_readers",...(id?[id]:[])],
				{cwd:home,env:{PATH:process.env.PATH,HOME:home,SPELLKAVE_HOME:home,SPELLKAVE_URL:target.url,SPELLKAVE_DB:target.db}});
			expect(JSON.parse(stdout).details).toEqual(expected);
		}
	} finally {
		server.close();
		rmSync(home,{recursive:true,force:true});
	}
}, 30000);
