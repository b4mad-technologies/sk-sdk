import type { ActorlessSeatPorts } from "@spellkave/session";

/** Pure routing tests must provide every world operation; an accidental fallback fails locally. */
export function unusedSeatPorts(): ActorlessSeatPorts {
	const unexpected = async (): Promise<never> => { throw new Error("Unexpected world seat operation"); };
	return { snapshot: unexpected, findSeat: unexpected, heldSeats: unexpected, claim: unexpected };
}
