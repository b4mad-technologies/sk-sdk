import { STRICT_REDUCERS } from "./core/world-contract/strict-reducers.ts";
// SpacetimeDB connection lifecycle for SDK clients.
//
// Wraps the generated TypeScript bindings in a small typed seam so the rest
// of the extension code can subscribe, snapshot, and disconnect without
// re-spelling the SDK's builder chain at every callsite. Stays well inside
// ADR-0009 D-2 wrapper discipline by limiting itself to:
//   * connection lifecycle (build / disconnect)
//   * the canonical first-slice subscription set
//   * a `snapshot()` that copies live tables into the actor/movement reader
//     shapes consumed by `src/core/{actor,movement}.ts`
//
// Reducer invocation lives in `tool.ts` next to the LLM tool definition so
// this file stays read-side only.

// Generated bindings ship as the workspace `@spellkave/bindings` package
// (source-of-truth produced by `just generate`); session hosts consume the
// barrel export rather than reaching into the file layout.
import { DbConnection, type SubscriptionHandle } from "@spellkave/bindings";
// `@spellkave/world-model` is zero-dep and browser-gated (see the package's
// own header) — this is the one new edge B1/B2 add to the SDK's package
// graph, per `ledger/designs/session-owns-the-world-event-cursor.md`.
import { createWorldEventFanout, type WorldEventFanout } from "@spellkave/world-model";

import type {
	ActorSpatialLocationRow,
	EvaluationProvenanceRow,
	PlaceEdgeRow,
	PlaceNodeRow,
	WorldTimeRow,
} from "./binding_rows";
import type { LiveActorReader } from "./core/actor";
import {
	BindingDriftError,
	BindingShapeError,
	compareServedShape,
	fetchModuleVersion,
	fetchServerSchema,
} from "./core/binding_drift";
import { CONNECT_TOKEN_ENV } from "./core/credential.ts";
import { asEntityId, type EntityId } from "./core/ids";
import { KERNEL_CONTRACT, KERNEL_CONTRACT_EPOCH } from "./core/kernel_contract.generated";
import type { LiveMovementReader } from "./core/movement";
import { type ProvenanceBufferConfig, ProvenanceRingBuffer } from "./core/provenance_buffer";
import {
	CONTRACT_SHAPE_MISMATCH,
	emitShapeMismatches,
	shapeMismatchFields,
	type ShapeMismatchEmitter,
	unreportedShapeMismatches,
} from "./core/shape_telemetry";
import { TickIntervalEstimator } from "./core/tick_cadence";
import { readLiveSnapshot } from "./live-connection";
import { MANIFEST_APPLY_WAIT_TABLES } from "./manifest-apply";
import {
	CONNECTION_BASELINE,
	getRegisteredReaderTables,
	READER_SCOPED_TABLES,
	type ReaderManifest,
	STRICT_TABLES,
} from "./reader-manifest";
import type { SnapshotDb } from "./snapshot";
import { createWorldEventBuilder } from "./world-events/builder.ts";

export {
	CONNECTION_BASELINE,
	defaultReaderManifest,
	findUndeclaredBaselineTables,
	getRegisteredReaderTables,
	READER_SCOPED_TABLES,
	type ReaderManifest,
	type RequiredTables,
	registerReaderManifest,
	STRICT_TABLES,
	SUBSCRIBED_TABLES,
	type TableName,
} from "./reader-manifest";
export {
	type SnapshotDb,
	type SnapshotFixtureTables,
	snapshotDbFromFixture,
} from "./snapshot";

type PromiseWithResolversResult<T> = {
	promise: Promise<T>;
	resolve: (value: T | PromiseLike<T>) => void;
	reject: (reason?: unknown) => void;
};

function ensurePromiseWithResolvers(): void {
	const PromiseCtor = Promise as PromiseConstructor & {
		withResolvers?: <T>() => PromiseWithResolversResult<T>;
	};
	if (typeof PromiseCtor.withResolvers === "function") return;

	PromiseCtor.withResolvers = <T>() => {
		let resolve!: (value: T | PromiseLike<T>) => void;
		let reject!: (reason?: unknown) => void;
		const promise = new Promise<T>((resolveFn, rejectFn) => {
			resolve = resolveFn;
			reject = rejectFn;
		});
		return { promise, resolve, reject };
	};
}

