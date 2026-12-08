// Shared offline fixture for the resource/condition-delta builder tests
// (`world_events_builder_order.test.ts`, `world_events_builder_spend_source.test.ts`,
// `world_events_builder_attacker_name.test.ts`). Every mutable domain is a live
// array: a test pushes rows between `diffAndAdvance()` calls to simulate a
// world change landing in the subscription cache. Vocabulary is `test/…` only.
import { snapshotDbFromRows, type FixtureRow, type RowFixtureTables } from "../testing";
import type { SnapshotDb } from "../connection";
import { createWorldEventBuilder } from "../world-events/builder";

/** The builder's own actor. A numeric ref resolves to itself. */
export const ACTOR_ID = "1";

export interface DeltaFixture {
	db: SnapshotDb;
	sessionRows: FixtureRow<"session">[];
	participantRows: FixtureRow<"session_participant">[];
	resourceDeltaRows: FixtureRow<"event_resource_delta">[];
	conditionDeltaRows: FixtureRow<"event_condition_delta">[];
	entityRows: FixtureRow<"entity">[];
}

export function deltaFixture(): DeltaFixture {
	const sessionRows: FixtureRow<"session">[] = [];
	const participantRows: FixtureRow<"session_participant">[] = [];
	const resourceDeltaRows: FixtureRow<"event_resource_delta">[] = [];
	const conditionDeltaRows: FixtureRow<"event_condition_delta">[] = [];
	const entityRows: FixtureRow<"entity">[] = [];
	const parts: RowFixtureTables = {
		world_time: [{ tick: 1n }],
		entity_tag: [],
		entity_tag_coverage: [{ status: "complete", projectionVersion: 1 }],
		manifest_authored_entity_coverage: [{ status: "complete", projectionVersion: 1 }],
		manifest_authored_entity: [],
		session: sessionRows,
		session_participant: participantRows,
		turn_state: [],
		pending_resolution: [],
		pending_resolution_reactor: [],
		pending_stochastic_resolution: [],
		event_resource_delta: resourceDeltaRows,
		event_condition_delta: conditionDeltaRows,
		trace: [],
		entity: entityRows,
	};
	const db = snapshotDbFromRows(parts);
	return { db, sessionRows, participantRows, resourceDeltaRows, conditionDeltaRows, entityRows };
}

/** A builder over `db`, already primed (the first drain is always quiet). */
export function primedBuilder(db: SnapshotDb) {
	const builder = createWorldEventBuilder(
		() => db,
		() => ACTOR_ID,
	);
	builder.diffAndAdvance();
	return builder;
}

/** A hit-point delta on the actor's own body. `source` "" is ownerless. */
export function ownHit(eventId: bigint, source: string, newValue: number): FixtureRow<"event_resource_delta"> {
	return {
		eventId,
		entityId: 1n,
		resourceId: "test/hp",
		delta: -1n,
		newValue: BigInt(newValue),
		templateId: "test/strike/success",
		sourceEntityRef: source,
	};
}

/** A non-hit-point delta on the actor's own pool. */
export function ownPoolDelta(eventId: bigint, source: string, delta = -1): FixtureRow<"event_resource_delta"> {
	return {
		eventId,
		entityId: 1n,
		resourceId: "test/focus",
		delta: BigInt(delta),
		newValue: 3n,
		templateId: "test/focus/success",
		sourceEntityRef: source,
	};
}

export function ownXpGain(eventId: bigint, newValue: number): FixtureRow<"event_resource_delta"> {
	return {
		eventId,
		entityId: 1n,
		resourceId: "test/xp",
		delta: 50n,
		newValue: BigInt(newValue),
		templateId: "test/award/success",
		sourceEntityRef: "2",
	};
}

export function ownCondition(eventId: bigint, conditionId: string, source = "2"): FixtureRow<"event_condition_delta"> {
	return {
		eventId,
		entityId: 1n,
		conditionDefinitionId: conditionId,
		applied: true,
		sourceEntityRef: source,
	};
}

export function openSession(fixture: DeltaFixture): void {
	fixture.sessionRows.push({
		sessionId: 5n,
		sessionDefId: "arena",
		lifecycle: "active",
		currentActor: "1",
		stateJson: "{}",
		openedBy: "2",
	});
	fixture.participantRows.push({ sessionId: 5n, actorId: "1", ordinal: 0, joinedAt: 1n });
}
