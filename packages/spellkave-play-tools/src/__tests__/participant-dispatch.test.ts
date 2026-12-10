// Context casts supply partial delivery stubs; row fixtures are checked before the context cast.
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import { manipulationArgsFromJson } from "@spellkave/world-client";
import { snapshotDbFromRows as admittedFixtureSource } from "@spellkave/world-client/testing";
import { describe, expect, it, vi } from "vitest";
import { createPlayerFacingToolMap, type SpellkaveToolContext, bindPlayerTool } from "../tools";

function fixture({ empty = false, factored = true, consumed = false }: { empty?: boolean; factored?: boolean; consumed?: boolean } = {}) {
	const db = admittedFixture({
		entity_tag: [],
		entity_tag_coverage: [{ status: "complete", projectionVersion: 1 }],
		world_time: [{ tick: 1n }],
		manipulation_prompt: [{
			perceiverEntityId: 1n, occurrenceId: 9007199254740993n,
			promptDefId: "test/prompt", contractVersion: 1, sourceRef: "entity:3",
			responseActionIds: ["test/strike"], openedAtTick: 1n, consumed,
		}],
		entity: [
			{ entityId: 1n, name: "Actor" },
			{ entityId: 2n, name: "Target" },
		],
		affordance_template: [{ templateId: "test/strike", displayName: "Strike" }],
		action_definition: [
			{ actionId: "test/strike", displayName: "Strike", selfOnly: false, selfEligible: false },
		],
		outcome_template: [
			{ outcomeTemplateId: "test/strike/outcome", manipulationActionId: "test/strike" },
		],
		manipulation_available_action: [
			{
				perceiverEntityId: 1n,
				actionId: "test/strike",
				templateIds: ["test/strike"],
				nicheIds: [],
			},
		],
		manipulation_context: factored
			? [{ perceiverEntityId: 1n, schemaVersion: 1, revision: 1n, ready: true }]
			: [],
		manipulation_observed_target: factored
			? [
					{
						targetFactId: "target:1:item:7",
						perceiverEntityId: 1n,
						targetRef: { tag: "Item", value: 7n },
						nicheIds: [],
					},
					{
						targetFactId: "target:1:entity:2",
						perceiverEntityId: 1n,
						targetRef: { tag: "Entity", value: 2n },
						nicheIds: [],
					},
				]
			: [],
		manipulation_participant_context: factored
			? [
					{
						contextId: 7n,
						perceiverEntityId: 1n,
						actionId: "test/strike",
						bindingCount: empty ? 0 : 1,
					},
				]
			: [],
		manipulation_participant_binding:
			!factored || empty
				? []
				: [{ rowId: 1n, contextId: 7n, roleId: "test/instrument", entityId: 9007199254740993n }],
	});
	const manipulate = vi.fn(async (_targetRef: string, _actionId: string, _argsJson: string) => ({
		status: "rejected",
	}));
	const map = createPlayerFacingToolMap(sessionInvocation({
		db,
		act: { actorId: "1", actorClient: { manipulate } },
	} as unknown as SpellkaveToolContext));
	return {
		map,
		directManipulate: bindPlayerTool("spellkave_manipulate", singleInvocation({
			db,
			act: { actorId: "1", actorClient: { manipulate } },
		} as unknown as SpellkaveToolContext)),
		directCommunicate: bindPlayerTool("spellkave_communicate", singleInvocation({
			db, act: { actorId: "1", actorClient: { manipulate } },
		} as unknown as SpellkaveToolContext)),
		manipulate,
	};
}

