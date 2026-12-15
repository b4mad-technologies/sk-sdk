// Isomorphic core: no `node:*` imports anywhere in this barrel's closure.
// Node-only lifecycle (sockets, spawn, credential/fs resolution) lives behind
// the `@spellkave/host/node` subpath — see `./node/index.ts`.

export * from "./acting-context";
export {
	BINDING_HASH_LENGTH,
	type CanonicalBinding,
	canonicalBindingJson,
	canonicalizeBinding,
	hashBinding,
	type SessionBinding,
	type Sha256Hex,
	webCryptoSha256Hex,
} from "./binding.ts";
export {
	type LiveSession,
	type OpenSessionDeps,
	OpenSessionTimeoutError,
	openSession,
	attachActorContext,
	PLAY_CONNECT_PHASE_TIMEOUT_MS,
	SessionClosedError,
	type SessionPhase,
} from "./session.ts";

export {
	openWorldBinding, requireSessionCredential, credentialDeadline, SessionAuthenticationError,
	type WorldTarget, type AuthenticatedWorldKey, type WorldBinding, type WorldBindingDeps,
} from "./world-binding";

export {
	createWorldBindingRegistry,
	WorldRegistryCapacityError,
	WorldMutationCapacityError,
	type WorldBindingRegistry,
	type WorldRegistryOptions,
	type WorldCredential,
	type WorldLease,
} from "./world-registry";
export {
	createActorlessSeatPorts, SeatClaimRefusedError,
	SEAT_READER_MANIFEST,
	type HeldWorldSeat,
	type SeatReadOptions,
	type ActorlessSeatPorts,
} from "./seat-ports";

export {
	createActorlessMapPorts, MapUnavailableError, MapBusyError, PUBLISHER_MAP_TTL_MS,
	type MapProjectionPort, type MapProjection, type MapProjectorOptions,
	type MapScope, type MapExportRequest, type MapExportHeader, type BuiltMapExport, type MapExportReply,
} from "./map-projector";
export { MAP_READER_MANIFEST } from "./map-rows";
export { normalizeMapAsset, type MapAssetReference, type AdmittedMapAsset } from "./map-assets";

export { guardWorldPort } from "./world-ports";
export { createWorldPublisherSqlReader } from "./world-publisher";
export { createWorldManifestApplyPort, observeWorldManifestApply, createWorldSeedPort,
	readAuthoredEntityKeys, SEED_READ_PATH_PREFIX_REASON, type AuthoredEntityKeysRead, type WorldManifestApplyResult } from "./world-manifest";
export { openWorldAuthorBinding, createWorldAuthorManifestPort, createWorldDisclosurePort } from "./world-author-ports";
export { WORLD_CREDENTIAL_EXPIRED_MESSAGE } from "./world-binding";

export { emitShapeMismatchTelemetry } from "./shape-telemetry";

export { seatOperations, createSeatOperationClient, type SeatOperationClient, type SeatClaimOutcome } from "./seat-operations.ts";
