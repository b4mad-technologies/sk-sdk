// Per-reducer wrapper for r_actor_wake_up — connect-path perception seeding.
//
// The server reducer is idempotent and emits no provenance (it seeds
// observer_knowledge for the actor's current node). There is therefore no
// terminal signal to observe: this wrapper is fire-and-confirm. It reports
// "submitted" after acknowledgement, "rejected" for a known refusal, or
// "unobservable" if acknowledgement is lost. For confirmation, read
// observer_knowledge / observer_place_knowledge afterwards.

import type { DbConnection } from "@spellkave/bindings";
import { reducerRejection } from "../../provenance";
import type { EntityRef } from "../ids";
import { actorEntityId } from "./transport";

type RActorWakeUpFn = DbConnection["reducers"]["rActorWakeUp"];

/**
 * Result of submitting a wake-up request for one actor. Carries the refusal or host reason
 * when the request is rejected or cannot be observed.
 */
export interface ActorWakeUpResult {
	status: "submitted" | "rejected" | "unobservable";
	actor_id: EntityRef;
	reason?: string;
	host_code?: string;
	refusal_code?: string;
}

export async function rActorWakeUpWrapper(
	actorId: EntityRef,
	rActorWakeUp: RActorWakeUpFn,
): Promise<ActorWakeUpResult> {
	try {
		await rActorWakeUp({ actorId: actorEntityId(actorId) });
		return { status: "submitted", actor_id: actorId };
	} catch (err) {
		const rejection = reducerRejection(err);
		return rejection === undefined
			? { status: "unobservable", actor_id: actorId, reason: String(err) }
			: { status: "rejected", actor_id: actorId, reason: String(err), ...rejection };
	}
}
