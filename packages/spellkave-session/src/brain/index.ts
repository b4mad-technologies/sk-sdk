import { asEntityRef, travelSessionForActor } from "@spellkave/sdk";
import {
	readActorCoLocation,
	readActorConditions,
	readActorPrincipals,
	readActorSnapshot,
		readManipulationContext,
	readParticipantSessionStatus,
	readPlaceTopology,
	readReactionOptionsForActor,
	readRecentTraces,
	readSelfIdentity,
	readWorldStatus,
	resolveEntityId,
	type SnapshotDb,
} from "@spellkave/sdk/readers";
import { Compile } from "typebox/schema";
import { contentFingerprint, queryHandle, queryRevision, stableHandle } from "../player/query-protocol.ts";
import {
	createPlayerFacingToolMap,
	currentDb,
	sceneTargetsForActor,
	type SpellkaveToolContext,
} from "../player/tools.ts";
import schema from "./brain-v2.schema.json" with { type: "json" };
import type * as Contract from "./schema-types.ts";

/** The brain v2 contract that the Spellkave NPC host implements. */
export const brainSchema = schema;

/**
 * One player seat's view at the beginning of a brain step.
 *
 * The snapshot includes your actor and body, the current turn or reaction,
 * visible traces, exits, the action palette and the prior decision outcome.
 * Copy references from this snapshot into your decision. Numeric actor, body,
 * edge, prompt and reaction IDs are decimal strings so all 64 bits survive
 * JavaScript and JSON round trips. Missing coordinates and inactive reactions
 * are null. The previous result may be absent on the first step.
 *
 * This contract is for NPC player seats. Dungeon master brains have no API here.
 */
export type Observation = Contract.Observation;

/**
 * One choice per step. Supply a stable, author-chosen `rule` that identifies
 * the branch of your brain that made the choice. The next observation echoes
 * it in `last`. Optional `note` carries a summary and scalar inputs for your
 * local decision log. The seat includes it in the returned decision.
 *
 * - `idle` waits without sending an action.
 * - `move` follows an offered exit by its `edge_id`.
 * - `manipulate` attempts a palette action against a disclosed target.
 *   For a prompt response, include its `occurrence_id`.
 * - `communicate` sends `dispatch_text` to a disclosed target with an offered action.
 * - `react` accepts or declines the offered `pending_id`.
 * - `end_turn` yields the current turn.
 */
export type Decision = Contract.Decision;

/** A player-seat NPC policy. Return a decision synchronously or asynchronously. */
export type Brain = (observation: Observation) => Decision | Promise<Decision>;

// TypeBox 1.1 evaluates array keywords on null in a nullable array type.
const definitions = JSON.parse(JSON.stringify(schema.$defs, (_key, value: unknown) => {
	if (typeof value !== "object" || value === null || !("type" in value) ||
		!Array.isArray(value.type) || !value.type.includes("array")) return value;
	const { type, ...keywords } = value;
	return { anyOf: type.map((kind) => (kind === "array" ? { ...keywords, type: kind } : { type: kind })) };
}));

const checkObservation = Compile({ $defs: definitions, $ref: "#/$defs/Observation" });
const checkDecision = Compile({ $defs: definitions, $ref: "#/$defs/Decision" });
function isValidDecision(value: unknown): boolean {
	return checkDecision.Check(value);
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
		throw new Error("Brain seat requires a visible actor, body and world tick");
	}
	const own = readActorSnapshot(db, actor);
	const session = readParticipantSessionStatus(db, actor);
	const palette = readManipulationContext(db, actor);
	const options = readReactionOptionsForActor(db, actor);
	const reaction = options[0];
	const sceneTargets = sceneTargetsForActor(db, actor);
	const nodes = new Map(readPlaceTopology(db).place_nodes.map((node) => [node.node_id, node]));
	const selfNode = nodes.get(own?.current_node_id);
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
			place_node_id: own?.current_node_id ?? null,
			place_graph_id: typeof selfNode?.place_graph_id === "string" ? selfNode.place_graph_id : null,
			cell: cell(selfNode),
			states: Object.fromEntries((own?.states ?? []).map((state) => [
				state.state_id,
				state.value_int ?? (state.value_kind === "bool" ? state.value === "true" : state.value),
			])),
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
			inscribed_by_ref: null,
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
	if (!offered) throw new Error(`Brain decision references an unoffered ${name}`);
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
				args.semantic_context = {
					occurrence_id: prompt.occurrence_id,
					source_ref: prompt.source_ref,
				};
			}
			return tools.manipulate.execute(call, { target_ref, action_id, args_json: JSON.stringify(args) });
		}
	}
}

function previous(rule: string, details: unknown): NonNullable<Observation["last"]> {
	type ActDetails = { failure_kind?: string; refusal_code?: string };
	const result = details as (ActDetails & {
		outcome?: string;
		receipt?: {
			outcome?: string;
			move?: ActDetails;
			manipulate?: ActDetails;
			communicate?: ActDetails;
			reaction?: ActDetails;
			advance?: ActDetails;
		};
	}) | undefined;
	const receipt = result?.receipt;
	const outcome = receipt?.outcome ?? result?.outcome;
	const verb = receipt?.move ?? receipt?.manipulate ?? receipt?.communicate ?? receipt?.reaction ?? receipt?.advance;
	const failure = verb ?? result;
	return {
		rule,
		outcome: outcome === "accepted" || outcome === "travelling" ? "accepted"
			: outcome === "unobserved" || !result ? "unobserved" : "rejected",
		failure_kind: failure?.failure_kind ?? null,
		refusal_code: failure?.refusal_code ?? null,
	};
}

export interface BrainSeat {
	/** Read a snapshot, ask the brain for one decision and dispatch it. Schedule calls serially. */
	step(): Promise<{ observation: Observation; decision: Decision; last: NonNullable<Observation["last"]> }>;
}

/**
 * Attach a brain to a player tool context with a configured actor and live readers.
 * The caller owns the connection and decides when to call `step`. Invalid or
 * unoffered decisions reject without sending a tool call.
 */
export function createBrainSeat(context: SpellkaveToolContext, decide: Brain): BrainSeat {
	const act = context.act;
	if (!act) throw new Error("Brain seat requires a configured actor");
	const seatBody = typeof act.actorId === "function" ? act.actorId() : act.actorId;
	const tools = createPlayerFacingToolMap({ ...context, act: { ...act, actorId: seatBody } });
	let last: Observation["last"] = null;
	let step = 0;
	let inFlight = false;
	return {
		async step() {
			if (inFlight) throw new Error("Brain seat already has a step in flight");
			inFlight = true;
			try {
				const { observation, reactionRevision, exitRevisions } = readObservation(currentDb(context), seatBody, step, last);
				if (!checkObservation.Check(observation)) throw new Error("Invalid brain observation");
				const decision = await decide(structuredClone(observation));
				if (!isValidDecision(decision)) throw new Error("Invalid brain decision");
				const pending = dispatch(tools, observation, reactionRevision, exitRevisions, decision);
				step++;
				const result = await pending;
				last = previous(decision.rule, result?.details);
				return { observation, decision, last };
			} finally {
				inFlight = false;
			}
		},
	};
}