// The raw_* tables (raw_evaluation_provenance, raw_target_condition,
// raw_object_state, raw_world_event, raw_entity_tag, arbitration context and
// autonomy jobs) are private server state. Clients subscribe the per-caller
// views of the plain names instead (ADR-0175).
/**
 * Private raw table names excluded from generic SELECT-* subscriptions. Live readers use the
 * caller-filtered views instead.
 */
export const FILTERED_SUBSCRIPTION_TABLES = [
	"raw_manifest_authored_entity",
	"raw_entity_tag",
	"raw_autonomy_job",
	"raw_arbitration_request",
	"raw_arbitration_response",
	"raw_arbitration_rejection",
	"raw_arbitration_fallback",
	"raw_actor_identity",
	"raw_actor_driver_control",
	"raw_actor_control_transition",
	"raw_control_continuation",
	"raw_control_continuation_refusal",
	"raw_event_steering",
	"raw_evaluation_provenance",
	"raw_object_state",
	"raw_target_condition",
	// sk-jay0.6.15.56.16.12.5.2.1: the turn singleton is private; a caller
	// reads `turn_state` (its own session's rotation only).
	"raw_turn_state",
	"raw_world_event",
] as const;

/**
 * Compute the SELECT-* subscribe set: CONNECTION_BASELINE ∪ reader-union,
 * minus any tables that use filtered subscriptions.
 * Falls back to READER_SCOPED_TABLES when registry is empty so Phase 1
 * behavior is preserved until Phase 2 readers register their manifests.
 */
export function buildSubscribeSet(manifests?: readonly ReaderManifest[]): string[] {
	const readerTables =
		manifests === undefined
			? [...READER_SCOPED_TABLES, ...getRegisteredReaderTables()]
			: manifests.flatMap((manifest) => manifest.requiredTables);
	const optional = new Set<string>(OPTIONAL_SATELLITE_TABLES);

	return Array.from(new Set([...CONNECTION_BASELINE, ...readerTables])).filter(
		(t) => !t.startsWith("raw_") &&
			!(FILTERED_SUBSCRIPTION_TABLES as readonly string[]).includes(t) && !optional.has(t),
	);
}

/**
 * Public catalog satellites a module may predate. Each is subscribed only when
 * the live server surface lists it, so new bindings still connect to an older
 * module. `session_turn_eligibility`: ADR-0143 D-5 (the live author target
 * reconstructs `session_definitions.turn_eligibility_pred` from it).
 */
export const OPTIONAL_SATELLITE_TABLES = [
	"condition_definition_description",
	"session_turn_eligibility",
	// ADR-0149: the export view. A module published before this change does
	// not list it. Subscribing it unconditionally would fail that connect.
	"observed_container_content",
	"observed_container_coverage",
	"manifest_export_result",
	"clock_pacer",
	"event_pace_time",
	"manifest_apply_provenance",
	"manipulation_contract",
] as const;

/**
 * Builds the required reader subscription set and adds optional catalog satellites only when
 * the served module advertises them.
 */
export function subscribeSetForSurface(
	serverSurface: { tables: readonly string[] },
	manifests?: readonly ReaderManifest[],
): string[] {
	const optional = new Set<string>(OPTIONAL_SATELLITE_TABLES);
	const tables = buildSubscribeSet(manifests).filter((table) => !optional.has(table));
	for (const satellite of OPTIONAL_SATELLITE_TABLES) {
		if (serverSurface.tables.includes(satellite) && !tables.includes(satellite)) {
			tables.push(satellite);
		}
	}
	return tables;
}

/**
 * Low-level SDK connection target, actor-filtered provenance identifier, credential and
 * subscription settings. Hosts should enter through the authenticated session boundary rather
 * than resolving credentials here.
 */
export interface ConnectArgs {
	url: string;
	db: string;
	/** Auth token. `undefined` permits the host's SPELLKAVE_CONNECT_TOKEN
	 * default; `null` explicitly connects anonymously. */
	token: string | null | undefined;
	/** The in-world actor id bound to this session. Used for filtered provenance subscriptions. */
	connectedActorId: string;
	/** Optional JSONL diagnostic sink (D-C). Called with structured log lines.
	 *  Defaults to `console.warn(JSON.stringify(line))` when omitted. */
	onDiagnostic?: (line: object) => void;
	/** Optional host telemetry delivery; errors never prevent connection. */
	onShapeMismatch?: ShapeMismatchEmitter;
	/** Ring buffer size config (D3). Defaults: connectedCap=512, perSubjectCap=200. */
	provenanceBufferSize?: Partial<ProvenanceBufferConfig>;
	/** Optional reader profile for callers that only need a narrowed live-cache slice. */
	readerManifests?: readonly ReaderManifest[];
	/**
	 * Connect-time shape check mode (sk-jay0.7.389.3). `"strict"` (default:
	 * CI, tests, local dev): throw {@link BindingShapeError} when the served
	 * world module breaks a consumed row or reducer shape. `"warn"` (hosted
	 * apps and services opt in explicitly): connect anyway and emit one
	 * `contract_shape_mismatch` diagnostic per mismatch, plus optional host delivery through
	 * `onShapeMismatch`. See
	 * {@link resolveShapeCheck} for the global and environment fallbacks.
	 */
	shapeCheck?: ShapeCheckMode;
}

