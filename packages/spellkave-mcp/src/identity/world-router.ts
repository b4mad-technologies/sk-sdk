import { SeatClaimProbeError } from "./seat-claim.ts";
import type { ActorlessSeatPorts } from "@spellkave/session";
import { type CatalogWorld, type WorldCatalog, worldsToProbeForSeat } from "./world-catalog.ts";

export const NO_SEAT_HINT =
	"No hero claimed on any Spellkave server. Choose a server and hero at https://spellkave.com";

export class AmbiguousAuthorityWorldError extends Error {
	readonly code = "ambiguous_authority_world";
	constructor() {
		super(
			"ambiguous_authority_world: more than one world contains your presence; ask the operator to resolve routing. World selection is not accepted in MCP/OAuth.",
		);
	}
}

export const NO_SEAT_TTL_MS = 30_000;

export interface WorldSeatHit {
	world: CatalogWorld;
	actorId: string;
	boundAtTick: number;
	role?: string;
	currentTick?: number;
	selfCapabilities?: WorldSelfCapability[];
}

export interface WorldSelfCapability {
	capabilityId: string;
	extentRef: string;
	extentKindRef: string;
	elevationClass: string;
	expiresAtTick?: number;
}

export type WorldRoute =
	| { kind: "seat"; hit: WorldSeatHit; others: WorldSeatHit[] }
	| { kind: "no_seat" };

export type FindWorldSeat = (
	world: CatalogWorld,
	token: string,
) => Promise<{
	actorId: string;
	boundAtTick: number;
	role?: string;
	currentTick?: number;
	selfCapabilities?: WorldSelfCapability[];
} | null>;

export interface ProbeWorldSeat {
	actorId: string;
	boundAtTick: number;
	role?: string;
	currentTick?: number;
	selfCapabilities?: WorldSelfCapability[];
}

/**
 * Read the caller's own durable/runtime claim in one world. With `actorId`
 * (ADR-0161 D-5 seat claim) only the caller's `primary` binding on that actor
 * counts; without it the newest primary seat wins.
 */
export async function probeWorldSeat(
	ports: ActorlessSeatPorts,
	url: string,
	db: string,
	token: string,
	actorId?: string,
): Promise<ProbeWorldSeat | null> {
	return ports.findSeat({ url, db }, { token }, actorId, { includeSelfCapabilities: true });
}

/**
 * The first primary seat wins; otherwise one presence-only world is routed,
 * and multiple presence-only worlds refuse rather than pick an authority. Probe every running
 * catalog world, plus every world `sub` owns or is a member of regardless of
 * status (sk-jay0.1.1.13 — a claim writes membership before the world's
 * npc-host finishes scheduling, so the seat must stay reachable through that
 * window). See `worldsToProbeForSeat`.
 * World ticks are local to each database — they are not compared across worlds.
 * A failed world may be skipped when another world yields a seat. If no seat is
 * found, a failed read is unavailable, never an empty result to negative-cache.
 */
export async function resolveWorldRoute(
	catalog: WorldCatalog,
	sub: string,
	token: string,
	findSeat: FindWorldSeat,
	/** sk-jay0.6.38.5: observe a skipped probe (e.g. to emit a `world_lifecycle`
	 * `route_probe_failed` row). This package has no dependency on the
	 * observability emitter, so the caller owns the actual reporting. */
	onProbeError?: (world: CatalogWorld, error: unknown) => void,
): Promise<WorldRoute> {
	const presences: WorldSeatHit[] = [];
	let failedProbe = false;
	for (const world of worldsToProbeForSeat(catalog, sub)) {
		let seat: {
			actorId: string;
			boundAtTick: number;
			role?: string;
			currentTick?: number;
			selfCapabilities?: WorldSelfCapability[];
		} | null;
		try {
			seat = await findSeat(world, token);
		} catch (error) {
			failedProbe = true;
			if (onProbeError !== undefined) {
				onProbeError(world, error);
			} else {
				// Fallback only: kept for any caller that does not supply
				// onProbeError. Every in-repo caller does (runtime.ts), so this
				// branch is not expected to run in production.
				const message = error instanceof Error ? error.message : String(error);
				console.warn(`world route: skip ${world.slug} (${world.db}): ${message}`);
			}
			continue;
		}
		if (seat !== null) {
			if (seat.role === "presence") {
				presences.push({ world, ...seat });
				continue;
			}
			return {
				kind: "seat",
				hit: {
					world,
					actorId: seat.actorId,
					boundAtTick: seat.boundAtTick,
					role: seat.role ?? "primary",
					...(seat.currentTick === undefined ? {} : { currentTick: seat.currentTick }),
					...(seat.selfCapabilities === undefined
						? {}
						: { selfCapabilities: seat.selfCapabilities }),
				},
				others: [],
			};
		}
	}
	if (presences.length > 1) throw new AmbiguousAuthorityWorldError();
	const presence = presences[0];
	if (presence) return { kind: "seat", hit: presence, others: [] };
	if (failedProbe) throw new SeatClaimProbeError();
	return { kind: "no_seat" };
}
