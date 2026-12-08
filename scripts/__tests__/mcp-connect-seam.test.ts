import assert from "node:assert/strict";
import { test } from "node:test";
import ts from "typescript";
import { fileURLToPath } from "node:url";
import { mcpConnectViolations } from "../mcp-connect-seam";

function check(text: string) {
	const sdk = "/virtual/spellkave-sdk/src/connection.ts", mcp = "/virtual/mcp/main.ts", facade = "/virtual/facade.ts";
	const files: Record<string, string> = {
		[sdk]: "export function connect(): Promise<void> { return Promise.resolve(); } export function readSeats() { return []; }",
		[mcp]: text,
		[facade]: 'export { connect as hidden } from "@spellkave/sdk";',
	};
	const host = ts.createCompilerHost({});
	const original = host.getSourceFile.bind(host);
	host.getSourceFile = (name, language, ...rest) => files[name] === undefined ? original(name, language, ...rest) : ts.createSourceFile(name, files[name]!, language, true);
	host.resolveModuleNames = (names) => names.map((name) => ({ resolvedFileName: name === "./facade" ? facade : sdk }));
	return mcpConnectViolations(ts.createProgram([mcp, sdk, facade], { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext }, host), "/virtual/mcp");
}
for (const source of [
	'import { connect } from "@spellkave/sdk";',
	'import { connect as renamed } from "@spellkave/sdk"; const forwarded = renamed; forwarded();',
	'import * as sdk from "@spellkave/sdk"; sdk.connect();',
	'import * as sdk from "@spellkave/sdk"; sdk["connect"]();',
	'const { connect: renamed } = await import("@spellkave/sdk"); renamed();',
	'const sdk = require("@spellkave/sdk"); sdk.connect();',
	'export { connect as forwarded } from "@spellkave/sdk";',
	'import * as facade from "./facade"; facade.hidden();',
	'const { hidden } = await import("./facade"); hidden();',
	'export * from "@spellkave/sdk";',
	'export * as sdk from "@spellkave/sdk";',
]) test(`rejects runtime SDK capability: ${source}`, () => assert.notEqual(check(source).length, 0));
for (const source of [
	'import type { connect } from "@spellkave/sdk"; type Factory = typeof connect;',
	'import { type connect, readSeats } from "@spellkave/sdk"; readSeats();',
	'import { readSeats } from "@spellkave/sdk"; const reader = readSeats; reader();',
	'import type { connect } from "@spellkave/sdk"; const fake: typeof connect = async () => {}; fake();',
	'const server = { connect(_transport: unknown) {} }; server.connect({});',
]) test(`allows readers/types/server transport: ${source}`, () => assert.deepEqual(check(source), []));

// Resolve the real workspace SDK too: the declaration-path check must not silently miss it.
test("rejects connect through actual workspace package resolution", () => {
	const root = fileURLToPath(new URL("../../packages/spellkave-mcp/src", import.meta.url));
	const file = root + "/__connect_guard_probe.ts";
	const host = ts.createCompilerHost({});
	const original = host.getSourceFile.bind(host);
	host.getSourceFile = (name, language, ...rest) => name === file
		? ts.createSourceFile(name, 'import { connect as renamed } from "@spellkave/sdk"; const forwarded = renamed;', language, true)
		: original(name, language, ...rest);
	const program = ts.createProgram([file], { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler }, host);
	assert.notEqual(mcpConnectViolations(program, root).length, 0);
});
