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
			const operation = defineOperation({ world: "none", name: 'hello', description: 'Greet', parameters: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] }, async run({ name }, context) { context.progress?.({ message: "Working before completion" }); context.host.writeFile("operation-output", "Hello " + name); return { kind: 'ok', value: { greeting: 'Hello ' + name, backend: context.config['example.backend'], timeout: context.config['example.timeout-ms'] } }; } });
			export default definePlugin({ package: 'example-operation-plugin', configKeys: [{ name: 'example.backend', description: 'World backend', schema: { anyOf: [{ type: 'string', const: 'local' }, { type: 'string', const: 'pool' }] } }, { name: 'example.timeout-ms', description: 'Timeout in ms', schema: { type: 'integer', minimum: 1 } }], root: defineGroup({ name: 'example', description: 'Example', children: [operationVerb(operation, {})] }) });
		`);
		process.env.SPELLKAVE_PLUGIN_MANIFEST = manifest;
		const io = collect();
		const host = createMemoryOperationHost({ cwd: "/memory", env: { SPELLKAVE_HOME: dir } });
		let progressSeen = false;
		const code = await runCli(["--format", format, "example", "hello", "--name", "Ada"], {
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
