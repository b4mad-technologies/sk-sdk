import assert from "node:assert/strict";
import { test } from "node:test";
import ts from "typescript";
import { fileURLToPath } from "node:url";
import { programSdkViolations } from "../mcp-connect-seam";

function check(text: string) {
	const sdk = "/virtual/spellkave-world-client/src/connection.ts", mcp = "/virtual/mcp/main.ts", facade = "/virtual/facade.ts";
	const files: Record<string, string> = {
		[sdk]: "export function connect(): Promise<void> { return Promise.resolve(); } export function readSeats() { return []; } export function resolveCliPaths() { return {}; } export interface PersonaProfile {}",
		[mcp]: text,
		[facade]: 'export { connect as hidden } from "@spellkave/world-client";',
	};
	const host = ts.createCompilerHost({});
	const original = host.getSourceFile.bind(host);
	host.getSourceFile = (name, language, ...rest) => files[name] === undefined ? original(name, language, ...rest) : ts.createSourceFile(name, files[name]!, language, true);
	host.resolveModuleNames = (names) => names.map((name) => ({ resolvedFileName: name === "./facade" ? facade : sdk }));
	return programSdkViolations(ts.createProgram([mcp, sdk, facade], { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext }, host), "/virtual/mcp");
}
for (const source of [
	'import { connect } from "@spellkave/world-client";',
	'import { connect as renamed } from "@spellkave/world-client"; const forwarded = renamed; forwarded();',
	'import * as sdk from "@spellkave/world-client"; sdk.connect();',
	'import * as sdk from "@spellkave/world-client"; sdk["connect"]();',
	'const { connect: renamed } = await import("@spellkave/world-client"); renamed();',
	'const sdk = require("@spellkave/world-client"); sdk.connect();',
	'export { connect as forwarded } from "@spellkave/world-client";',
	'import * as facade from "./facade"; facade.hidden();',
	'const { hidden } = await import("./facade"); hidden();',
	'export * from "@spellkave/world-client";',
	'import { readSeats } from "@spellkave/world-client";',
	'import type { connect } from "@spellkave/world-client";',
	'type Hidden = typeof import("@spellkave/world-client").connect;',
	'import { invokeLiveReducer as resolveCliPaths } from "@spellkave/world-client";',
	'import { connect } from "@spellkave/world-client/readers";',
	'import { connect } from "@spellkave/world-client/profiles";',
	'const sdk = require("@spellkave/world-client/node");',
	'import sdk from "@spellkave/world-client";',
	'import sdk = require("@spellkave/world-client");',
	'import { hidden } from "./facade";',

	'export * as sdk from "@spellkave/world-client";',
]) test(`rejects runtime SDK capability: ${source}`, () => assert.notEqual(check(source).length, 0));
for (const source of [
	'import type { PersonaProfile } from "@spellkave/world-client";',
	'import { worldIdentityFromAccessToken, sameWorldIdentity, WorldIdentityError, type WorldIdentity } from "@spellkave/world-client/profiles";',
	'import { resolveCliPaths } from "@spellkave/world-client/node"; resolveCliPaths();',
	'import { resolveCliPaths as paths } from "@spellkave/world-client/node"; paths();',
	'type Profile = import("@spellkave/world-client").PersonaProfile;',

	'const server = { connect(_transport: unknown) {} }; server.connect({});',
]) test(`allows profile/path/server transport: ${source}`, () => assert.deepEqual(check(source), []));

// Resolve the real workspace SDK too: the declaration-path check must not silently miss it.
test("rejects connect through actual workspace package resolution", () => {
	const root = fileURLToPath(new URL("../../packages/spellkave-player-mcp/src", import.meta.url));
	const file = root + "/__connect_guard_probe.ts";
	const host = ts.createCompilerHost({});
	const original = host.getSourceFile.bind(host);
	host.getSourceFile = (name, language, ...rest) => name === file
		? ts.createSourceFile(name, 'import { connect as renamed } from "@spellkave/world-client"; const forwarded = renamed;', language, true)
		: original(name, language, ...rest);
	const program = ts.createProgram([file], { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler }, host);
	assert.notEqual(programSdkViolations(program, root).length, 0);
});

test("excludes test sources from the program production rule", () => {
	const host = ts.createCompilerHost({});
	const file = "/virtual/mcp/__tests__/fixture.test.ts";
	const original = host.getSourceFile.bind(host);
	host.getSourceFile = (name, language, ...rest) => name === file
	 ? ts.createSourceFile(name, 'import { connect } from "@spellkave/world-client";', language, true)
	 : original(name, language, ...rest);
	assert.deepEqual(programSdkViolations(ts.createProgram([file], {}, host), "/virtual/mcp"), []);
});
