import { expect, it } from "vitest";
import { operationFromTool, projectRosterResult, type ToolDefinition, type NodeToolCapabilities } from "@spellkave/tool-contracts/runtime";
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import type { OperationContext } from "@spellkave/tool-contracts/operation";
import { DOCS_PARAMS } from "@spellkave/tool-contracts/schemas";
import { authorFacingToolDefinitions, type AuthorToolContext, type AuthorToolResult, type DocsResult } from "../authoring.ts";

it("adapts author docs against a local target", async () => {
	const world = "none";
	const definition = authorFacingToolDefinitions.find(tool => tool.name === "spellkave_docs") as ToolDefinition<AuthorToolContext, typeof DOCS_PARAMS, AuthorToolResult<DocsResult>, NodeToolCapabilities>;
	const context: OperationContext<typeof world> = {
		signal: new AbortController().signal, config: {},
		host: createMemoryOperationHost(),

	};
	const operation = operationFromTool(definition, {
		world, ports: () => ({ context: { workspace: { readToml: () => null, writeToml: () => { throw new Error("offline docs never write"); } } }, capabilities: {} }),
		toolCallId: () => "operation-docs", outcome: result => projectRosterResult(result),
	});
	const result = await operation.run({}, context);
	expect(result.kind).toBe("ok");
	if (result.kind === "ok") expect(result.value.details).toMatchObject({ shape: "index" });
	const live = operationFromTool(definition, {
		world: "per-call",
		ports: () => ({ context: { workspace: { readToml: () => null, writeToml: () => { throw new Error("docs never write"); } } }, capabilities: {} }),
		toolCallId: () => "operation-docs", outcome: result => projectRosterResult(result),
	});
	// The same body also runs against a host-supplied per-call target, without connecting.
	expect(await live.run({}, { ...context, world: {
		kind: "per-call", connection: { url: "offline", db: "fixture", profile: undefined }, client: {},
	} })).toEqual(result);
});
