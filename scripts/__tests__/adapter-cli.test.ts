import { defineGroup, definePlugin, operationVerb } from "../../packages/spellkave-cli-plugin/src/index.ts";
import { adapterConformance, context } from "../lib/adapter-conformance-fixtures.ts";
import { runCli } from "../../packages/spellkave-cli/src/cli.ts";
import { collect } from "../../packages/spellkave-cli/src/__tests__/helpers.ts";

adapterConformance("CLI command tree", {
	async call(operation, params, options = {}) {
		let acquired = 0, closed = 0;
		const verb = operationVerb(operation, (operation.world === "none" ? {} : { acquire() {
			acquired++;
			return { world: { kind: operation.world, connection: { url: "memory", db: "test", profile: undefined }, client: {} }, async close() { await Promise.resolve(); closed++; } };
		} }) as never);
		const plugin = definePlugin({ package: "@example/conformance", root: defineGroup({ name: "conformance", description: "Conformance", children: [defineGroup({ name: "nested", description: "Nested", children: [verb] })] }) });
		const io = collect();
		const code = await runCli(["--format", "json", "conformance", "nested", "probe", ...(options.argv ?? ["--json", JSON.stringify(params)])], io.io, undefined, undefined, {
			plugins: { entries: [{ package: plugin.package, group: plugin.root.name }], load: async () => plugin },
			host: context().host, invocation: { ...(options.signal ? { signal: options.signal } : {}), ...(options.progress ? { progress: options.progress } : {}) },
		});
		expect(closed).toBe(acquired);
		const record = io.out.map(line => JSON.parse(line)).at(-1);
		if (code === 0) return { status: "ok", value: record.outcome.value };
		if (code === 2) {
			expect(record).toMatchObject({ kind: "operation_result", operation: operation.name, outcome: { kind: "rejected", code: "rejected", message: "Not permitted" } });
			return { status: "rejected" };
		}
		expect(code).toBe(1);
		expect(record).toMatchObject({ kind: "error", scope: expect.stringMatching(/^(usage|infra)$/) });
		if (record.reason) expect(record).toMatchObject({ scope: record.reason === "configuration" ? "usage" : "infra", reason: expect.stringMatching(/^(connection|aborted)$/), message: expect.stringMatching(/Offline|Cancelled|aborted/i) });
		return { status: "error", error: record };
	},
});

import { Type } from "typebox";
import { expect, it } from "vitest";
import type { SkNode } from "../../packages/spellkave-cli-plugin/src/index.ts";
import { defineOperation } from "../../packages/spellkave-tool-contracts/src/operation.ts";
import { assertCliSurfaces, type CliSurface } from "../lib/adapter-surface-gate.ts";

function surfaces(node: SkNode, path: readonly string[] = []): CliSurface[] {
	const next = [...path, node.name];
	return node.kind === "group" ? node.children.flatMap(child => surfaces(child, next)) : [{ path: next, operation: node.operation, parameters: node.parameters, positionals: node.positionals }];
}
const parameters = Type.Object({ first: Type.String(), second: Type.String() });
const canonical = defineOperation({ name: "probe", description: "Probe", world: "none", parameters, async run(params) { return { kind: "ok", value: params }; } });
const registry: CliSurface[] = [{ path: ["fixture", "nested", "probe"], operation: canonical, parameters, positionals: ["first", "second"] }];
const tree = (node: SkNode) => defineGroup({ name: "fixture", description: "Fixture", children: [defineGroup({ name: "nested", description: "Nested", children: [node] })] });
async function execute(root: ReturnType<typeof tree>, path = ["fixture", "nested", "probe"]) {
	const io = collect(), plugin = definePlugin({ package: "@example/gate", root });
	const status = await runCli(["--format", "json", ...path, "A", "B"], io.io, undefined, undefined, { plugins: { entries: [{ package: plugin.package, group: root.name }], load: async () => plugin }, host: context().host });
	return { status, records: io.out.map(line => JSON.parse(line)) };
}
it("runs the registered CLI operation and verifies its full tree and positional order", async () => {
	const root = tree(operationVerb(canonical, { positionals: ["first", "second"] }));
	assertCliSurfaces(surfaces(root), registry);
	expect(await execute(root)).toMatchObject({ status: 0, records: [{ outcome: { value: { first: "A", second: "B" } } }] });
});
it("fails the gate for executable handwritten CLI command and same-name handler bypasses", async () => {
	for (const name of ["unregistered", "probe"]) {
		// Deliberately hand-written descriptor: it is accepted by the current
		// public CLI but did not originate in the independent operation registry.
		const handwritten = { kind: "verb" as const, name, description: "Bypass", parameters, positionals: ["first", "second"], operation: { ...canonical, name, async run() { return { kind: "ok" as const, value: "handwritten" }; } } };
		const root = tree(handwritten);
		expect(await execute(root, ["fixture", "nested", name])).toMatchObject({ status: 0, records: [{ outcome: { value: "handwritten" } }] });
		expect(() => assertCliSurfaces(surfaces(root), registry)).toThrow(name === "probe" ? "bypasses operation registry" : "Unregistered");
	}
});
it("fails on executable positional-order drift and a moved command tree", async () => {
	const reversed = tree(operationVerb(canonical, { positionals: ["second", "first"] }));
	expect(await execute(reversed)).toMatchObject({ status: 0, records: [{ outcome: { value: { first: "B", second: "A" } } }] });
	expect(() => assertCliSurfaces(surfaces(reversed), registry)).toThrow("positional order drift");
	const moved = { ...reversed, name: "moved" };
	expect(() => assertCliSurfaces(surfaces(moved), registry)).toThrow("Unregistered");
});
