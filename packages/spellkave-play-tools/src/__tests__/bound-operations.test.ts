import * as playTools from "../index.ts";
import { bindRosterOperations, bindTool, type ToolDefinition as RuntimeDefinition, type NodeToolCapabilities } from "@spellkave/tool-contracts/runtime";
import type { TSchema } from "typebox";
import { expect, it, vi } from "vitest";
import { snapshotDbFromRows } from "@spellkave/world-client/testing";
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import { defineOperation } from "@spellkave/tool-contracts/operation";
import { Type } from "typebox";
import {
	bindPlayerTool, createSpellkaveTools, createPlayerFacingTools,
	createDmExtensionTools, createPlayerFacingToolMap, createPlayerToolState, wrapRoleTools,
	spellkaveToolDefinitions, playerFacingToolDefinitions, dmExtensionToolDefinitions,
	createPaceTimeTools, orientSeatFromContext, offeredActToolParameters, type ToolResult, type SpellkaveToolContext,
} from "../index.ts";

function fixture() {
	const context: SpellkaveToolContext = { db: snapshotDbFromRows({
		entity_tag: [], entity_tag_coverage: [{ status: "complete", projectionVersion: 1 }],
		world_time: [{ tick: 1n }], entity: [{ entityId: 1n, name: "Caller", kind: "actor" }],
	}), act: { actorId: "1" } };
	const invocation = { host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal,
		world: { kind: "session" as const, connection: { url: "offline", db: "fixture", profile: undefined }, client: context } };
	return { context, invocation };
}

it("retains every offered role descriptor from the original definition pipeline", () => {
	const { context, invocation } = fixture();
	for (const [factory, definitions] of [
		[createSpellkaveTools, spellkaveToolDefinitions], [createPlayerFacingTools, playerFacingToolDefinitions], [createDmExtensionTools, dmExtensionToolDefinitions],
	] as const) {
		const original = wrapRoleTools(definitions.map(definition => bindTool({ ...definition, parameters: offeredActToolParameters(definition.parameters, context) } as RuntimeDefinition<SpellkaveToolContext, TSchema, ToolResult<unknown>, NodeToolCapabilities>, { context, capabilities: {} })), context);
		const metadata = <T extends { execute: unknown }>(tools: readonly T[]) => tools.map(({ execute: _execute, ...descriptor }) => descriptor);
		expect(metadata(factory(invocation))).toEqual(metadata(original));
	}
});

it("shares observation state across PLAYER, DM, map and rebound factories, advancing once per call", async () => {
	const { context, invocation } = fixture();
	const state = createPlayerToolState(context), advance = vi.spyOn(state.tracker, "diffAndAdvance");
	const player = createPlayerFacingTools(invocation, {}, state), dm = createDmExtensionTools(invocation, {}, state);
	await player.find(tool => tool.name === "spellkave_self_summary")!.execute("player", {});
	await dm.find(tool => tool.name === "spellkave_status")!.execute("dm", {});
	await createPlayerFacingToolMap(invocation, {}, state).selfSummary.execute("map", {});
	await createPlayerFacingTools(invocation, {}, state).find(tool => tool.name === "spellkave_self_summary")!.execute("rebound", {});
	expect(advance).toHaveBeenCalledTimes(4);
	const malformed = await player.find(tool => tool.name === "spellkave_move")!.execute("bad", { edge_id: [] } as never);
	expect(malformed).toMatchObject({ details: { receipt: { host_code: "malformed_args", outcome: "rejected" } } });
	expect(advance).toHaveBeenCalledTimes(5);
});

it("checks caller cancellation before observation or any actor dispatch", async () => {
	const { context, invocation } = fixture();
	const state = createPlayerToolState(context), advance = vi.spyOn(state.tracker, "diffAndAdvance");
	const tools = createPlayerFacingTools({ ...invocation, signal: AbortSignal.abort() }, {}, state);
	await expect(tools.find(tool => tool.name === "spellkave_self_summary")!.execute("aborted", {})).rejects.toMatchObject({ reason: "aborted" });
	expect(advance).not.toHaveBeenCalled();
});

it("passes exact native grants, independent IDs and complete result envelopes through session delivery", async () => {
	const { invocation } = fixture();
	const ids: string[] = [], finish: (() => void)[] = [], signals: AbortSignal[] = [];
	const result = { content: [{ type: "image" as const, data: "AA==", mimeType: "image/png" }], details: { ok: false }, addedToolNames: ["repair"], terminate: true };
	const operation = defineOperation({ name: "probe", description: "Probe", world: "session", parameters: Type.Object({}),
		async run(_params, ctx) { expect(ctx.host).toBe(invocation.host); expect(ctx.world.client).toBe(invocation.world.client); signals.push(ctx.signal); await new Promise<void>(resolve => finish.push(resolve)); return { kind: "ok", value: result }; } });
	const tool = bindRosterOperations<"session", SpellkaveToolContext, typeof operation.parameters, typeof result>(invocation, toolCallId => [{ ...operation, roster: playerFacingToolDefinitions[0]!, async run(params, ctx) { ids.push(toolCallId(ctx)); const outcome = await operation.run(params, ctx); if (outcome.kind !== "ok") throw new Error("Unexpected rejection"); return outcome; } }])[0]!;
	const first = tool.execute("first", {}), second = tool.execute("second", {});
	finish[1]!(); finish[0]!();
	expect(await first).toBe(result); expect(await second).toBe(result);
	expect(ids).toEqual(["first", "second"]); expect(signals[0]).not.toBe(signals[1]);
});

it("requires explicit session invocation ports and removes the argument-validation bypass", () => {
	expect(playTools).not.toHaveProperty("bindSessionOperations");
	const { context, invocation } = fixture();
	if (false) {
		// @ts-expect-error the old play-tools helper is removed without an alias
		playTools.bindSessionOperations(invocation, () => []);
		// @ts-expect-error a tool context cannot stand in for invocation grants
		createPlayerFacingTools(context);
		// @ts-expect-error native operation validation cannot be disabled
		createSpellkaveTools(invocation, {}, false);
		// @ts-expect-error a map also requires a session grant
		createPlayerFacingToolMap({ host: invocation.host, config: {}, signal: invocation.signal });
		// @ts-expect-error authority tools require invocation ports, even without a client
		createPaceTimeTools();
		// @ts-expect-error orientation no longer invents invocation ports
		orientSeatFromContext("1", context, { emit() {} });
	}
});

it("binds one native tool without role observation or termination decorations", async () => {
	const { context, invocation } = fixture();
	const definition = spellkaveToolDefinitions.find(tool => tool.name === "spellkave_self_summary")!;
	const original = bindTool(definition as RuntimeDefinition<SpellkaveToolContext, TSchema, ToolResult<unknown>, NodeToolCapabilities>, { context, capabilities: {} });
	const single = bindPlayerTool(definition.name, invocation);
	expect(await single.execute("single", {})).toEqual(await original.execute("original", {}));
	await expect(bindPlayerTool(definition.name, { ...invocation, signal: AbortSignal.abort() }).execute("aborted", {})).rejects.toMatchObject({ reason: "aborted" });
	const malformed = await bindPlayerTool("spellkave_move", invocation).execute("invalid", { edge_id: [] } as never);
	expect(malformed).toMatchObject({ details: { receipt: { host_code: "malformed_args", outcome: "rejected" } } });
	if (false) {
		// @ts-expect-error a single binding requires an explicit session invocation
		bindPlayerTool(definition.name, context);
		// @ts-expect-error standalone native validation cannot be disabled
		bindPlayerTool(definition.name, invocation, {}, false);
	}
});
