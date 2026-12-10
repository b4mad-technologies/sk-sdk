// Context casts supply partial delivery stubs; row fixtures are checked before the context cast.
import { createMemoryOperationHost } from "@spellkave/tool-contracts/operation/testing";
import { snapshotDbFromRows } from "@spellkave/world-client/testing";
import { describe, expect, it, vi } from "vitest";

import { createPlayerFacingToolMap, type SpellkaveToolContext } from "../tools";

describe("PLAYER direct sensing", () => {
	it("reads factual query syntax and dispatches it without an affordance handle", async () => {
		const sense = vi.fn(async (_queryKind: string, _visibility: string) => ({
			status: "success" as const,
			provenance: { selected_template_ids: ["demo/look", "demo/look/outcome"] },
		}));
		const map = createPlayerFacingToolMap(sessionInvocation({
			db: snapshotDbFromRows({
				entity_tag: [],
				entity_tag_coverage: [{ status: "complete", projectionVersion: 1 }],
				entity: [{ entityId: 1n, name: "Observer" }],
				actor_spatial_location: [{ entityId: 1n, placeNodeId: "inn/bar" }],
				spatial_niche_attachment: [{ nicheId: "place:inn/bar", placeNodeId: "inn/bar" }],
				capability: [{ entityId: 1n, capabilityId: "demo/observe" }],
				affordance_template: [
					{
						templateId: "demo/look",
						nicheId: "place:inn/bar",
						capabilityId: "demo/observe",
						outcomeTemplateId: "demo/look/outcome",
					},
				],
				outcome_template: [
					{
						outcomeTemplateId: "demo/look/outcome",
						senseQueryKind: "look",
						senseVisibility: { tag: "Local" },
						displayName: "Look Around",
					},
				],
			}),
			act: { actorId: "1", actorClient: { sense } },
		} as unknown as SpellkaveToolContext));

		await expect(map.senseContext.execute("context", {})).resolves.toMatchObject({
			details: {
				sense_context: {
					status: "ready",
					queries: [{ query_kind: "look", visibility: "Local" }],
				},
			},
		});
		await map.sense.execute("attempt", { query_kind: "look", visibility: "Local" });
		expect(sense).toHaveBeenCalledExactlyOnceWith("look", "Local");
	});
});

function sessionInvocation<Client>(client: Client) { return { host: createMemoryOperationHost(), config: {}, signal: new AbortController().signal, world: { kind: "session" as const, connection: { url: "offline", db: "fixture", profile: undefined }, client } }; }
