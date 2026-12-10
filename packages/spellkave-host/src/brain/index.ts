import type { OperationContext } from "@spellkave/tool-contracts/operation";
import { asEntityRef, travelSessionForActor } from "@spellkave/world-client";
import {
	readActorCoLocation,
	readActorConditions,
	readActorPrincipals,
	readActorSnapshot,
	readActorStateValues,
	readManipulationContext,
	readParticipantSessionStatus,
	readPlaceTopology,
	readReactionOptionsForActor,
	readRecentTraces,
	readSelfIdentity,
	readWorldStatus,
	resolveEntityId,
	type SnapshotDb,
} from "@spellkave/world-client/readers";
import {
	contentFingerprint, queryHandle, queryRevision, stableHandle,
	createPlayerFacingToolMap, currentDb, sceneTargetsForActor,
	type SpellkaveToolContext,
} from "@spellkave/play-tools";
import { classifyActResult, isDecimalId } from "@spellkave/world-model";
import { isObservation, isDecision, type Observation, type Decision } from "@spellkave/tool-contracts/brain";
export type { Observation, Decision } from "@spellkave/tool-contracts/brain";

/** A player-seat policy. The caller owns connection and step scheduling. */
export type Brain = (observation: Observation) => Decision | Promise<Decision>;

/** An integer state cannot cross the JSON number boundary without losing precision. */
export class BrainStateRangeError extends RangeError {
	constructor(public readonly state_id: string, public readonly value: bigint) {
		super(`Brain state '${state_id}' is outside the safe JSON integer range: ${value}`);
		this.name = "BrainStateRangeError";
	}
}

/** A seat or brain validation failure, distinguishable without parsing its message.
 * Original errors thrown by a brain or dispatch are rethrown unchanged. */
export class BrainStepError extends Error {
	constructor(
		public readonly reason: "invalid_observation" | "invalid_decision" | "unoffered_reference" | "step_in_flight" | "seat_unavailable",
		message: string,
		public readonly reference_name?: string,
	) {
		super(message);
		this.name = "BrainStepError";
	}
}

function stateValues(db: SnapshotDb, actor: ReturnType<typeof asEntityRef>): Observation["self"]["states"] {
	return Object.fromEntries(Object.entries(readActorStateValues(db, actor)).map(([id, value]) => {
		if (typeof value !== "bigint") return [id, value];
		const number = Number(value);
		if (!Number.isSafeInteger(number)) throw new BrainStateRangeError(id, value);
		return [id, number];
	}));
}

function cell(node: Record<string, unknown> | undefined): readonly [number, number] | null {
	return node?.pos_present && typeof node.pos_x === "number" && typeof node.pos_y === "number"
		? [node.pos_x, node.pos_y]
		: null;
}