export type ShapeCheckMode = "strict" | "warn";

/**
 * The shape-check mode: the `shapeCheck` option; else `globalThis.SPELLKAVE_SHAPE_CHECK`
 * (a browser app sets it at start-up from its build configuration, e.g. Play's
 * `VITE_SPELLKAVE_SHAPE_CHECK`); else the `SPELLKAVE_SHAPE_CHECK` environment
 * variable where a process env exists. Only the exact value `"warn"` relaxes
 * it; anything else, absence included, is `"strict"`.
 */
export function resolveShapeCheck(option: ConnectArgs["shapeCheck"]): ShapeCheckMode {
	const g = globalThis as {
		SPELLKAVE_SHAPE_CHECK?: unknown;
		process?: { env?: Record<string, string | undefined> };
	};
	const sources: [string, unknown][] = [
		["connect({ shapeCheck })", option],
		["globalThis.SPELLKAVE_SHAPE_CHECK", g.SPELLKAVE_SHAPE_CHECK],
		["SPELLKAVE_SHAPE_CHECK", g.process?.env?.SPELLKAVE_SHAPE_CHECK],
	];
	for (const [source, value] of sources) {
		if (value === undefined || value === null || value === "") continue;
		if (value === "strict" || value === "warn") return value;
		throw new ShapeCheckConfigError(source, value);
	}
	return "strict";
}

/** An unknown shape-check mode: a configuration error in every mode, never a guess. */
export class ShapeCheckConfigError extends Error {
	constructor(source: string, value: unknown) {
		super(`${source} must be "strict" or "warn", got ${JSON.stringify(value)}`);
		this.name = "ShapeCheckConfigError";
	}
}

/**
 * An SDK connection with initial subscription readiness, authenticated handshake values,
 * live-cache access and connection-owned provenance/event state. disconnect ends this
 * transport; it does not reconnect automatically.
 */
export interface SpellkaveSession {
	readonly grantProtocolSupported?: boolean;
	readonly handOverProtocolSupported?: boolean;
	conn: DbConnection;
	/** Resolves on first `onApplied`; rejects if the connection ends before then. */
	ready: Promise<void>;
	disconnect(): void;
	/** Per-session tick-interval estimator (D7). Updated on every world_time mutation. */
	estimator: TickIntervalEstimator;
	/** Latest world_time.tick from the live cache; 0n if cache empty (Phase 5.2 fails-closed on this). */
	currentWorldTick(): bigint;
	/** The in-world actor id bound at connect time. */
	readonly connectedActorId: string;
	/** Identity returned by the SDK authentication callback for this connection. */
	readonly authenticatedIdentity: DbConnection["identity"];
	/** Token returned by the SDK authentication callback for this connection. */
	readonly authenticatedToken: string | undefined;
	/** Per-session provenance ring buffer (D3). Populated via onInsert hooks. */
	readonly provenanceBuffer: ProvenanceRingBuffer;
	/** True when the published module lists `manifest_export_result`. */
	readonly exportViewSubscribed: boolean;
	/**
	 * Replace the live reader set without replacing this connection. The next
	 * subscription is applied before the previous one is removed, so callers
	 * retain an overlap while their cache hydrates. This is transport/cache
	 * lifecycle only; callers still decide when it is safe to change profiles.
	 */
	replaceReaderManifests(manifests: readonly ReaderManifest[]): Promise<void>;
	/**
	 * The one world-event cursor for this session (one per session, lazily
	 * memoized on first access). First access CONSTRUCTS the builder; it does
	 * NOT prime it. Access after `ready`, then prime once with
	 * `diffAndAdvance()` at the moment your host considers itself "arrived" —
	 * that moment is a host decision the SDK cannot make for you. See
	 * `ledger/designs/session-owns-the-world-event-cursor.md`.
	 */
	readonly worldEvents: WorldEventFanout;
	/** Authenticated identity matches config.operatorIdentity after `ready`.
	 * This identifies the publisher; cached views still have per-caller scope. */
	readonly readsAsPublisher: boolean;
	/** Publisher or assigned world owner after the initial subscription applies.
	 * Authoring authority only; does not widen caller-scoped reads. */
	readonly readsAsWorldAdmin: boolean;
}

