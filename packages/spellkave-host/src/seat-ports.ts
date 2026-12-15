import { invokeLiveReducer, parseReducerRefusal, type ReaderManifest } from "@spellkave/world-client";
import { readActorIdentityBindings, readActorPrincipals, readSeats, readSelfCapabilities, readWorldStatus } from "@spellkave/world-client/readers";
import type { WorldTarget } from "./world-binding";
import type { WorldBindingRegistry, WorldCredential, WorldLease } from "./world-registry";

/** A server refusal of a seat claim, distinct from an uncertain transport failure. */
export class SeatClaimRefusedError extends Error {
	constructor(readonly refusalCode: string, cause: unknown) {
		super(cause instanceof Error ? cause.message : String(cause), { cause });
	}
}

/**
 * Subscriptions needed for caller-scoped seat claims, actor identities and the world clock;
 * capability navigation adds its own reader set.
 */
export const SEAT_READER_MANIFEST: ReaderManifest = {
	requiredTables: ["actor", "actor_identity", "seat", "world_time", "config"],
};

const SEAT_CAPABILITY_MANIFEST: ReaderManifest = {
	requiredTables: [
		"capability", "capability_definition", "manifest_authored_entity", "manifest_authored_entity_coverage",
		"directly_controlled_actor_spatial_location", "entity", "entity_definition_tag", "tag_capability_grant",
		"entity_tag", "entity_tag_coverage", "target_condition", "condition_definition",
	],
};

/**
 * Selects whether a seat snapshot also projects navigation capabilities from the caller’s held
 * bodies.
 */
export interface SeatReadOptions {
	/** Include account navigation grants from every held character/presence. Default false. */
	includeSelfCapabilities?: boolean;
}

/**
 * A primary seat claim, its current body identifier and the tick at which the identity binding
 * was established. An unembodied claim has bodyId `"0"`.
 */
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
	async function snapshot(target: WorldTarget, credential: WorldCredential, options: SeatReadOptions = {}) {
		const manifests = options.includeSelfCapabilities
			? [SEAT_READER_MANIFEST, SEAT_CAPABILITY_MANIFEST]
			: [SEAT_READER_MANIFEST];
		const lease = await registry.acquire(target, credential, manifests);
		try {
			return lease.read((db) => {
				for (const table of ["seat", "actor", "actor_identity"] as const) {
					if (!db[table]) throw new Error(`reader_unavailable: ${table} reader missing`);
				}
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
				const selfCapabilities = options.includeSelfCapabilities
					? [...new Set(principals.filter((principal) =>
						bindings.some((binding) => binding.actor_id === principal.actor_id),
					).map((principal) => principal.current_body).filter((body) => body !== "" && body !== "0"))]
						.flatMap((body) => readSelfCapabilities(db, body, { includeAuthoredGrantMetadata: true }))
						.map((capability) => ({
							capabilityId: capability.capability_id,
							extentRef: capability.extent_ref ?? "",
							extentKindRef: capability.extent_kind_ref ?? "",
							elevationClass: capability.elevation_class ?? "",
							...(capability.expires_at_tick === undefined ? {} : { expiresAtTick: capability.expires_at_tick }),
						}))
					: undefined;
				return {
					...(selfCapabilities === undefined ? {} : { selfCapabilities }),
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
		async findSeat(target: WorldTarget, credential: WorldCredential, actorId?: string, options: SeatReadOptions = {}) {
			const state = await snapshot(target, credential, options);
			const embodied = state.claims.filter((claim) => claim.bodyId !== "0");
			const chosen = actorId === undefined
				? embodied.find((claim) => claim.role === "primary") ?? embodied[0]
				: embodied.find((claim) => claim.role === "primary" && claim.seatActorId === actorId);
			return chosen ? {
				...(state.selfCapabilities === undefined ? {} : { selfCapabilities: state.selfCapabilities }),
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
			let lease: WorldLease | undefined;
			try {
				lease = await registry.acquire(target, credential, [SEAT_READER_MANIFEST]);
				await lease.mutate((session) => invokeLiveReducer(session.conn, "rClaimActor", {
					actorId: BigInt(actorId),
					role: "primary",
				}));
			} catch (error) {
				const refusal = parseReducerRefusal(error);
				if (refusal) throw new SeatClaimRefusedError(refusal.code, error);
				throw error;
			} finally {
				lease?.release();
			}
		},
	};
}

/**
 * Caller-scoped seat snapshot, selection, held-seat listing and claim operations backed by a
 * world registry, without constructing an ActorClient.
 */
export type ActorlessSeatPorts = ReturnType<typeof createActorlessSeatPorts>;