describe("PLAYER participant dispatch", () => {
	it("exposes factored action, neutral target, and participant facts without reading eager pairs", async () => {
		const { map } = fixture();
		const result = await map.manipulationContext.execute("context", { detail: "full" });
		expect(result.details).toEqual({
			manipulation_context: {
				status: "ready",
				schema_version: 1,
				revision: 1,
				actions: [
					{
						action_id: "test/strike",
						display_name: "Strike",
						self_only: false,
						self_eligible: false,
						tags: [],
						niche_requirements: [],
						template_ids: ["test/strike"],
						groups: [],
					},
				],
				targets: [
					{ target_fact_id: "target:1:entity:2", target_ref: "entity:2", tags: [], niche_ids: [] },
					{ target_fact_id: "target:1:item:7", target_ref: "item:7", tags: [], niche_ids: [] },
				],
				participants: [
					{
						context_id: "mpc:7",
						action_id: "test/strike",
						binding_count: 1,
						bindings: [{ role_id: "test/instrument", entity_id: "9007199254740993" }],
					},
				],
				prompts: [{
					occurrence_id: "9007199254740993", prompt_def_id: "test/prompt",
					contract_version: 1, source_ref: "entity:3", response_action_ids: ["test/strike"],
					opened_at_tick: 1, consumed: false,
				}],
			},
		});
	});

	it("composes a direct PLAYER manipulate attempt from factored facts without an eager handle", async () => {
		const { directManipulate, manipulate } = fixture();
		await directManipulate.execute("direct", {
			target_ref: "entity:2",
			action_id: "test/strike",
			args_json: JSON.stringify({ quantity: 2, expected_participants: [] }),
		});
		expect(manipulate).toHaveBeenCalledOnce();
		expect(manipulate.mock.calls[0]).toEqual([
			"entity:2",
			"test/strike",
			JSON.stringify({ quantity: 2, participant_context: "mpc:7" }),
			expect.any(Function),
			expect.any(Function),
		]);
		const firstCall = manipulate.mock.calls[0];
		if (firstCall === undefined) throw new Error("expected direct manipulate dispatch");
		expect(manipulationArgsFromJson(firstCall[2])).toMatchObject({
			participantContext: "mpc:7",
		});
	});

	describe.each(["manipulate", "communicate"] as const)("%s prompt addressing", (tool) => {
		it("builds semantic context from occurrence_id without losing participant or other args", async () => {
			const { directManipulate, directCommunicate, manipulate } = fixture();
			await (tool === "manipulate" ? directManipulate : directCommunicate).execute("direct", {
				target_ref: "entity:2", action_id: "test/strike",
				occurrence_id: "9007199254740993", args_json: '{"quantity":2}',
			});
			expect(manipulate).toHaveBeenCalledOnce();
			const firstCall = manipulate.mock.calls[0];
			if (firstCall === undefined) throw new Error("expected direct manipulate dispatch");
			expect(JSON.parse(firstCall[2])).toEqual({
				quantity: 2, ...(tool === "manipulate" ? { participant_context: "mpc:7" } : {}),
				semantic_context: { source_ref: "entity:3", occurrence_id: "9007199254740993" },
			});
			expect(manipulationArgsFromJson(firstCall[2])).toMatchObject({
				semanticContext: { sourceRef: "entity:3", occurrenceId: 9007199254740993n },
			});
		});

		it.each([
			["semantic_context", undefined], ["semanticContext", undefined],
			["semantic_context", "9007199254740993"], ["semanticContext", "9007199254740993"],
		])("rejects the retired args_json %s form with occurrence %s", async (key, occurrence_id) => {
			const { directManipulate, directCommunicate, manipulate } = fixture();
			const result = await (tool === "manipulate" ? directManipulate : directCommunicate).execute("direct", {
				target_ref: "entity:2", action_id: "test/strike",
				occurrence_id,
				args_json: JSON.stringify({ [key!]: { source_ref: "entity:3", occurrence_id: "101" } }),
			});
			expect(result.details).toMatchObject({ receipt: { status: "rejected", host_code: "malformed_args" } });
			expect(manipulate).not.toHaveBeenCalled();
		});

		it.each([
			{ occurrence_id: "99", action_id: "test/strike", factored: true },
			{ occurrence_id: "9007199254740993", action_id: "other/action", factored: true },
			{ occurrence_id: "9007199254740993", action_id: "test/strike", factored: false },
		])("refuses an unavailable occurrence or mismatched response action: %o", async ({ factored, ...params }) => {
			const { directManipulate, directCommunicate, manipulate } = fixture({ factored });
			const result = await (tool === "manipulate" ? directManipulate : directCommunicate).execute("direct", { target_ref: "entity:2", ...params });
			expect(result.details).toMatchObject({ receipt: { status: "rejected", host_code: "malformed_args" } });
			expect(manipulate).not.toHaveBeenCalled();
		});

		it("refuses an already consumed prompt", async () => {
			const { directManipulate, directCommunicate, manipulate } = fixture({ consumed: true });
			const result = await (tool === "manipulate" ? directManipulate : directCommunicate).execute("direct", {
				target_ref: "entity:2", action_id: "test/strike", occurrence_id: "9007199254740993",
			});
			expect(result.details).toMatchObject({ receipt: { status: "rejected", host_code: "malformed_args" } });
			expect(manipulate).not.toHaveBeenCalled();
		});

		it.each(["[]", "null", "1", '\"text\"'])("refuses non-object args_json %s without an occurrence", async (args_json) => {
			const { directManipulate, directCommunicate, manipulate } = fixture({ factored: false });
			const result = await (tool === "manipulate" ? directManipulate : directCommunicate).execute("direct", {
				target_ref: "entity:2", action_id: "test/strike", args_json,
			});
			expect(result.details).toMatchObject({ receipt: { status: "rejected", host_code: "malformed_args" } });
			expect(manipulate).not.toHaveBeenCalled();
		});

	});

	it("reports unavailable manipulation context without dispatching", async () => {
		const { map, manipulate } = fixture({ factored: false });
		const result = await map.manipulationContext.execute("context", { detail: "full" });
		expect(result.details).toEqual({ manipulation_context: { status: "unavailable" } });
		expect(manipulate).not.toHaveBeenCalled();
	});
});

function admittedFixture(parts: Parameters<typeof admittedFixtureSource>[0]) {
	return admittedFixtureSource({
		manifest_authored_entity: [],
		manifest_authored_entity_coverage: [{ status: "complete", projectionVersion: 1 }],
		...parts,
	});
}

function sessionInvocation<Client>(client: Client) { return { host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal, world: { kind: "session" as const, connection: { url: "offline", db: "fixture", profile: undefined }, client } }; }

function singleInvocation<Client>(client: Client) { return { host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal, world: { kind: "session" as const, connection: { url: "offline", db: "fixture", profile: undefined }, client } }; }
