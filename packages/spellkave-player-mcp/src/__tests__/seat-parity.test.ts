// Contract-derived 3.0 rows with literal pre-migration MCP results; no server.
// keep-file(K1): seat projection, authority metadata and numeric tie breaks retain the prior literal results.
import type { connect, SpellkaveSession } from "@spellkave/world-client";
import { snapshotDbFromRows, type FixtureRow } from "@spellkave/world-client/testing";
import {
	createActorlessSeatPorts, createWorldBindingRegistry, openWorldBinding,
} from "@spellkave/session";
import { describe, expect, it, vi } from "vitest";
import { probeWorldSeat, type ProbeWorldSeat, type WorldSelfCapability } from "../identity/world-router";
import type { HeldWorldSeat } from "@spellkave/session";

const target = { url: "http://localhost:3000", db: "world" };
const token = `e30.${Buffer.from(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 })).toString("base64url")}.sig`;

function fixture(bindings: FixtureRow<"actor_identity">[]) {
	return snapshotDbFromRows({
		actor: [
			{ actorId: 1n, currentBody: 10n }, { actorId: 2n, currentBody: 20n },
			{ actorId: 3n, currentBody: 30n }, { actorId: 4n, currentBody: 0n },
			{ actorId: 9n, currentBody: 109n }, { actorId: 10n, currentBody: 110n },
		],
		actor_identity: bindings,
		seat: [{ actorId: 1n, entityId: 10n, embodied: true, claimed: false, name: "Hero" }],
		capability: [
			{ entityId: 10n, capabilityId: "hero/walk", source: "character", elevationClass: { tag: "Public" } },
			{ entityId: 20n, capabilityId: "frontier.read_internal", source: "role_binding:dm",
				extentRef: "region", extentKindRef: "place_graph", elevationClass: { tag: "Internal" }, expiresAtTick: 100n },
			{ entityId: 30n, capabilityId: "other/secret", source: "role_binding:other", elevationClass: { tag: "Internal" } },
		],
		entity_tag: [], entity_tag_coverage: [{ status: "complete", projectionVersion: 1 }],
		world_time: [{ tick: 7n }],
	});
}

const scenarios: Record<string, FixtureRow<"actor_identity">[]> = {
	empty: [],
	presence: [{ actorId: 2n, role: "presence", boundAtTick: 99n }],
	character: [{ actorId: 1n, role: "primary", boundAtTick: 1n }, { actorId: 2n, role: "presence", boundAtTick: 99n }],
	mixed: [
		{ actorId: 1n, role: "primary", boundAtTick: 1n },
		{ actorId: 2n, role: "presence", boundAtTick: 99n },
		{ actorId: 4n, role: "primary", boundAtTick: 1000n },
		{ actorId: 10n, role: "primary", boundAtTick: 5n },
		{ actorId: 9n, role: "primary", boundAtTick: 5n },
	],
};

// Literal outputs evaluated once with pre-migration MCP code at
// 94a8cafeb237edc445b7d1be1dc0f7e63e5c409e against these same contract-derived rows.
const hero = { capabilityId: "hero/walk", extentRef: "", extentKindRef: "", elevationClass: "Public" };
const frontier = {
	capabilityId: "frontier.read_internal", extentRef: "region", extentKindRef: "place_graph",
	elevationClass: "Internal", expiresAtTick: 100,
};
const character = { actorId: "10", boundAtTick: 1, role: "primary", currentTick: 7 };
const expected: Record<string, {
	finds: Record<string, ProbeWorldSeat>;
	capabilities: WorldSelfCapability[];
	held: HeldWorldSeat[];
}> = {
	empty: { finds: {}, capabilities: [], held: [] },
	presence: {
		finds: { default: { actorId: "20", boundAtTick: 99, role: "presence", currentTick: 7 } },
		capabilities: [frontier], held: [],
	},
	character: {
		finds: { default: character, "1": character }, capabilities: [hero, frontier],
		held: [{ seatActorId: "1", bodyId: "10", boundAtTick: 1 }],
	},
	mixed: {
		finds: { default: { actorId: "109", boundAtTick: 5, role: "primary", currentTick: 7 }, "1": character },
		capabilities: [hero, frontier],
		held: [
			{ seatActorId: "4", bodyId: "0", boundAtTick: 1000 },
			{ seatActorId: "9", bodyId: "109", boundAtTick: 5 },
			{ seatActorId: "10", bodyId: "110", boundAtTick: 5 },
			{ seatActorId: "1", bodyId: "10", boundAtTick: 1 },
		],
	},
};

describe.each(Object.entries(scenarios))("pre-migration seat parity: %s", (name, bindings) => {
	it("matches literal findSeat/heldSeats results from the same fixtures", async () => {
		const snap = fixture(bindings);
		const connectFn: typeof connect = async () => ({
			ready: Promise.resolve(), authenticatedIdentity: { toHexString: () => "a".repeat(64) },
			conn: { db: snap }, disconnect: vi.fn(), replaceReaderManifests: vi.fn(async () => {}),
		} as unknown as SpellkaveSession); // Only the SDK transport is faked.
		const registry = createWorldBindingRegistry({
			open: (world, deps) => openWorldBinding(world, { ...deps, connectFn }),
		});
		const ports = createActorlessSeatPorts(registry);
		const baseline = expected[name]!;
		try {
			for (const includeSelfCapabilities of [true, false]) {
				for (const actorId of [undefined, "1", "2", "4", "missing"]) {
					const seat = baseline.finds[actorId ?? "default"] ?? null;
					const result = seat && includeSelfCapabilities
						? { ...seat, selfCapabilities: baseline.capabilities } : seat;
					expect(await ports.findSeat(target, { token }, actorId, { includeSelfCapabilities })).toEqual(result);
					if (includeSelfCapabilities) {
						expect(await probeWorldSeat(ports, target.url, target.db, token, actorId)).toEqual(result);
					}
				}
			}
			expect(await ports.heldSeats(target, { token })).toEqual(baseline.held);
		} finally { registry.close(); }
	});
});
