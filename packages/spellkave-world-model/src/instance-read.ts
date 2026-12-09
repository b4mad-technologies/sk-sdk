// Browser-safe DTOs for spellkave_get / spellkave_describe (D-11). No runtime dependencies.

/** Coverage label for snapshots restricted to authored entities. */
export const AUTHORED_ENTITIES_ONLY = "authored_entities_only";

/**
 * Instance row families that can appear in an entity description’s related slices.
 */
export type OwnerInstanceRowKind =
	| "entities"
	| "actors"
	| "actor_spatial_locations"
	| "actor_capabilities"
	| "actor_equipment_slots"
	| "entity_containment"
	| "entity_tag"
	| "object_state";

/**
 * Instance lookup/list request with optional bundle, pattern, field selection and result
 * limit.
 */
export type OwnerGetInput = {
	kind: string;
	key?: string;
	bundle?: string;
	pattern?: string;
	fields?: string[];
	limit?: number;
};

/**
 * Entity description request addressed by kind and key, with optional bundle and result limit.
 */
export type OwnerDescribeInput = {
	kind: string;
	key: string;
	bundle?: string;
	limit?: number;
};

/**
 * Instance lookup result or explicit failure, optionally carrying caller-scoped source
 * evidence and bounded-match counts.
 */
export type OwnerGetAnswer =
	| {
			ok: true;
			source?: ScopedReadSource;
			kind: string;
			bundle?: string;
			tick: string;
			labels: readonly string[];
			row?: Record<string, unknown>;
			rows?: Record<string, unknown>[];
			match_count?: number;
			left_out?: number;
	  }
	| {
			ok: false;
			source?: ScopedReadSource;
			code:
				| "not_publisher"
				| "unknown_key"
				| "ambiguous_bundle"
				| "usage"
				| "reader_unavailable"
				| "not_found_in_scope";
			message: string;
	  };

/**
 * Entity description with related slices, container-chain termination and belongings, or an
 * explicit lookup/scope failure.
 */
export type OwnerDescribeAnswer =
	| {
			ok: true;
			source?: ScopedReadSource;
			kind: "entities";
			bundle?: string;
			tick: string;
			labels: readonly string[];
			row: Record<string, unknown>;
			slices: Partial<Record<OwnerInstanceRowKind, Record<string, unknown>[]>>;
			numeric_id: string;
			place?: string;
			container_chain: Array<{
				numeric_id: string;
				entity_key?: string;
				place?: string;
			}>;
			chain_end: { reason: "place" | "none" | "cycle" | "outside_read_scope"; numeric_id?: string };
			belonging: Array<{
				entity_key: string;
				numeric_id: string;
				name?: string;
				definition?: string;
				belongs_to_key?: string;
				belongs_to_numeric_id: string;
				relation: "containment" | "ownership" | "equipment";
			}>;
			match_count: number;
			left_out: number;
	  }
	| {
			ok: false;
			source?: ScopedReadSource;
			code:
				| "not_publisher"
				| "unknown_key"
				| "ambiguous_bundle"
				| "usage"
				| "reader_unavailable"
				| "not_found_in_scope";
			message: string;
	  };

/**
 * Synchronous instance lookup and description port.
 */
export interface OwnerInstanceRead {
	get(input: OwnerGetInput): OwnerGetAnswer;
	describe(input: OwnerDescribeInput): OwnerDescribeAnswer;
}

/**
 * Caller-scoped snapshot provenance: identity, world, epochs, tick and declared
 * authorization/coverage evidence. reads_as_publisher is always false.
 */
export interface ScopedReadSource {
	reads_as_publisher: false;
	identity: string;
	world: string;
	connection_epoch: number;
	source_epoch: number;
	tick: string;
	projection_version: number;
	authorized_scopes: readonly string[];
	read_depths?: readonly { binding_id: string; depth: "hidden" | "internal" }[];
	authorized_bundles?: readonly string[];
	coverage: Readonly<Record<string, string>>;
	labels: readonly string[];
}
/**
 * Asynchronous caller-scoped instance lookup and description port.
 */
export interface ScopedInstanceRead {
	get(input: OwnerGetInput): Promise<OwnerGetAnswer>;
	describe(input: OwnerDescribeInput): Promise<OwnerDescribeAnswer>;
}
/**
 * Instance read port accepting either synchronous owner composition or asynchronous scoped
 * composition.
 */
export type InstanceRead = OwnerInstanceRead | ScopedInstanceRead;
