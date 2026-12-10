import { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import { runCli } from "../cli.ts";
import { collect } from "./helpers.ts";

it.each(["human", "jsonl", "toon"] as const)("loads an external operation plugin and streams progress to stderr in %s", async format => {
	const dir = mkdtempSync(join(tmpdir(), "sk-operation-plugin-"));
	const prior = process.env.SPELLKAVE_PLUGIN_MANIFEST;
	const priorHome = process.env.SPELLKAVE_HOME;
	try {
		const pluginDir = join(dir, "node_modules", "example-operation-plugin");
		mkdirSync(pluginDir, { recursive: true });
		// Model installed dependencies using local packages, with no registry or network.
		const scope = join(pluginDir, "node_modules", "@spellkave");
		mkdirSync(scope, { recursive: true });
		symlinkSync(fileURLToPath(new URL("../../../spellkave-cli-plugin", import.meta.url)), join(scope, "cli-plugin"));
		symlinkSync(fileURLToPath(new URL("../../../spellkave-tool-contracts", import.meta.url)), join(scope, "tool-contracts"));
		mkdirSync(join(dir, "config"));
		writeFileSync(join(dir, "config", "config.toml"), '[example]\nbackend = "pool"\ntimeout-ms = "250"\n');
		process.env.SPELLKAVE_HOME = dir;
		const manifest = join(dir, "package.json");
		writeFileSync(manifest, JSON.stringify({ sk: { plugins: [{ package: "example-operation-plugin", group: "example" }] } }));
		writeFileSync(join(pluginDir, "package.json"), JSON.stringify({ name: "example-operation-plugin", type: "module", exports: "./index.mjs" }));
		writeFileSync(join(pluginDir, "index.mjs"), `
			import { definePlugin, defineGroup, operationVerb } from '@spellkave/cli-plugin';
			import { defineOperation } from '@spellkave/tool-contracts/operation';
			export default definePlugin({ package: 'example-operation-plugin', configKeys: [{ name: 'example.backend', description: 'World backend', schema: { anyOf: [{ type: 'string', const: 'local' }, { type: 'string', const: 'pool' }] } }, { name: 'example.timeout-ms', description: 'Timeout in ms', schema: { type: 'integer', minimum: 1 } }], root: defineGroup({ name: 'example', description: 'Example', children: [operationVerb(defineOperation({ world: "none", name: 'hello', description: 'Greet', parameters: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] }, async run({ name }, context) { context.progress?.({ message: "Working before completion" }); context.host.writeFile("operation-output", "Hello " + name); return { kind: 'ok', value: { greeting: 'Hello ' + name, backend: context.config['example.backend'], timeout: context.config['example.timeout-ms'] } }; } }), { positionals: ["name"] })] }) });
		`);
		process.env.SPELLKAVE_PLUGIN_MANIFEST = manifest;
		const io = collect();
		const host = createMemoryOperationHost({ cwd: "/memory", env: { SPELLKAVE_HOME: dir } });
		let progressSeen = false;
		const listenerCount = process.listenerCount("SIGINT");
		const code = await runCli(["--format", format, "example", "hello", "Ada"], {
			...io.io, err(line) {
				if (line.includes("Working before completion")) {
					progressSeen = true;
					expect(io.out).toEqual([]);
				}
				io.io.err(line);
			},
		}, undefined, undefined, { host });
		expect(host.files.get("operation-output")).toBe("Hello Ada");
		expect(code, JSON.stringify(io)).toBe(0);
		expect(progressSeen).toBe(true);
		expect(process.listenerCount("SIGINT")).toBe(listenerCount);
		expect(io.out.join("\n")).not.toContain("Working before completion");
		if (format === "jsonl") expect(io.out.map(line => JSON.parse(line))).toEqual([{ kind: "operation_result", operation: "hello", outcome: { kind: "ok", value: { greeting: "Hello Ada", backend: { value: "pool", source: "global" }, timeout: { value: "250", source: "global" } } } }]);
	} finally {
		if (priorHome === undefined) delete process.env.SPELLKAVE_HOME;
		else process.env.SPELLKAVE_HOME = priorHome;
		if (prior === undefined) delete process.env.SPELLKAVE_PLUGIN_MANIFEST;
		else process.env.SPELLKAVE_PLUGIN_MANIFEST = prior;
		rmSync(dir, { recursive: true, force: true });
	}
});

it.each(["none", "per-call", "session"] as const)("installed %s plugin cancels, releases its lock and awaits cleanup", async world => {
	const dir = mkdtempSync(join(tmpdir(), "sk-connected-plugin-"));
	const prior = process.env.SPELLKAVE_PLUGIN_MANIFEST;
	try {
		const pluginDir = join(dir, "node_modules", "connected-plugin");
		const scope = join(pluginDir, "node_modules", "@spellkave");
		mkdirSync(scope, { recursive: true });
		for (const name of ["cli-plugin", "tool-contracts"]) {
			symlinkSync(fileURLToPath(new URL(`../../../spellkave-${name}`, import.meta.url)), join(scope, name));
		}
		const manifest = join(dir, "package.json");
		writeFileSync(manifest, JSON.stringify({ sk: { plugins: [{ package: "connected-plugin", group: "connected" }] } }));
		writeFileSync(join(pluginDir, "package.json"), JSON.stringify({ name: "connected-plugin", type: "module", exports: "./index.mjs" }));
		writeFileSync(join(pluginDir, "index.mjs"), `
			import { definePlugin, defineGroup, operationVerb } from '@spellkave/cli-plugin';
			import { defineOperation } from '@spellkave/tool-contracts/operation';
			const operation = defineOperation({ world: '${world}', name: 'hold', description: 'Hold', parameters: { type: 'object', properties: {} }, async run(_, ctx) {
				if (${world !== "none"} && ctx.world.client.marker !== 'grant') throw new Error('wrong client');
				ctx.host.writeFile('lock', 'owned', { exclusive: true });
				try { ctx.progress({ message: 'Holding' }); await ctx.host.run('hold', [], { signal: ctx.signal }); return { kind: 'ok', value: true }; }
				finally { ctx.host.remove('lock'); }
			} });
			const options = ${world === "none" ? "{}" : `{ acquire(_, ctx, signal) { ctx.host.writeFile('acquired', String(signal.aborted)); return { world: { kind: '${world}', connection: { url: 'memory', db: 'test', profile: undefined }, client: { marker: 'grant' } }, async close() { await ctx.host.run('close', [], { signal: new AbortController().signal }); ctx.host.writeFile('closed', 'once', { exclusive: true }); } }; } }`};
			export default definePlugin({ package: 'connected-plugin', root: defineGroup({ name: 'connected', description: 'Connected', children: [operationVerb(operation, options)] }) });
		`);
		process.env.SPELLKAVE_PLUGIN_MANIFEST = manifest;
		let started!: () => void, closeStarted!: () => void, finishClose!: () => void;
		const starting = new Promise<void>(resolve => { started = resolve; });
		const closing = new Promise<void>(resolve => { closeStarted = resolve; });
		const finish = new Promise<void>(resolve => { finishClose = resolve; });
		const host = createMemoryOperationHost({ effects: { run: async (command, _args, { signal }) => {
			if (command === "hold") {
				started(); await new Promise<void>(resolve => signal.addEventListener("abort", () => resolve(), { once: true }));
			} else { closeStarted(); await finish; }
			return { status: 0, stdout: "", stderr: "" };
		} } });
		const listeners = new Set<() => void>(), io = collect();
		const listenerCount = process.listenerCount("SIGINT");
		const running = runCli(["--format", "jsonl", "connected", "hold"], io.io, undefined, undefined, { host,
			invocation: { interrupts: { subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; } } } });
		await starting; expect(io.err.join("\n")).toContain("Holding"); expect(io.out).toEqual([]);
		expect(host.files.has("lock")).toBe(true);
		for (const interrupt of listeners) interrupt();
		if (world !== "none") {
			await closing; expect(host.files.has("lock")).toBe(false); expect(io.out).toEqual([]);
			expect(listeners.size).toBe(1); finishClose();
		}
		expect(await running).toBe(1); expect(host.files.has("lock")).toBe(false);
		if (world !== "none") { expect(host.files.get("acquired")).toBe("false"); expect(host.files.get("closed")).toBe("once"); }
		expect(listeners.size).toBe(0); expect(process.listenerCount("SIGINT")).toBe(listenerCount);
		expect(JSON.parse(io.out[0]!)).toMatchObject({ kind: "error", reason: "aborted" });
		const successHost = createMemoryOperationHost({ effects: { run: async () => ({ status: 0, stdout: "", stderr: "" }) } });
		const success = collect();
		expect(await runCli(["--format", "jsonl", "connected", "hold"], success.io, undefined, undefined, { host: successHost })).toBe(0);
		expect(JSON.parse(success.out[0]!)).toMatchObject({ kind: "operation_result", outcome: { kind: "ok", value: true } });
		expect(successHost.files.has("lock")).toBe(false);
		if (world !== "none") expect(successHost.files.get("closed")).toBe("once");
		expect(process.listenerCount("SIGINT")).toBe(listenerCount);
	} finally {
		if (prior === undefined) delete process.env.SPELLKAVE_PLUGIN_MANIFEST;
		else process.env.SPELLKAVE_PLUGIN_MANIFEST = prior;
		rmSync(dir, { recursive: true, force: true });
	}
});