/**
 * Open a connection, subscribe to the first-slice table set, and resolve
 * `ready` once the initial snapshot has applied. Errors propagate to the
 * `onError` callback and reject `ready` if they occur before first apply.
 *
 * Async (D-B): fetches the live schema before opening the WebSocket. Strict
 * name mismatch → throws BindingDriftError before .build(). A consumed row,
 * argument or type shape this client cannot decode or call (against the
 * generated KERNEL_CONTRACT, connect-time rules) → throws BindingShapeError
 * before .build() in "strict" mode (the default); in "warn" mode it connects
 * and emits one `contract_shape_mismatch` per change (diagnostic, plus the
 * optional host callback). Other shape differences are a `binding_shape_diagnostic`.
 */
export async function connect(
	args: ConnectArgs,
	callbacks: {
		onError: (err: Error) => void;
		onDisconnect: (err: Error | undefined) => void;
		/** Cache mutation. Per-table hooks pass the snake_case table name; the initial (and later) subscription `onApplied` path passes {@link CACHE_APPLIED_MARKER}. Nullary listeners remain valid. */
		onUpdate: (table?: string) => void;
	},
): Promise<SpellkaveSession> {
	ensurePromiseWithResolvers();
	const diagnostic = args.onDiagnostic ?? ((line: object) => console.warn(JSON.stringify(line)));

	const shapeMode = resolveShapeCheck(args.shapeCheck);
	const served = await fetchServerSchema(args.url, args.db);
	const serverSurface = served.surface;
	const expected = {
		tables: [...STRICT_TABLES].sort(),
		reducers: [...STRICT_REDUCERS].sort(),
	};
	const expectedTableSet: ReadonlySet<string> = new Set(expected.tables);
	const expectedReducerSet: ReadonlySet<string> = new Set(expected.reducers);
	const actualStrict = {
		tables: serverSurface.tables.filter((t) => expectedTableSet.has(t)),
		reducers: serverSurface.reducers.filter((r) => expectedReducerSet.has(r)),
	};
	const missingTables = expected.tables.filter((t) => !serverSurface.tables.includes(t));
	const missingReducers = expected.reducers.filter((r) => !serverSurface.reducers.includes(r));
	if (missingTables.length > 0 || missingReducers.length > 0) {
		const moduleVersion = await fetchModuleVersion(
			args.url,
			args.db,
			args.token === null ? undefined : (args.token ?? resolveConnectTokenFromEnv()),
		);
		throw new BindingDriftError(expected, actualStrict, missingTables.length > 0 ? "table" : "reducer", moduleVersion);
	}

	const shape = compareServedShape(served.schema, KERNEL_CONTRACT);
	const line = (c: { item: string; detail: string }) => `${c.item}: ${c.detail}`;
	if (shape.breaking.length > 0) {
		if (shapeMode === "strict") {
			const moduleVersion = await fetchModuleVersion(
				args.url,
				args.db,
				args.token === null ? undefined : (args.token ?? resolveConnectTokenFromEnv()),
			);
			throw new BindingShapeError(
				expected, actualStrict, shape.breaking, KERNEL_CONTRACT_EPOCH, moduleVersion,
			);
		}
		const mismatches = unreportedShapeMismatches(
			shapeMismatchFields(shape.breaking, args.db, KERNEL_CONTRACT_EPOCH),
		);
		for (const fields of mismatches) diagnostic({ kind: CONTRACT_SHAPE_MISMATCH, ...fields });
		void emitShapeMismatches(mismatches, args.connectedActorId, args.onShapeMismatch);
	}
	if (shape.diagnostics.length > 0 || shape.unchecked.length > 0) {
		diagnostic({
			kind: "binding_shape_diagnostic",
			client_epoch: KERNEL_CONTRACT_EPOCH,
			changes: shape.diagnostics.map(line),
			unchecked: shape.unchecked.map((u) => `${u.item}: ${u.error}`),
		});
	}

	const additiveTables = serverSurface.tables.filter((t) => !expectedTableSet.has(t));
	const additiveReducers = serverSurface.reducers.filter((r) => !expectedReducerSet.has(r));
	if (additiveTables.length > 0 || additiveReducers.length > 0) {
		diagnostic({
			kind: "binding_drift_additive",
			additions: {
				tables: additiveTables,
				reducers: additiveReducers,
			},
		});
	}

	let resolveReady: () => void;
	let rejectReady: (err: Error) => void;
	const ready = new Promise<void>((resolve, reject) => {
		resolveReady = resolve;
		rejectReady = reject;
	});

	let applied = false;
	const failInitialConnection = (error?: Error): void => {
		if (!applied)
			rejectReady(error ?? new Error("connection ended before initial subscription was ready"));
	};
	let conn: DbConnection | undefined;
	let activeSubscription: SubscriptionHandle | undefined;
	let subscriptionTail: Promise<void> = Promise.resolve();
	let authenticatedIdentity: DbConnection["identity"];
	let authenticatedToken: string | undefined;
	const estimator = new TickIntervalEstimator();
	const provenanceBuffer = new ProvenanceRingBuffer(
		args.connectedActorId,
		args.provenanceBufferSize ?? {},
	);

	const subscribe = (
		live: DbConnection,
		manifests: readonly ReaderManifest[] | undefined,
		onApplied: () => void,
		onError: (ctx: unknown, err?: unknown) => void,
	): SubscriptionHandle =>
		live
			.subscriptionBuilder()
			.onApplied(onApplied)
			.onError(onError)
			.subscribe(
				subscribeSetForSurface(serverSurface, manifests).map(
					// ci-allow(raw-sql): canonical SDK derivation from validated reader manifests and the published surface.
					(t) => `SELECT * FROM ${t}`,
				),
			);


	const replaceReaderManifests = (manifests: readonly ReaderManifest[]): Promise<void> => {
		const operation = subscriptionTail.then(
			() =>
				new Promise<void>((resolve, reject) => {
					const live = conn ?? built;
					const previous = activeSubscription;
					let next: SubscriptionHandle | undefined;
					let settled = false;
					next = subscribe(
						live,
						manifests,
						() => {
							// The upstream callback is normally asynchronous, but defer one
							// turn so a synchronous test/client callback still sees the
							// handle returned by subscribe before it becomes active.
							queueMicrotask(() => {
								if (settled) return;
								settled = true;
								activeSubscription = next;
								previous?.unsubscribe();
								callbacks.onUpdate(CACHE_APPLIED_MARKER);
								resolve();
							});
						},
						(ctx, err) => {
							if (settled) return;
							settled = true;
							const error =
								err instanceof Error
									? err
									: ctx instanceof Error
										? ctx
										: new Error(String(err ?? ctx ?? "subscription replacement failed"));
							callbacks.onError(error);
							reject(error);
						},
					);
				}),
		);
		subscriptionTail = operation.then(
			() => undefined,
			() => undefined,
		);
		return operation;
	};

	// SpacetimeDB 2.10.0 WebsocketDecompressAdapter can deliver an
	// uncompressed frame before an earlier gzip frame, corrupting caches.
	// Repro: src/__tests__/connection_transport.test.ts (no timing controls).
	// Re-enable only after an upstream ordering fix and this regression passes
	// with compression on. Correct subscription state takes priority over bytes.
	const builder = DbConnection.builder()
		.withCompression("none")
		.withUri(args.url)
		.withDatabaseName(args.db)
		.onConnect((live, identity, token) => {
			conn = live;
			authenticatedIdentity = identity;
			authenticatedToken = token;
			activeSubscription = subscribe(
				live,
				args.readerManifests,
				() => {
					if (!applied) {
						applied = true;
						resolveReady();
					}
					callbacks.onUpdate(CACHE_APPLIED_MARKER);
				},
				(ctx: unknown, err?: unknown) => {
					const error =
						err instanceof Error
							? err
							: ctx instanceof Error
								? ctx
								: new Error(String(err ?? ctx ?? "subscription failed"));
					callbacks.onError(error);
					if (!applied) rejectReady(error);
				},
			);
			// Re-render on any cache mutation across the subscribed tables. The
			// callback receives the moved table so a consumer (NPC seat) can
			// ignore baseline-only churn; a nullary widget listener still works.
			installRefreshHooks(live, callbacks.onUpdate);
			// Feed world_time updates into the per-session tick-interval estimator (D7).
			installTickEstimatorHook(live, estimator);
			// Feed evaluation_provenance inserts into the per-session ring buffer (D3).
			installProvenanceBufferHook(live, provenanceBuffer);
		})
		.onConnectError((_ctx, err) => {
			callbacks.onError(err);
			if (!applied) rejectReady(err);
		})
		.onDisconnect((_ctx, err) => {
			failInitialConnection(err);
			callbacks.onDisconnect(err);
		});

	const token = args.token === null ? undefined : (args.token ?? resolveConnectTokenFromEnv());
	if (token !== undefined) {
		builder.withToken(token);
	}

	const built = builder.build();

	// Memoized lazily by the `worldEvents` getter below — first access
	// constructs the one cursor for this session; every later access returns
	// the same object. See the interface doc comment and
	// `ledger/designs/session-owns-the-world-event-cursor.md`.
	let worldEvents: WorldEventFanout | undefined;

	const session: SpellkaveSession = {
		connectedActorId: args.connectedActorId,
		grantProtocolSupported: serverSurface.tables.includes("grant_inventory"),
		handOverProtocolSupported:
			serverSurface.tables.includes("role_binding_hand_over_context") &&
			serverSurface.tables.includes("role_binding_transfer"),
		get authenticatedIdentity(): DbConnection["identity"] {
			return authenticatedIdentity ?? (conn ?? built).identity;
		},
		get authenticatedToken(): string | undefined {
			return authenticatedToken ?? (conn ?? built).token;
		},
		get conn(): DbConnection {
			// Returns the live connection only after onConnect — callers should
			// await `ready` first. We surface the post-connect handle by closure
			// so `tool.ts` can reach `conn.reducers`.
			return conn ?? built;
		},
		ready,
		replaceReaderManifests,
		disconnect() {
			failInitialConnection();
			try {
				(conn ?? built).disconnect();
			} catch {
				// ignore disconnect-after-disconnect
			}
		},
		estimator,
		provenanceBuffer,
		exportViewSubscribed: serverSurface.tables.includes("manifest_export_result"),
		currentWorldTick(): bigint {
			if (!conn) return 0n;
			const db = conn.db as unknown as Record<string, TableHandle | undefined>;
			const handle = db.worldTime ?? db.world_time;
			if (!handle) return 0n;
			for (const row of handle.iter()) {
				const r = row as unknown as WorldTimeRow;
				return typeof r.tick === "bigint" ? r.tick : BigInt(String(r.tick ?? 0));
			}
			return 0n;
		},
		get readsAsPublisher(): boolean {
			return applied && isPublisherIdentity(conn ?? built, authenticatedIdentity);
		},
		get readsAsWorldAdmin(): boolean {
			return applied && (isPublisherIdentity(conn ?? built, authenticatedIdentity) ||
				isWorldOwnerIdentity(conn ?? built, authenticatedIdentity));
		},
		get worldEvents(): WorldEventFanout {
			// CONSTRUCTS only — never primes. Priming is a host decision (see
			// the doc comment on `SpellkaveSession.worldEvents`).
			if (worldEvents === undefined) {
				worldEvents = createWorldEventFanout(
					createWorldEventBuilder(
						() => snapshotDb(session),
						() => session.connectedActorId,
					),
				);
			}
			return worldEvents;
		},
	};
	return session;
}

