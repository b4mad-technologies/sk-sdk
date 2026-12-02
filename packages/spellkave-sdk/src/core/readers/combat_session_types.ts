import type { SessionSnapshot } from "./session";

/**
 * One participant in the combat roster with display identity, turn and defeat flags, and
 * health and position when available.
 */
export interface CombatRosterEntry {
	actorId: string;
	name: string;
	hp?: number;
	defeated: boolean;
	isCurrent: boolean;
	isHero: boolean;
	nodeId?: string;
	cell?: { x: number; y: number };
}

/**
 * One displayed tactical cell with grid coordinates and the participant IDs currently
 * occupying it.
 */
export interface CombatGridCell {
	nodeId: string;
	x: number;
	y: number;
	occupants: string[];
}

/**
 * An edge offered in the tactical grid, with its destination, direction, displayed cost,
 * and blocking state.
 */
export interface CombatMove {
	edgeId: string;
	toNodeId: string;
	direction: string;
	label: string;
	costCells: number;
	blocked: boolean;
}

/**
 * The combat view’s latest explanatory line, categorized as an event, rejection, or
 * absence of feedback.
 */
export interface CombatFeedback {
	text: string;
	kind: "event" | "rejection" | "none";
}

/**
 * A participant-oriented combat snapshot showing whose turn it is, roster details,
 * available grid projection, and recent feedback.
 */
export interface CombatSessionView {
	session: SessionSnapshot;
	roster: CombatRosterEntry[];
	currentActorName: string;
	nextActorName: string | null;
	isHeroTurn: boolean;
	waitingReason: string | null;
	grid: {
		graphId: string;
		anchorNodeId: string;
		width: number;
		height: number;
		cells: CombatGridCell[];
		moves: CombatMove[];
	} | null;
	feedback: CombatFeedback;
}
