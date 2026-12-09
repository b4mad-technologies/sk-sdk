import type { HostCode } from "@spellkave/world-model";
import type { DbConnection } from "@spellkave/bindings";
import { reducerRejection } from "../../provenance";
import type { ActorId } from "../ids";

export type RReleaseActorFn = DbConnection["reducers"]["rReleaseActor"];

export interface ActorReleaseResult {
	status: "submitted" | "rejected" | "unobservable";
	/** Selected actor, or omitted for all bindings admitted by the caller's seat claim. */
	actor_id?: ActorId;
	reason?: string;
	host_code?: HostCode;
	refusal_code?: string;
	retryable?: boolean;
}

/**
 * Release the caller's bindings to one actor, or all eligible actors when actorId is omitted.
 * The server applies seat-claim restrictions, keeps presence-body bindings and releases
 * dependent bindings. No driver token is required. An acknowledged call is submitted;
 * it may select no bindings. Confirm the resulting bindings through actor_identity.
 */
export async function rReleaseActorWrapper(
	rReleaseActor: RReleaseActorFn,
	actorId?: ActorId,
): Promise<ActorReleaseResult> {
	const selected = actorId === undefined ? {} : { actor_id: actorId };
	try {
		await rReleaseActor({ actorId: actorId === undefined ? undefined : BigInt(actorId) });
		return { status: "submitted", ...selected };
	} catch (err) {
		const rejection = reducerRejection(err);
		return rejection === undefined
			? { status: "unobservable", ...selected, reason: String(err) }
			: { status: "rejected", ...selected, ...rejection, reason: rejection.reason ?? String(err) };
	}
}
