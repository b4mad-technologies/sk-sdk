import { Type } from "typebox";
import { isOperationError, defineOperation, OperationError, type OperationContext } from "@spellkave/tool-contracts/operation";

/** Read port of a tutorial check: publisher SQL plus the identity that is reading. */
export interface TutorialWorldReader {
	readonly identity: string;
	query(sql: string): Promise<Record<string, unknown>[]>;
}
/** One condition of a tutorial's end state, with what the world showed. */
export interface TutorialCheck { readonly name: string; readonly pass: boolean; readonly detail: string }
/** The machine-readable verdict; `pass` is true only when every check passes. */
export interface TutorialCheckResult { readonly tutorial: string; readonly pass: boolean; readonly checks: readonly TutorialCheck[] }

type Row = Record<string, unknown>;
const hex = (identity: unknown) => String(identity).toLowerCase().replace(/^0x/, "");
const variant = (value: unknown) => String((value as { tag?: unknown } | undefined)?.tag).toLowerCase();
function id(value: unknown): string {
	if (typeof value !== "bigint" && !(typeof value === "number" && Number.isSafeInteger(value))) throw new Error("The world returned a malformed id.");
	return String(value);
}

/**
 * Seated player: a primary, person-provenance binding of an identity other than the reader's, so
 * the author's own presence and service-driven NPCs do not count. Accepted move: a succeeded
 * affordance evaluation (move, manipulate or sense) that such a player made with their own body.
 */
async function firstWorld(world: TutorialWorldReader): Promise<TutorialCheck[]> {
	const self = hex(world.identity);
	const players = (await world.query("SELECT * FROM raw_actor_identity"))
		.filter(row => row.role === "primary" && variant(row.provenance) === "person" && hex(row.identity) !== self);
	let accepted = 0, refused = 0;
	for (const player of players) {
		const actors: Row[] = await world.query(`SELECT current_body FROM actor WHERE actor_id = ${id(player.actor_id)}`);
		for (const actor of actors) {
			const evaluations = (await world.query(`SELECT * FROM raw_evaluation_provenance WHERE owner_body_entity_id = ${id(actor.current_body)}`))
				.filter(row => variant(row.kind) === "affordance" && hex(row.acting_identity) === hex(player.identity));
			for (const row of evaluations) {
				if (variant(row.status) === "succeeded") accepted += 1;
				else refused += 1;
			}
		}
	}
	return [
		{ name: "seated_player", pass: players.length > 0,
			detail: players.length > 0 ? `${players.length} player binding(s) found.`
				: "No player is seated: no identity other than this profile's holds a primary person binding. Create one with sk player create." },
		{ name: "accepted_move", pass: accepted > 0,
			detail: accepted > 0 ? `${accepted} accepted move(s) by a seated player.`
				: `No accepted move by a seated player (${refused} not accepted). Let the player agent take an action.` },
	];
}

/** The recipe's Leave a mark action inscribes this kind at garden/clearing/start. */
async function firstPlace(world: TutorialWorldReader): Promise<TutorialCheck[]> {
	const marks = (await world.query("SELECT kind FROM raw_trace"))
		.filter(row => row.kind === "garden/mark");
	return [{ name: "mark_trace", pass: marks.length > 0,
		detail: marks.length > 0 ? `${marks.length} garden/mark trace(s) found.`
			: "No garden/mark trace found. Use Leave a mark at garden/clearing/start as the player." }];
}

/** Look for the chapter's grants on the authored Cell, even after the player has used them. */
function cellAbilities(...abilities: string[]) {
	return async (world: TutorialWorldReader): Promise<TutorialCheck[]> => {
		const entities = await world.query("SELECT manifest_key, bundle_id, entity_id FROM raw_manifest_authored_entity");
		const cell = entities.find(row => row.bundle_id === "first_cell" && row.manifest_key === "first_cell:first_cell/cell");
		if (cell === undefined) return [{ name: "cell", pass: false, detail: "Place the Cell in the Pool first." }];
		const grants = await world.query(`SELECT capability_id FROM raw_capability WHERE entity_id = ${id(cell.entity_id)}`);
		return abilities.map(name => {
			const pass = grants.some(row => row.capability_id === `first_cell/${name}`);
			return { name, pass, detail: pass ? `The Cell has ${name}.` : `Grant ${name} to the Cell.` };
		});
	};
}

/** Check the authored route, including the missing shortcut, independently of play. */
async function currents(world: TutorialWorldReader): Promise<TutorialCheck[]> {
	const graph = "first_cell/pool_graph";
	const pool = graph + "/pool", vent = graph + "/warm_vent", shallow = graph + "/shaded_shallow";
	const edges = await world.query("SELECT from_node_id, to_node_id FROM raw_place_edge");
	const connects = (from: string, to: string) => edges.some(row => row.from_node_id === from && row.to_node_id === to);
	const roundTrips = [vent, shallow].every(node => connects(pool, node) && connects(node, pool));
	const viaPool = !connects(vent, shallow) && !connects(shallow, vent);
	return [
		{ name: "round_trips", pass: roundTrips, detail: roundTrips ? "Both neighbours have return currents." : "Check both directions between the Pool and each neighbour." },
		{ name: "no_shortcut", pass: viaPool, detail: viaPool ? "No direct current joins the outer places." : "Remove the direct current between Warm Vent and Shaded Shallow." },
	];
}

/** One entry per tutorial; the key is the `tutorial_id` of its page. */
const TUTORIAL_CHECKS: ReadonlyMap<string, (world: TutorialWorldReader) => Promise<TutorialCheck[]>> = new Map([
	["first-world", firstWorld],
	["first-place", firstPlace],
	["first-meal", cellAbilities("feed")],
	["currents", currents],
	["food-particles", cellAbilities("absorb")],
	["sensing", cellAbilities("smell")],
	["harm-and-shelter", cellAbilities("bask", "rest", "coat")],
]);
/** Ids accepted by `sk tutorial check`. */
export const TUTORIAL_IDS: readonly string[] = [...TUTORIAL_CHECKS.keys()];

/** Return the check of a tutorial, or refuse the id before any connection is opened. */
export function tutorialCheck(tutorial: string): (world: TutorialWorldReader) => Promise<TutorialCheck[]> {
	const check = TUTORIAL_CHECKS.get(tutorial);
	if (check === undefined) throw new OperationError("configuration", `Unknown tutorial ${JSON.stringify(tutorial)}. Known tutorials: ${TUTORIAL_IDS.join(", ")}.`);
	return check;
}

/** Read a world and decide whether it shows a tutorial's end state. A failed check is a value, not an error. */
export const tutorialCheckOperation = defineOperation({
	world: "per-call", name: "tutorial-check", description: "Check whether a world shows a tutorial's end state",
	parameters: Type.Object({ tutorial: Type.String() }, { additionalProperties: false }),
	async run({ tutorial }, { world, signal }: OperationContext<"per-call", TutorialWorldReader>) {
		const check = tutorialCheck(tutorial);
		let checks: TutorialCheck[];
		try { checks = await check(world.client); }
		catch (error) {
			if (signal.aborted) throw new OperationError("aborted", "Operation cancelled.");
			throw isOperationError(error) ? error : new OperationError("connection", `Cannot read the world: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
		}
		const value: TutorialCheckResult = { tutorial, pass: checks.every(entry => entry.pass), checks };
		return { kind: "ok", value };
	},
});
