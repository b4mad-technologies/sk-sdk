import { createActorlessSeatPorts, createSeatOperationClient, createWorldBindingRegistry, seatOperations, type SeatOperationClient } from "@spellkave/host";
import { localCredentialLeaseDeadline, validateLocalCredential } from "@spellkave/host/node";
import { OperationError } from "@spellkave/tool-contracts/operation";
import { defineGroup, operationVerb, type SkContext, type ResolvedConnection } from "@spellkave/cli-plugin";

export const SEAT_HELP = [
	"sk seat list",
	"sk seat claim <actor-id>",
	"sk seat held",
	"Use --profile <player-world-profile> before seat. These commands connect as that signed-in caller without an actor or author privileges.",
	"List shows public offered seats and caller-held primary seats. claimed means a binding exists, not a live connection; occupant identities are private.",
	"Claim uses the seat's actor_id, not entity_id, and requests primary control only for the caller. The world enforces admission and occupied-seat refusal.",
	"After a claim, use seat held to read seatActorId and bodyId; pass bodyId to --actor for PLAYER operations. A bodyId of 0 is unembodied.",
	"A listed seat's entity_id is its current body, the same id; sk player create prints it as body_id.",
	"A claim acknowledgement alone does not confirm the controlled body. On interruption or connection failure, inspect held seats before retrying; claims are never retried automatically.",
	"Missing readers fail instead of reporting an empty list. No seat release, provisioning, delegation or role grants are provided.",
	"Each command closes its connection. Connection-scoped claims end at disconnect; subsequent PLAYER calls require a server-durable binding from an admitted signed-in human credential.",
	"Exits: success 0; world refusal 2; usage, unavailable reader or connection error 1.",
].join("\n");
/** Adapter-owned pre-actor acquisition. Closing releases this invocation's world connections. */
export interface SeatAttachment { client: SeatOperationClient; close(): void }
export type OpenSeat = (signal: AbortSignal, connection: ResolvedConnection) => SeatAttachment | Promise<SeatAttachment>;

/** Node connector uses only explicit, already resolved player credentials. */
export function openCliSeat(connection: { url: string; db: string; token?: string }, signal: AbortSignal): SeatAttachment {
	const token = validateLocalCredential(connection.token);
	const registry = createWorldBindingRegistry();
	const close = () => registry.close();
	signal.addEventListener("abort", close, { once: true });
	if (signal.aborted) { close(); throw new OperationError("aborted", "Seat operation cancelled."); }
	return {
		client: createSeatOperationClient(createActorlessSeatPorts(registry), connection,
			{ token, leaseExpiresAt: localCredentialLeaseDeadline(token) }),
		close() { signal.removeEventListener("abort", close); close(); },
	};
}

/** Native command metadata shares parsing, validation, execution and cleanup with plugin verbs. */
export const seatCommand = {
	name: "seat",
	help: SEAT_HELP,
	create({ openSeat: open = (signal, connection) => openCliSeat(connection, signal) }: { readonly openSeat?: OpenSeat } = {}) {
		const acquire = async (_params: unknown, ctx: SkContext, signal: AbortSignal) => {
			const connection = ctx.resolveConnection();
			const attachment = await open(signal, connection);
			return { world: { kind: "per-call" as const, connection, client: attachment.client }, close: () => attachment.close() };
		};
		return defineGroup({ name: "seat", description: "Discover, claim and read back your own playable seats", children: [
			{ ...operationVerb(seatOperations.list, { acquire }), name: "list" },
			{ ...operationVerb(seatOperations.claim, { acquire, positionals: ["actor_id"] }), name: "claim" },
			{ ...operationVerb(seatOperations.held, { acquire }), name: "held" },
		] });
	},
};