function identityHex(value: unknown): string {
	if (typeof value === "string") return value.replace(/^0x/i, "").toLowerCase();
	if (value && typeof value === "object" && "toHexString" in value) {
		const hex = (value as { toHexString?: () => string }).toHexString;
		if (typeof hex === "function") return hex.call(value).replace(/^0x/i, "").toLowerCase();
	}
	return "";
}

function isWorldOwnerIdentity(live: DbConnection, authenticated: unknown): boolean {
	const mine = identityHex(authenticated);
	if (!mine) return false;
	const db = live.db as unknown as Record<string, { iter(): Iterable<{ identity?: unknown }> } | undefined>;
	for (const row of (db.worldOwner ?? db.world_owner)?.iter() ?? []) {
		if (identityHex(row.identity) === mine) return true;
	}
	return false;
}

function isPublisherIdentity(live: DbConnection, authenticated: unknown): boolean {
	const mine = identityHex(authenticated);
	if (mine.length === 0) return false;
	const db = live.db as unknown as {
		config?: { iter?: () => Iterable<{ operatorIdentity?: unknown; operator_identity?: unknown }> };
	};
	const handle = db.config;
	if (!handle?.iter) return false;
	for (const row of handle.iter()) {
		const owner = identityHex(row.operatorIdentity ?? row.operator_identity);
		return owner.length > 0 && owner === mine;
	}
	return false;
}

