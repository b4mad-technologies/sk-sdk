import type { SessionSnapshot } from "./session";

/**
 * Combat display entry for a participant body, including turn/hero/defeat flags and optional
 * visible health, node and grid position.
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
 * Resolved combat grid coordinate with its place-node identifier and occupying body
 * identifiers.
 */
export interface CombatGridCell {
	nodeId: string;
	x: number;
	y: number;
	occupants: string[];
}

/**
 * Combat movement display candidate with destination, label, cell cost and a blocked flag.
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
 * Latest combat feedback text classified as a world event, rejection or no feedback.
 */
export interface CombatFeedback {
	text: string;
	kind: "event" | "rejection" | "none";
}

/**
 * Display-oriented combat projection combining session, roster, turn/waiting status, optional
 * grid and feedback.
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
