// Real PLAYER operation and adapters; only the actor's observed receipt is mocked.
// Reconstructed diagnostic combinations use generic content, not a live world.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { snapshotDbFromRows } from "../../packages/spellkave-world-client/src/testing.ts";
import { createPlayerFacingOperations, createPlayerFacingTools, createPlayerToolState, type SpellkaveToolContext } from "../../packages/spellkave-play-tools/src/index.ts";
import { createMemoryOperationHost } from "../../packages/spellkave-tool-contracts/src/operation-testing.ts";
import { runCli } from "../../packages/spellkave-cli/src/cli.ts";
import { collect } from "../../packages/spellkave-cli/src/__tests__/helpers.ts";
import { createSessionToolHandler, type PlayerSessionClient } from "../../packages/spellkave-player-mcp/src/daemon-handler.ts";
import { createPlayerMcpServer } from "../../packages/spellkave-player-mcp/src/tools.ts";
import { mcpRequest } from "../lib/adapter-mcp-wire.ts";

const name = "spellkave_manipulate";
const params = { action_id: "garden/absorb", target_ref: "entity:2" };
const requirement = "A requirement for this action is not met.";
const unavailable = "This action is not available here.";
const defect = "This action is misconfigured in the world; tell the DM or author.";

let home: string;
beforeEach(() => {
	home = mkdtempSync(join(tmpdir(), "sk-refusal-prose-"));
	vi.stubEnv("SPELLKAVE_HOME", home);
	vi.stubEnv("SPACETIME_CONFIG_PATH", join(home, "absent.toml"));
	vi.stubEnv("SPELLKAVE_URL", "http://offline.invalid");
	vi.stubEnv("SPELLKAVE_DB", "fixture");
});
afterEach(() => { vi.unstubAllEnvs(); rmSync(home, { recursive: true, force: true }); });

function fixture(reasons: string[], failureKind: string) {
	const failureDetail = JSON.stringify({ message: "private evaluation detail", selection_skips:
		reasons.map((reason, i) => ({ template_id: `garden/alternative-${i}`, reason })) });
	const manipulate = vi.fn(async () => ({ status: "rejected", actor_id: "1", target_id: params.target_ref,
		action_id: params.action_id, reason: "r_manipulate rejected by server", snapshot: null,
		provenance: { id: "refusal:1", failure_kind: failureKind, failure_detail: failureDetail } }));
	const context = { db: snapshotDbFromRows({
		entity_tag: [], entity_tag_coverage: [{ status: "complete", projectionVersion: 1 }],
		manifest_authored_entity: [], manifest_authored_entity_coverage: [{ status: "complete", projectionVersion: 1 }],
		world_time: [{ tick: 1n }], entity: [{ entityId: 1n, name: "Actor" }, { entityId: 2n, name: "Food" }],
		action_definition: [{ actionId: params.action_id, displayName: "Absorb", selfOnly: false, selfEligible: false }],
		manipulation_context: [{ perceiverEntityId: 1n, schemaVersion: 1, revision: 1n, ready: true }],
	}), act: { actorId: "1", actorClient: { manipulate } } } as unknown as SpellkaveToolContext;
	const invocation = { host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal,
		world: { kind: "session" as const, connection: { url: "offline", db: "fixture", profile: undefined }, client: context } };
	const operation = createPlayerFacingOperations(context, { state: createPlayerToolState(context), toolCallId: () => "refused" })
		.find(operation => operation.name === name)!;
	const tool = createPlayerFacingTools(invocation).find(tool => tool.name === name)!;
	const client = { async invoke(toolName: string, args: unknown) {
		expect(toolName).toBe(name);
		return { id: 1, ok: true, result: await tool.execute("refused", args as typeof params) };
	} } satisfies PlayerSessionClient;
	return { operation, invocation, client, manipulate, failureDetail };
}

it.each([
	{ label: "full reserve alongside sense and movement outcomes", reasons: ["predicate_false", "action_descriptor_missing", "action_descriptor_missing"], kind: "predicate_rejected", message: requirement },
	{ label: "capability refusal alongside a movement outcome", reasons: ["capability_not_held", "action_descriptor_missing"], kind: "capability_not_held", message: "You do not have the capability needed for this action." },
	{ label: "full reserve with an inapplicable alternative", reasons: ["niche_unresolved", "predicate_false"], kind: "predicate_rejected", message: `${unavailable} ${requirement}` },
	{ label: "capability refusal with an inapplicable alternative", reasons: ["capability_not_held", "niche_unresolved"], kind: "capability_not_held", message: `You do not have the capability needed for this action. ${unavailable}` },
	{ label: "malformed authoring", reasons: ["missing_outcome_template"], kind: "affordance_selection_failed", message: defect },
	{ label: "missing action descriptor without a rule refusal", reasons: ["action_descriptor_missing"], kind: "affordance_selection_failed", message: defect },
	{ label: "malformed authoring alongside a rule refusal", reasons: ["predicate_false", "unknown_binding"], kind: "predicate_rejected", message: `${requirement} ${defect}` },
])("preserves $label over TypeScript, CLI and MCP", async ({ reasons, kind, message }) => {
	const f = fixture(reasons, kind);
	const outcome = await f.operation.run(params, f.invocation);
	expect(outcome.kind).toBe("rejected");
	if (outcome.kind !== "rejected") throw new Error("Expected a refused PLAYER operation");
	const result = outcome.result!;
	expect(result.details).toMatchObject({ receipt: { outcome: "rejected", manipulate: {
		status: "rejected", failure_kind: kind, failure_detail: f.failureDetail, player_message: message,
	} } });
	expect(message).not.toMatch(/garden\/|predicate|entity:|private/);

	const output = collect(), close = vi.fn();
	expect(await runCli(["--no-target", "--format", "jsonl", "--actor", "1", "manipulate", "--json", JSON.stringify(params)],
		output.io, undefined, undefined, { openPlayerSession: async () => ({
			invoke: (tool, args) => f.client.invoke(tool, args), close,
		}) })).toBe(2);
	expect(JSON.parse(output.out[0]!)).toMatchObject({ kind: "tool_result", ok: false, details: result.details });
	// CLI omits text that duplicates details; the player_message remains identical.
	expect(result.content).toContainEqual({ type: "text", text: JSON.stringify(result.details) });
	expect(close).toHaveBeenCalledOnce();

	const { reply } = await mcpRequest(() => createPlayerMcpServer(createSessionToolHandler(f.client), undefined, [name]),
		"tools/call", { name, arguments: params });
	expect(reply.error).toBeUndefined();
	expect(reply.result).toMatchObject({ isError: true, structuredContent: result.details, content: result.content });
	expect(f.manipulate).toHaveBeenCalledTimes(3);
});
