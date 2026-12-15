import { readFileSync } from "node:fs";
import { Type } from "typebox";
import { expect, it } from "vitest";
import { TOOL_CONTRACTS, toolContractsForRole, getToolContract } from "../../packages/spellkave-tool-contracts/src/index.ts";
import { createAuthorFacingOperations } from "../../packages/spellkave-author-tools/src/operations.ts";
import { createPlayerFacingOperations, createDmExtensionOperations, createPlayerToolState, paceTimeToolDefinition, type SpellkaveToolContext } from "../../packages/spellkave-play-tools/src/index.ts";
import { actingContextToolDef } from "../../packages/spellkave-host/src/acting-context.ts";
import { snapshotDbFromRows } from "../../packages/spellkave-world-client/src/testing.ts";
import { runCli } from "../../packages/spellkave-cli/src/cli.ts";
import { collect } from "../../packages/spellkave-cli/src/__tests__/helpers.ts";
import { schemaCases } from "../lib/adapter-conformance-fixtures.ts";
import { cliMetadata } from "../lib/adapter-cli-metadata.ts";

it("covers the full operation registry, including DM and authority-only tools", () => {
	const port: SpellkaveToolContext = { db: () => snapshotDbFromRows({}), act: { actorId: "1" } };
	const options = { state: createPlayerToolState(port), toolCallId: () => "coverage" };
	const author = createAuthorFacingOperations({ world: "none", context() { throw new Error("must not execute"); }, toolCallId: () => "coverage" });
	const operations = [...author, ...createPlayerFacingOperations(port, options), ...createDmExtensionOperations(port, options)];
	const descriptors = [...operations.map(operation => operation.roster), paceTimeToolDefinition, actingContextToolDef];
	expect([...descriptors.map(tool => tool.name)].sort()).toEqual([...TOOL_CONTRACTS.map(tool => tool.name)].sort());
	for (const descriptor of descriptors) {
		const canonical = getToolContract(descriptor.name);
		const expected = structuredClone(canonical.parameters) as { properties?: Record<string, unknown> };
		// The default held role lacks impersonation: one generic capability
		// projection hides steering fields on every applicable act schema.
		if (!descriptor.roles.includes("AUTHOR") && expected.properties?.as_body_id) { delete expected.properties.as_body_id; delete expected.properties.control_token; }
		expect(descriptor.parameters, descriptor.name).toEqual(expected);
		expect(descriptor.cli).toEqual(canonical.cli);
		expect(descriptor.roles).toEqual(canonical.roles);
	}
});
it("pins each operation's CLI command tree, positional order and intentional role differences", () => {
	const expected = JSON.parse(readFileSync(new URL("../adapter-cli-metadata.json", import.meta.url), "utf8"));
	expect(cliMetadata()).toEqual(expected);
	for (const entry of expected) {
		const schema = getToolContract(entry.name).parameters as { properties?: object };
		expect(new Set(entry.positionals).size).toBe(entry.positionals.length);
		for (const positional of entry.positionals) expect(Object.hasOwn(schema.properties ?? {}, positional), entry.name).toBe(true);
	}
});
it("lists precisely the default AUTHOR/PLAYER CLI roster with every schema-derived flag", async () => {
	const io = collect();
	expect(await runCli(["--no-target", "--format", "json", "list"], io.io, undefined, undefined, { plugins: { entries: [], async load() { throw new Error("no plugins"); } } })).toBe(0);
	const actual = JSON.parse(io.out[0]!).tools;
	const defaults = [...toolContractsForRole("AUTHOR"), ...toolContractsForRole("PLAYER")];
	expect(actual.map((tool: { name: string }) => tool.name).sort()).toEqual(defaults.map(tool => tool.name).sort());
	for (const tool of actual) {
		const schema = getToolContract(tool.name).parameters as { properties?: object; required?: string[] };
		expect(tool.flags.map((flag: { flag: string }) => flag.flag)).toEqual(Object.keys(schema.properties ?? {}).map(name => `--${name.replaceAll("_", "-")}`));
		expect(tool.flags.filter((flag: { required: boolean }) => flag.required).map((flag: { flag: string }) => flag.flag).sort()).toEqual((schema.required ?? []).map(name => `--${name.replaceAll("_", "-")}`).sort());
	}
});
function shapes(schema: unknown, found = new Set<string>()): Set<string> {
	if (!schema || typeof schema !== "object") return found;
	const s = schema as Record<string, any>;
	found.add(s.type ?? (s.anyOf ? "union" : "unknown"));
	if (s.type === "object" && s.properties && Object.keys(s.properties).some(name => !s.required?.includes(name))) found.add("optional");
	if (s.patternProperties) { found.add("record"); for (const child of Object.values(s.patternProperties)) shapes(child, found); }
	if (s.properties) for (const child of Object.values(s.properties)) shapes(child, found);
	if (s.anyOf) for (const child of s.anyOf) shapes(child, found);
	if (s.items) for (const child of Array.isArray(s.items) ? s.items : [s.items]) shapes(child, found);
	if ("const" in s) found.add("literal");
	return found;
}
it("requires shared conformance fixtures for every schema shape used by the registry", () => {
	const covered = new Set(schemaCases.flatMap(shape => [...shapes(Type.Object(shape.properties))]));
	for (const operation of TOOL_CONTRACTS) for (const shape of shapes(operation.parameters)) expect(covered.has(shape), `${operation.name}: ${shape}`).toBe(true);
});
