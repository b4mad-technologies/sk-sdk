// Copied into a disposable installed consumer. Only the identity-provider
// transport is real (loopback); world connections below are explicit doubles.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

const [mode, credential] = process.argv.slice(2);
const expected = () => JSON.parse(readFileSync(credential, "utf8")).access_token;
const ref = { kind: "file", path: credential };
if (mode.startsWith("sdk-")) {
	const entry = new URL(import.meta.resolve("@spellkave/world-client/node"));
	if (mode === "sdk-namespaced") entry.search = "?fixture-namespace=1";
	const sdk = await import(entry.href);
	const token = mode === "sdk-async" ? await sdk.resolveCredentialAsync(ref) : sdk.resolveCredential(ref);
	assert.ok(token === expected(), "SDK must return the installed rotated credential");
} else if (mode === "cli-profiles" || mode === "cli-world-list") {
	const { tsImport } = await import("tsx/esm/api");
	// Match bin/sk.js: tsImport namespaces transitive emitted JavaScript URLs.
	const { runCli } = await tsImport(import.meta.resolve("@spellkave/cli"), { parentURL: import.meta.url, tsconfig: false });
	const { createNodeWorldServices } = await import("@spellkave/host/node");
	const records = [];
	const io = { out: line => records.push(JSON.parse(line)), err: () => {} };
	let connected = 0;
	const connect = async resolved => {
		assert.ok(resolved.token === expected(), "query must use the shared rotated login credential");
		assert.equal(resolved.db, "garden");
		connected++;
		return { target: { kind: "live", lookup: () => [], resolveRef: () => false,
			applyBatch: async () => { throw Error("read-only fixture"); } },
			readsAsPublisher: false, connectedIdentity: "fixture", close() {} };
	};
	const query = async () => {
		const code = await runCli(["--format", "json", "--profile", "garden", "--live",
			"query", "--kind", "place_nodes", "--source", "live"], io, connect,
			undefined, { plugins: { entries: [], load: async () => { throw Error("no plugins"); } } });
		assert.equal(code, 0, "packaged live-query entry must succeed with the mock world");
		assert.equal(connected, 1);
	};
	const services = createNodeWorldServices({ env: process.env, exists: existsSync }, "default", async (connection, options) => {
		assert.ok(options.token === expected(), "world list must reuse the shared login credential");
		assert.equal(connection.db, "garden");
		return { session: { readsAsPublisher: false, readsAsWorldAdmin: true }, close() {} };
	});
	const list = async () => {
		records.length = 0;
		assert.equal(await runCli(["--format", "json", "world", "list", "--local"], io, undefined,
			undefined, { worldManagement: services, plugins: { entries: [], load: async () => { throw Error("no plugins"); } } }), 0);
		assert.ok(records[0].worlds.some(world => world.profile === "garden" && world.role === "owner"));
	};
	if (mode === "cli-world-list") { await list(); await query(); }
	else { await query(); await list(); }
} else if (mode.startsWith("mcp-")) {
	const { tsImport } = await import("tsx/esm/api");
	// The shipped local binary imports this private module; do not add an export.
	const require = createRequire(import.meta.url);
	const local = pathToFileURL(join(dirname(require.resolve("@spellkave/player-mcp")), "local.js"));
	const mcp = await tsImport(local.href, { parentURL: import.meta.url, tsconfig: false });
	const options = { profileName: "garden", worktreeRoot: process.cwd(), env: process.env };
	const binding = mode === "mcp-async" ? await mcp.resolveLocalPlayerBindingAsync(options) : mcp.resolveLocalPlayerBinding(options);
	assert.equal(binding.profileName, "garden");
	assert.equal(binding.binding.db, "garden");
	assert.ok(binding.token === expected(), "MCP must use the shared rotated login credential");
} else throw Error("Unknown offline fixture mode");
console.log(JSON.stringify({ ok: true, mode }));
