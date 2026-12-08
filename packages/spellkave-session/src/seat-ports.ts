import { invokeLiveReducer, type ReaderManifest } from "@spellkave/sdk";
import { readActorIdentityBindings, readActorPrincipals, readSeats, readWorldStatus } from "@spellkave/sdk/readers";
import type { WorldTarget } from "./world-binding";
import type { WorldBindingRegistry, WorldCredential } from "./world-registry";

export const SEAT_READER_MANIFEST: ReaderManifest = {
	requiredTables: ["actor", "actor_identity", "seat", "world_time", "config"],
};

export interface HeldWorldSeat {
	seatActorId: string;
	bodyId: string;
	boundAtTick: number;
}

/** Numeric ids compare by magnitude without losing bigint precision. */
function compareIds(left: string, right: string): number {
	return left.length - right.length || (left < right ? -1 : left > right ? 1 : 0);
}

/** Actorless caller-scoped seat operations. No catalog routing, token resolution or actor setup. */
export function createActorlessSeatPorts(registry: WorldBindingRegistry) {
	async function snapshot(target: WorldTarget, credential: WorldCredential) {
		const lease = await registry.acquire(target, credential, [SEAT_READER_MANIFEST]);
		try {
			return lease.read((db) => {
				const principals = readActorPrincipals(db);
				const bindings = readActorIdentityBindings(db);
				const claims = bindings.flatMap((binding) => {
					const actor = principals.find((row) => row.actor_id === binding.actor_id);
					return actor ? [{
						seatActorId: String(binding.actor_id),
						bodyId: actor.current_body || "0",
						role: binding.role,
						boundAtTick: binding.bound_at_tick,
					}] : [];
				}).sort((a, b) => b.boundAtTick - a.boundAtTick || compareIds(a.seatActorId, b.seatActorId));
				return {
					binding: lease.binding,
					generation: lease.generation,
					revision: lease.revision(),
					expiresAt: lease.expiresAt,
					seats: readSeats(db),
					claims,
					heldSeats: claims.filter((claim) => claim.role === "primary").map(({ role: _role, ...held }) => held),
					currentTick: readWorldStatus(db)?.tick,
				};
			});
		} finally {
			lease.release();
		}
	}
	return {
		snapshot,
		async findSeat(target: WorldTarget, credential: WorldCredential, actorId?: string) {
			const state = await snapshot(target, credential);
			const embodied = state.claims.filter((claim) => claim.bodyId !== "0");
			const chosen = actorId === undefined
				? embodied.find((claim) => claim.role === "primary") ?? embodied[0]
				: embodied.find((claim) => claim.role === "primary" && claim.seatActorId === actorId);
			return chosen ? {
				actorId: chosen.bodyId,
				boundAtTick: chosen.boundAtTick,
				role: chosen.role,
				...(state.currentTick === undefined ? {} : { currentTick: state.currentTick }),
			} : null;
		},
		async heldSeats(target: WorldTarget, credential: WorldCredential): Promise<HeldWorldSeat[]> {
			return (await snapshot(target, credential)).heldSeats;
		},
		async claim(target: WorldTarget, credential: WorldCredential, actorId: string): Promise<void> {
			if (typeof actorId !== "string" || !/^[1-9][0-9]*$/.test(actorId) || BigInt(actorId) > 18_446_744_073_709_551_615n) {
				throw new Error("Seat actor id must be a positive u64");
			}
			const lease = await registry.acquire(target, credential, [SEAT_READER_MANIFEST]);
			try {
				await lease.mutate((session) => invokeLiveReducer(session.conn, "rClaimActor", {
					actorId: BigInt(actorId),
					role: "primary",
				}));
			} finally {
				lease.release();
			}
		},
	};
}
