import { Type } from "typebox";
import { defineOperation, OperationError, type OperationContext, type OperationOutcome } from "@spellkave/tool-contracts/operation";
import { SeatClaimRefusedError, type ActorlessSeatPorts } from "./seat-ports.ts";
import type { WorldTarget } from "./world-binding.ts";
import type { WorldCredential } from "./world-registry.ts";

/** Caller-bound seat port. Credentials and connection lifetime belong to the adapter. */
export interface SeatOperationClient {
	snapshot(): ReturnType<ActorlessSeatPorts["snapshot"]>;
	claim(actorId: string): Promise<void>;
}

/** Bind the existing seat contract to one explicit caller and world, without an actor client. */
export function createSeatOperationClient(ports: ActorlessSeatPorts, target: WorldTarget, credential: WorldCredential): SeatOperationClient {
	return {
		snapshot: () => ports.snapshot(target, credential),
		claim: actorId => ports.claim(target, credential, actorId),
	};
}

function failure(signal: AbortSignal): never {
	throw new OperationError(signal.aborted ? "aborted" : "connection", signal.aborted
		? "Seat operation cancelled. Inspect held seats before retrying a claim."
		: "Seat reader or connection unavailable. Inspect held seats before retrying a claim.");
}
const empty = Type.Object({}, { additionalProperties: false });
const claimParameters = Type.Object({ actor_id: Type.String({ pattern: "^[1-9][0-9]*$", maxLength: 20,
	description: "Offered seat actor ID, not its body entity ID" }) }, { additionalProperties: false });
type SeatContext = OperationContext<"per-call", SeatOperationClient>;
type ClaimValue = { actor_id: string; role: "primary" };
/** A world refusal retains its code without exposing arbitrary server diagnostic text. */
export type SeatClaimOutcome = Extract<OperationOutcome<ClaimValue>, { kind: "ok" }> | {
	kind: "rejected"; code: "seat_claim_refused"; message: string; refusal_code: string;
};

const list = defineOperation({ name: "seat-list", description: "List public playable seats and caller-held primary seats", world: "per-call", parameters: empty,
	async run(_params, { world, signal }: SeatContext) {
		try {
			const state = await world.client.snapshot();
			if (signal.aborted) failure(signal);
			return { kind: "ok", value: { seats: state.seats, held_seats: state.heldSeats } };
		} catch { return failure(signal); }
	},
});
const held = defineOperation({ name: "seat-held", description: "Read back caller-held primary seats and their controlled bodies", world: "per-call", parameters: empty,
	async run(_params, { world, signal }: SeatContext) {
		try {
			const state = await world.client.snapshot();
			if (signal.aborted) failure(signal);
			return { kind: "ok", value: { held_seats: state.heldSeats } };
		} catch { return failure(signal); }
	},
});
const claim = defineOperation({ name: "seat-claim", description: "Claim one offered seat as the caller with primary control", world: "per-call", parameters: claimParameters,
	rejections: ["seat_claim_refused"] as const,
	async run({ actor_id }, { world, signal }: SeatContext): Promise<SeatClaimOutcome> {
		if (BigInt(actor_id) > 18_446_744_073_709_551_615n) throw new OperationError("configuration", "Seat actor ID must be a positive u64.");
		try {
			await world.client.snapshot();
			if (signal.aborted) failure(signal);
			await world.client.claim(actor_id);
			if (signal.aborted) failure(signal);
			return { kind: "ok", value: { actor_id, role: "primary" } };
		} catch (error) {
			if (!signal.aborted && error instanceof SeatClaimRefusedError) return {
				kind: "rejected", code: "seat_claim_refused", message: "The world refused the primary seat claim.",
				refusal_code: /^[a-zA-Z0-9_-]{1,80}$/.test(error.refusalCode) ? error.refusalCode : "unknown",
			};
			return failure(signal);
		}
	},
});
/** Shared pre-actor operations. Claim acknowledgement is followed by a separate held readback. */
export const seatOperations = { list, held, claim: claim as Omit<typeof claim, "run"> & {
	run(params: { actor_id: string }, context: SeatContext): Promise<SeatClaimOutcome>;
} };
