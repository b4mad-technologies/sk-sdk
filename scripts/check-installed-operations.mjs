import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Independent installed consumer: no workspace imports, world, socket listener or registry server. */
export function checkInstalledOperations(consumer, bin, options) {
	const directory = join(consumer, "operation-plugin"); mkdirSync(directory);
	writeFileSync(join(directory, "package.json"), '{"name":"@example/operation-proof","type":"module","main":"index.js"}');
	writeFileSync(join(directory, "index.js"), `
import { defineGroup, definePlugin, operationVerb } from "@spellkave/cli-plugin";
import { defineOperation, OperationError } from "@spellkave/tool-contracts/operation";
import { Type } from "typebox";
const make = name => defineOperation({ world: "none", name, description: "Installed operation proof",
  parameters: Type.Object({ mode: Type.String() }), rejections: ["refused"],
  async run({ mode }, ctx) {
    ctx.host.writeFile("operation-ran", "yes"); ctx.progress?.({ message: "installed-progress" });
    if (mode === "error") throw new OperationError("configuration", "Supplied configuration failure");
    if (mode === "refusal") return { kind: "rejected", code: "refused", message: "Supplied refusal" };
    return { kind: "ok", value: { complete: true }, ...(mode === "finding" ? { findings: [{ code: "changed", message: "Supplied finding" }] } : {}) };
  } });
const render = (outcome, { out }) => out.record({ kind: "installed_operation", outcome });
export default definePlugin({ package: "./operation-plugin", root: defineGroup({ name: "installed-operation", description: "Installed proof",
  children: [operationVerb(make("run"), { failOnFindings: true, render }), operationVerb(make("advisory"), { render })] }) });
`);
	const path = join(consumer, "package.json"), manifest = JSON.parse(readFileSync(path, "utf8"));
	writeFileSync(path, JSON.stringify({ ...manifest, sk: { plugins: [...(manifest.sk?.plugins ?? []), { package: "./operation-plugin", group: "installed-operation" }] } }));
	const help = spawnSync(bin, ["installed-operation", "run", "--help"], options);
	assert.equal(help.status, 0, help.stderr); assert.match(help.stdout, /Installed operation proof/);
	assert.equal(existsSync(join(consumer, "operation-ran")), false, "help executed its target operation");
	for (const [verb, mode, exit] of [["run", "ok", 0], ["run", "error", 1], ["run", "refusal", 2], ["run", "finding", 3], ["advisory", "finding", 0]]) {
		const result = spawnSync(bin, ["--format", "jsonl", "installed-operation", verb, "--mode", mode], options);
		assert.equal(result.status, exit, `${verb}/${mode}: ${result.stderr}\n${result.stdout}`);
		assert.match(result.stderr, /installed-progress/); assert.doesNotMatch(result.stdout, /installed-progress/);
		const record = JSON.parse(result.stdout); assert.equal(record.kind, mode === "error" ? "error" : "installed_operation");
	}
	const list = spawnSync(bin, ["--format", "jsonl", "tools"], options);
	assert.equal(list.status, 0, list.stderr); assert.equal(JSON.parse(list.stdout).kind, "tool_list");
	console.log("@spellkave/cli: packed independent operations, help, metadata, stderr progress and exits 0/1/2/3/advisory passed");
}

// Local offline-only proof; npm's cache supplies non-SDK dependencies, all SDK packages are tarballs.
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	const artifacts = resolve(process.argv[2] ?? "");
	if (!process.argv[2]) throw new Error("Usage: node scripts/check-installed-operations.mjs ARTIFACT_DIRECTORY");
	const consumer = mkdtempSync(join(tmpdir(), "sk-installed-operations-"));
	try {
		writeFileSync(join(consumer, "package.json"), '{"private":true,"type":"module"}');
		execFileSync("npm", ["install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund", ...readdirSync(artifacts).filter(name => name.endsWith(".tgz")).map(name => join(artifacts, name))], { cwd: consumer, stdio: "inherit" });
		checkInstalledOperations(consumer, join(consumer, "node_modules/.bin/sk"), { cwd: consumer, encoding: "utf8", timeout: 30000,
			env: { ...process.env, SPELLKAVE_HOME: join(consumer, "home"), SPELLKAVE_PLUGIN_MANIFEST: join(consumer, "package.json"), SPELLKAVE_AUTHOR_LOCAL_TARGET: "", SPELLKAVE_AUTHOR_BUNDLE: "" } });
	} finally { rmSync(consumer, { recursive: true, force: true }); }
}