function readObservation(db: SnapshotDb, seatBody: string, step: number, last: Observation["last"]) {
	const actor = asEntityRef(seatBody);
	const entityId = resolveEntityId(db, actor);
	const principal = readActorPrincipals(db).find((row) => row.current_body === String(entityId));
	const world = readWorldStatus(db);
	if (entityId === undefined || !principal || !world || !Number.isSafeInteger(world.tick)) {
		throw new BrainStepError("seat_unavailable", "Brain seat requires a visible actor, body and world tick");
	}
	const own = readActorSnapshot(db, actor);
	const session = readParticipantSessionStatus(db, actor);
	const palette = readManipulationContext(db, actor);
	const options = readReactionOptionsForActor(db, actor);
	const reaction = options[0];
	const sceneTargets = sceneTargetsForActor(db, actor);
	const nodes = new Map(readPlaceTopology(db).place_nodes.map((node) => [node.node_id, node]));
	const selfNode = nodes.get(own?.place_node_id);
	const targetRef = `entity:${entityId}`;
	const observation: Observation = {
		view: reaction ? "reaction" : "turn",
		tick: world.tick,
		step,
		last,
		self: {
			actor_id: principal.actor_id,
			entity_id: String(entityId),
			target_ref: targetRef,
			place_node_id: own?.place_node_id ?? null,
			place_graph_id: typeof selfNode?.place_graph_id === "string" ? selfNode.place_graph_id : null,
			cell: cell(selfNode),
			states: stateValues(db, actor),
			tags: readSelfIdentity(db, actor).map(({ tag }) => tag),
			conditions: (own?.conditions ?? []).map((condition) => condition.condition_definition_id),
		},
		session: {
			in_session: session !== null,
			my_turn: session?.my_turn ?? false,
			travelling: travelSessionForActor(db, String(entityId)) !== null,
		},
		scene: {
			exits: sceneTargets.flatMap((exit) => {
				const to = exit.detail.to_node_id;
				if (exit.kind !== "exit" || typeof to !== "string") return [];
				const node = nodes.get(to);
				return [{
					edge_id: exit.id,
					to_node_id: to,
					place_graph_id: typeof node?.place_graph_id === "string" ? node.place_graph_id : null,
					to_cell: cell(node),
				}];
			}),
		},
		reaction: reaction ? { pending_id: String(reaction.pending_id) } : null,
		traces: readRecentTraces(db, 20).flatMap((trace) => trace.inscribed_by === null ? [] : [{
			trace_id: trace.trace_id,
			kind: trace.kind,
			inscribed_at: trace.inscribed_at,
			inscribed_by: trace.inscribed_by,
			inscribed_by_ref: isDecimalId(trace.inscribed_by) ? `entity:${trace.inscribed_by}` : null,
			payload: trace.payload,
		}]),
		palette: palette.status === "ready" ? {
			ready: true,
			actions: palette.actions.map((action) => ({
				action_id: action.action_id,
				display_name: action.display_name || null,
				niche_ids: action.niche_requirements.map(({ niche_id }) => niche_id),
				self_only: action.self_only,
				self_eligible: action.self_eligible,
			})),
			targets: palette.targets.flatMap((target) => {
				const kind = target.target_ref.split(":", 1)[0];
				switch (kind) {
					case "entity": case "item": case "place_node": case "place_edge":
					case "location": case "world": case "place_node_set":
						const location = kind === "entity"
							? readActorCoLocation(db, asEntityRef(target.target_ref))?.actor_spatial_location ?? null
							: kind === "place_node" ? target.target_ref.slice("place_node:".length) : null;
						return [{
							target_ref: target.target_ref,
							kind,
							niche_ids: target.niche_ids,
							tags: target.tags,
							place_node_id: location,
							cell: location === null ? null : cell(nodes.get(location)),
							conditions: kind === "entity"
								? (readActorConditions(db, asEntityRef(target.target_ref)) ?? []).map((row) => row.condition_definition_id)
								: [],
						}];
					default:
						return [];
				}
			}),
			prompts: (palette.prompts ?? []).map((prompt) => ({
				consumed: prompt.consumed,
				occurrence_id: prompt.occurrence_id,
				prompt_def_id: prompt.prompt_def_id,
				response_action_ids: prompt.response_action_ids,
				source_ref: prompt.source_ref,
			})),
		} : { ready: false, actions: [], targets: [], prompts: [] },
	};
	return {
		observation,
		reactionRevision: queryRevision("reaction", options),
		exitRevisions: new Map(sceneTargets.filter((target) => target.kind === "exit").map((target) => [target.id, contentFingerprint(target)])),
	};
}

function requireOffer(offered: unknown, name: string): asserts offered {
	if (!offered) throw new BrainStepError("unoffered_reference", `Brain decision references an unoffered ${name}`, name);
}