function resolveConnectTokenFromEnv(): string | undefined {
	if (typeof process === "undefined") return undefined;
	const token = process.env[CONNECT_TOKEN_ENV];
	return token !== undefined && token.length > 0 ? token : undefined;
}

/**
 * Wire world_time mutations into the per-session TickIntervalEstimator (D7).
 * Called once from onConnect so the estimator accumulates deltas from the
 * moment the subscription applies.
 */
function installTickEstimatorHook(conn: DbConnection, estimator: TickIntervalEstimator): void {
	const db = conn.db as unknown as Record<string, TableHandle | undefined>;
	const handle = db.worldTime ?? db.world_time;
	if (!handle) return;

	const sample = (): void => {
		for (const row of handle.iter()) {
			const r = row as unknown as WorldTimeRow;
			const tick = typeof r.tick === "bigint" ? r.tick : BigInt(String(r.tick ?? 0));
			estimator.record(tick, Date.now());
			return; // world_time is a singleton — first row is the only row
		}
	};

	handle.onInsert?.(sample);
	handle.onUpdate?.(sample);
}

/**
 * Wire evaluation_provenance inserts into the per-session ring buffer (D3).
 * Updates are not wired — provenance rows are immutable once written.
 */
function installProvenanceBufferHook(conn: DbConnection, buffer: ProvenanceRingBuffer): void {
	const db = conn.db as unknown as Record<string, TableHandle | undefined>;
	const handle = db.evaluationProvenance ?? db.evaluation_provenance;
	if (!handle) return;

	handle.onInsert?.(() => {
		for (const raw of handle.iter()) {
			const r = raw as unknown as EvaluationProvenanceRow;
			buffer.insert({
				id: r.provenanceId,
				kind: tagString(r.kind),
				status: tagString(r.status),
				subject_id: r.subjectId,
				failure_kind: r.failureKind,
				failure_detail: r.failureDetail,
				selected_template_ids: Array.isArray(r.selectedTemplateIds)
					? r.selectedTemplateIds.map(String)
					: [],
				created_at_tick: r.createdAtTick,
				bundle_id: r.bundleId,
			});
		}
	});
}

