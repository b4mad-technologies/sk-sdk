import { parseSeatClaim } from "@spellkave/player-mcp/identity";
import { createActorlessSeatPorts, type WorldBindingRegistry } from "@spellkave/session";

/** Gateway-owned idle policy, shared by actorless seat and future map operations. */
export const GATEWAY_WORLD_BINDING_IDLE_MS = 5 * 60_000;

/** The runtime owns and closes the registry. This adapter holds no connection/cache state. */
export function createSeatProbes(registry: WorldBindingRegistry) {
	const ports = createActorlessSeatPorts(registry);
	return {
		ports,
		async probe(url: string, db: string, token: string, actorId?: string) {
			if (parseSeatClaim(token) === "invalid") throw new Error("invalid seat claim");
			return ports.findSeat({ url, db }, { token }, actorId);
		},
	};
}
