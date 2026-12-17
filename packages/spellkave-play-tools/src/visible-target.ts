import { readActorSnapshot, readCurrentScene, resolveEntityId, type SnapshotDb } from "@spellkave/world-client/readers";
import type { EntityRef } from "@spellkave/world-client";

/** References are derived only from the same caller-visible scene used by scene/orient. */
export interface VisibleTarget {
	name: string;
	kind: "exit" | "place" | "self" | "actor" | "entity" | "item";
	reference: string;
	direction?: string;
	edge_id?: string;
}
export type TargetMode = "move" | "manipulate" | "sense";
type Candidate = VisibleTarget & { aliases: string[] };
const normalized = (name: string) => name.trim().toLowerCase();
const publicTarget = ({ aliases: _, ...target }: Candidate): VisibleTarget => target;

/** No retained scene or global entity/name lookup: construct candidates anew for each call. */
function visibleTargets(db: SnapshotDb, actorId: EntityRef, mode: TargetMode): Candidate[] {
	const scene = readCurrentScene(db, actorId);
	if (scene === null) return [];
	const candidates: Candidate[] = [];
	if (mode !== "move") {
		candidates.push({ name: scene.node_display_name || "Unnamed place", kind: "place",
			reference: mode === "sense" ? scene.node_id : `place_node:${scene.node_id}`,
			aliases: [scene.node_display_name] });
	}
	if (mode === "manipulate") {
		const selfId = resolveEntityId(db, actorId);
		if (selfId !== undefined) {
			const selfName = readActorSnapshot(db, actorId)?.entity_name ?? "";
			candidates.push({ name: selfName || "self", kind: "self", reference: `entity:${selfId}`,
				aliases: ["self", selfName] });
		}
	}
	for (const target of scene.targets) {
		if (mode === "manipulate") {
			if (target.kind !== "actor" && target.kind !== "entity") continue;
			const ref = `entity:${target.id}`;
			if (candidates.some(candidate => candidate.reference === ref)) continue;
			candidates.push({ name: target.label, kind: target.kind, reference: ref, aliases: [target.label] });
		} else if (target.kind === "exit" && typeof target.detail.to_node_id === "string") {
			const name = typeof target.detail.to_display_name === "string" ? target.detail.to_display_name : "";
			const direction = typeof target.detail.direction === "string" ? target.detail.direction : undefined;
			candidates.push({ name: name || direction || "Unnamed place", kind: mode === "move" ? "exit" : "place",
				reference: mode === "move" ? target.id : target.detail.to_node_id, edge_id: target.id,
				...(direction === undefined ? {} : { direction }), aliases: [name, direction ?? ""] });
		}
	}
	return candidates;
}

export function visiblePlaces(db: SnapshotDb, actorId: EntityRef): VisibleTarget[] {
	return visibleTargets(db, actorId, "sense").map(publicTarget);
}

/** One exact resolver for every surface and operation. Multiple aliases on ONE row match once. */
export function resolveVisibleTarget(db: SnapshotDb, actorId: EntityRef, mode: TargetMode, input: string) {
	const candidates = visibleTargets(db, actorId, mode);
	const name = normalized(input);
	// "self" is reserved, even when another observed entity happens to have that name.
	const matches = candidates.filter(candidate => name !== "" &&
		(mode === "manipulate" && name === "self" ? candidate.kind === "self"
			: candidate.aliases.some(alias => normalized(alias) === name)));
	const [match] = matches;
	if (matches.length === 1 && match !== undefined) return { status: "resolved" as const, input, target: publicTarget(match) };
	const status = matches.length > 1 ? "ambiguous" as const : "unknown" as const;
	const choices = (status === "ambiguous" ? matches : candidates).map(publicTarget);
	return { status, input, candidates: choices,
		reason: `${status === "ambiguous" ? "Ambiguous" : "Unknown"} visible target ${JSON.stringify(input)}. ${
			choices.length === 0 ? "No visible choices are available; read your scene again."
				: `Visible choices: ${choices.map(choice => `${choice.name}${choice.direction ? ` (${choice.direction})` : ""} [${choice.kind}: ${choice.reference}]`).join(", ")}. Use an existing reference to disambiguate.`}` };
}