function tagString(v: unknown): string {
	if (v && typeof v === "object") {
		const tag = (v as { tag?: unknown }).tag;
		if (typeof tag === "string") return tag;
	}
	return "";
}

/** Distinct marker `onApplied` reports — never a real table name. Consumers
 * that filter wakes treat this as always-observable (the snapshot is new). */
export const CACHE_APPLIED_MARKER = "__applied";

/**
 * Wire `onUpdate` to fire whenever any subscribed table mutates. Passes the
 * snake_case table name so a consumer can filter; a nullary listener still
 * compiles. Wrapping is required — the SDK's `onInsert`/`onUpdate`/`onDelete`
 * invoke with `(ctx, row)`, which must not leak into `onUpdate`'s table arg.
 */
export function installRefreshHooks(conn: DbConnection, onUpdate: (table: string) => void): void {
	// The SDK's table accessors live under `conn.db`. Each accessor exposes
	// `onInsert/onUpdate/onDelete`. We dispatch by name so we don't depend on
	// the exact camelCased accessor identifiers being unique to this slice.
	const db = conn.db as unknown as Record<string, TableHandle | undefined>;
	// Apply bookkeeping is deliberately outside the PLAYER reader baseline.
	// An elevated caller subscribing it still needs seal/failure notifications.
	for (const t of [
		...CONNECTION_BASELINE,
		...READER_SCOPED_TABLES,
		...MANIFEST_APPLY_WAIT_TABLES,
		...OPTIONAL_SATELLITE_TABLES,
	]) {
		const handle = db[toCamel(t)] ?? db[t];
		if (!handle) continue;
		const fire = (): void => onUpdate(t);
		handle.onInsert?.(fire);
		handle.onDelete?.(fire);
		handle.onUpdate?.(fire);
	}
}

