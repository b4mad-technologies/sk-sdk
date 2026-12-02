/** Advisory local exposure; reducer admission remains authoritative. */
import { asEntityRef, type EntityRef, readLiveRows, connectionIdentity } from "@spellkave/sdk";
import type { PaceTimePort } from "./pace-time";

export const presenceActRequiredTables = [
	"config",
	"world_time",
	"actor",
	"visible_actor_identity",
	"visible_role_binding",
	"visible_capability",
	"role_definition",
	"role_aggregation",
	"affordance_template",
] as const;

/** Bodies owned by this caller with a live binding grant for an authored act. */
export function presenceActBodies(port: PaceTimePort): EntityRef[] {
	const conn = port.connection;
	const identity = connectionIdentity(conn)?.toHexString();
	const publisher = readLiveRows(conn, "config")[0]?.operatorIdentity.toHexString();
	if (!identity || !publisher || identity === publisher) return [];
	const owned = new Set(
		readLiveRows(conn, "visibleActorIdentity")
			.filter((row) => row.identity.toHexString() === identity)
			.map((row) => row.actorId),
	);
	const bodies = new Set(
		readLiveRows(conn, "actor")
			.filter((row) => owned.has(row.actorId))
			.map((row) => row.currentBody),
	);
	const tick = readLiveRows(conn, "worldTime")[0]?.tick;
	if (tick === undefined) return [];
	const templates = new Set(
		readLiveRows(conn, "affordanceTemplate")
			.map((row) => row.capabilityId)
			.filter((id) => id.startsWith("frontier.")),
	);
	const roles = readLiveRows(conn, "roleDefinition");
	const aggregations = readLiveRows(conn, "roleAggregation");
	const capabilities = readLiveRows(conn, "visibleCapability");
	return readLiveRows(conn, "visibleRoleBinding")
		.filter((binding) => {
			if (
				!bodies.has(binding.presenceEntityId) ||
				binding.realisedAtTick === undefined ||
				(binding.expiresAtTick !== undefined &&
					binding.expiresAtTick !== 0n &&
					tick >= binding.expiresAtTick)
			)
				return false;
			const role = roles.find((row) => row.roleId === binding.roleId);
			if (!role) return false;
			const ids = new Set([
				...role.capabilityIds,
				...aggregations
					.filter((row) => row.roleId === binding.roleId)
					.flatMap((row) => row.capabilityIds),
			]);
			return capabilities.some(
				(grant) =>
					grant.entityId === binding.presenceEntityId &&
					grant.source === `role_binding:${binding.bindingId}` &&
					ids.has(grant.capabilityId) &&
					templates.has(grant.capabilityId) &&
					grant.grantedAtTick <= tick &&
					(grant.expiresAtTick === undefined || tick < grant.expiresAtTick),
			);
		})
		.map((binding) => asEntityRef(`entity:${binding.presenceEntityId}`));
}

/**
 * Reports whether the caller currently controls a presence with a live binding grant for
 * an authored action. This check is based on the visible connection snapshot.
 */
export function hasPresenceActAuthority(port: PaceTimePort): boolean {
	return presenceActBodies(port).length > 0;
}