function dispatch(
	tools: ReturnType<typeof createPlayerFacingToolMap>,
	observation: Observation,
	reactionRevision: string,
	exitRevisions: ReadonlyMap<string, string>,
	decision: Decision,
) {
	const call = `brain:${observation.step}`;
	switch (decision.kind) {
		case "idle":
			return;
		case "end_turn":
			return tools.endTurn.execute(call, {});
		case "move": {
			const rev = exitRevisions.get(decision.edge_id);
			requireOffer(rev, "exit");
			return tools.move.execute(call, {
				rev,
				handle: stableHandle("scene", `exit:${decision.edge_id}`),
			});
		}
		case "react":
			requireOffer(observation.reaction?.pending_id === decision.pending_id, "reaction");
			return tools.reactOption.execute(call, {
				rev: reactionRevision,
				handle: queryHandle("reaction", 0),
				response_intent: decision.response_intent,
			});
		case "communicate":
		case "manipulate": {
			const { target_ref, action_id } = decision;
			const action = observation.palette.actions.find((entry) => entry.action_id === action_id);
			requireOffer(action, "palette action");
			requireOffer(
				target_ref === observation.self.target_ref
					? action.self_eligible
					: !action.self_only && observation.palette.targets.some((entry) => entry.target_ref === target_ref),
				"palette target",
			);
			if (decision.kind === "communicate") {
				return tools.communicate.execute(call, { target_ref, action_id, dispatch_text: decision.dispatch_text });
			}
			const args: Record<string, unknown> = {};
			if (decision.dispatch_text != null) args.dispatch_text = decision.dispatch_text;
			if (decision.occurrence_id != null) {
				const prompt = observation.palette.prompts.find((entry) =>
					entry.occurrence_id === decision.occurrence_id && !entry.consumed &&
					entry.response_action_ids.includes(action_id) && entry.source_ref === target_ref,
				);
				requireOffer(prompt, "prompt response");
			}
			return tools.manipulate.execute(call, { target_ref, action_id, args_json: JSON.stringify(args), ...(decision.occurrence_id == null ? {} : { occurrence_id: decision.occurrence_id }) });
		}
	}
}

function previous(rule: string, details: unknown): NonNullable<Observation["last"]> {
	const result = classifyActResult(details);
	return {
		rule, outcome: result.outcome,
		host_code: result.kind === "rejected" ? result.host_code ?? null : null,
		failure_kind: result.kind === "rejected" ? result.failure_kind ?? null : null,
		refusal_code: result.kind === "rejected" ? result.refusal_code ?? null : null,
	};
}

/** A caller-stepped player brain with one decision in flight at a time. */
export interface BrainSeat {
	/** Read a snapshot, ask the brain for one decision and dispatch it. Schedule calls serially. */
	step(): Promise<{ observation: Observation; decision: Decision; last: NonNullable<Observation["last"]> }>;
}

/**
 * Attach a brain to a player tool context with a configured actor and live readers.
 * The caller owns the connection and decides when to call `step`. Invalid or
 * unoffered decisions reject without sending a tool call.
 */
export function createBrainSeat(invocation: OperationContext<"session", SpellkaveToolContext>, decide: Brain): BrainSeat {
	const context = invocation.world.client;
	const act = context.act;
	if (!act) throw new BrainStepError("seat_unavailable", "Brain seat requires a configured actor");
	const seatBody = typeof act.actorId === "function" ? act.actorId() : act.actorId;
	const tools = createPlayerFacingToolMap({ ...invocation, world: { ...invocation.world, client: { ...context, act: { ...act, actorId: seatBody } } } });
	let last: Observation["last"] = null;
	let step = 0;
	let inFlight = false;
	return {
		async step() {
			if (!Number.isSafeInteger(step)) throw new BrainStepError("invalid_observation", "Brain step counter exceeds safe integer range");
			if (inFlight) throw new BrainStepError("step_in_flight", "Brain seat already has a step in flight");
			inFlight = true;
			try {
				const { observation, reactionRevision, exitRevisions } = readObservation(currentDb(context), seatBody, step, last);
				if (!isObservation(observation)) throw new BrainStepError("invalid_observation", "Invalid brain observation");
				const proposed = await decide(structuredClone(observation));
				let decision: unknown;
				try {
					decision = structuredClone(proposed);
				} catch {
					throw new BrainStepError("invalid_decision", "Brain decision must be cloneable");
				}
				if (!isDecision(decision)) throw new BrainStepError("invalid_decision", "Invalid brain decision");
				const pending = dispatch(tools, observation, reactionRevision, exitRevisions, decision);
				step++;
				let result: Awaited<typeof pending>;
				try {
					result = await pending;
				} catch (error) {
					last = previous(decision.rule, undefined);
					throw error;
				}
				last = previous(decision.rule, result?.details);
				return { observation, decision, last: structuredClone(last) };
			} finally {
				inFlight = false;
			}
		},
	};
}