interface TableHandle {
	iter(): Iterable<Record<string, unknown>>;
	onInsert?: (cb: () => void) => void;
	onDelete?: (cb: () => void) => void;
	onUpdate?: (cb: () => void) => void;
}

function toCamel(snake: string): string {
	return snake.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());
}

/** Public live-cache view for read-model helpers. */
export function snapshotDb(session: SpellkaveSession): SnapshotDb {
	return readLiveSnapshot(session.conn);
}

/**
 * Build the readers consumed by `core/actor.ts` and `core/movement.ts` from
 * the live SDK caches. Called every time the widget re-renders.
 */
export function snapshot(conn: DbConnection): {
	actors: LiveActorReader;
	controlledActors: LiveActorReader;
	movement: LiveMovementReader;
} {
	return snapshotFromDb(readLiveSnapshot(conn));
}

/**
 * Builds actor, directly-controlled actor and movement readers over a snapshot. Manifest
 * aliases are exposed only when authored-entity coverage is complete.
 */
export function snapshotFromDb(db: SnapshotDb): {
	actors: LiveActorReader;
	controlledActors: LiveActorReader;
	movement: LiveMovementReader;
} {
	const locationsHandle = db.actorSpatialLocation ?? db.actor_spatial_location;
	const controlledLocationsHandle =
		db.directlyControlledActorSpatialLocation ?? db.directly_controlled_actor_spatial_location;
	const authoredEntityHandle =
		db.manifestAuthoredEntity ?? db.manifest_authored_entity;
	const edgesHandle = db.placeEdge ?? db.place_edge;
	const nodesHandle = db.placeNode ?? db.place_node;
	const entityAliases = new Map<string, string[]>();
	const mappingCoverage = [
		...((
			db.manifestAuthoredEntityCoverage ?? db.manifest_authored_entity_coverage
		)?.iter() ?? []),
	] as Array<{ status?: string; projectionVersion?: number }>;
	const mappingComplete =
		mappingCoverage.length === 1 &&
		mappingCoverage[0]?.status === "complete" &&
		mappingCoverage[0]?.projectionVersion === 1;
	for (const r of mappingComplete ? (authoredEntityHandle?.iter() ?? []) : []) {
		const row = r as unknown as { entityId?: bigint | number; manifestKey?: string };
		if (row.entityId === undefined || row.manifestKey === undefined) continue;
		const alias = row.manifestKey.includes(":")
			? row.manifestKey.slice(row.manifestKey.indexOf(":") + 1)
			: row.manifestKey;
		const key = String(row.entityId);
		const aliases = entityAliases.get(key) ?? [];
		aliases.push(alias);
		entityAliases.set(key, aliases);
	}

	const actorReader = (handle: TableHandle | undefined): LiveActorReader => ({
		locations: () =>
			Array.from(handle?.iter() ?? []).map((r) => {
				const row = r as unknown as ActorSpatialLocationRow;
				const entityId = String(row.entityId);
				const out: {
					entity_id: EntityId;
					aliases?: string[];
					place_node_id: string | undefined;
				} = {
					entity_id: asEntityId(entityId),
					place_node_id: optionalString(row.placeNodeId),
				};
				const aliases = entityAliases.get(entityId);
				if (aliases !== undefined && aliases.length > 0) out.aliases = aliases;
				return out;
			}),
	});

	return {
		// Broad scene/perception projection: includes direct, extent, and co-located bodies.
		actors: actorReader(locationsHandle as TableHandle | undefined),
		// Strict server-attested control projection for connection activation.
		controlledActors: actorReader(controlledLocationsHandle as TableHandle | undefined),
		movement: {
			// `place_edge.edgeId` is `u64`. The SDK carries it as a decimal
			// string so widget display, LLM tool input and the `r_move` call
			// (which parses it back to `u64`) share one identifier shape.
			edges: () =>
				Array.from(edgesHandle?.iter() ?? []).map((r) => {
					const row = r as unknown as PlaceEdgeRow;
					return {
						edge_id: String(row.edgeId),
						from_node_id: row.fromNodeId,
						to_node_id: row.toNodeId,
					};
				}),
			nodes: () =>
				Array.from(nodesHandle?.iter() ?? []).map((r) => {
					const row = r as unknown as PlaceNodeRow;
					return { node_id: row.nodeId };
				}),
		},
	};
}

function optionalString(v: unknown): string | undefined {
	if (v === undefined || v === null) return undefined;
	const s = String(v);
	return s.length > 0 ? s : undefined;
}
