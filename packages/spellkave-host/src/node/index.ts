// Node-only lifecycle: sockets, spawn, and the daemon process. Subpath
// export `@spellkave/host/node` — the isomorphic core lives at the
// package root (`@spellkave/host`, `../index.ts`).

export {
	type AttachSessionDaemonOptions,
	attachSessionDaemon,
	DEFAULT_SESSION_REQUEST_TIMEOUT_MS,
	type EnsureDaemon,
	requireSessionResult,
	type SendSessionRequestOptions,
	SessionDaemonClient,
	type SessionDaemonHello,
	SessionDaemonProtocolError,
	SessionDaemonResponseError,
	type SessionDaemonStatus,
	SessionDaemonTransportError,
	sendSessionRequest,
} from "./client.ts";
export * from "./connection-controller.ts";
export {
	type DaemonHandle,
	DEFAULT_IDLE_TIMEOUT_MS,
	DEFAULT_METRICS_HEARTBEAT_INTERVAL_MS,
	type DispatcherOptions,
	type InvokableTool,
	type ServeDaemonOptions,
	SessionDispatcher,
	type StartDaemonOptions,
	serveDaemon,
	startDaemon,
} from "./daemon.ts";
export {
	type ApplyLiveDeltaOptions,
	applyLiveDelta,
	connectSetupSession,
	isManifestAlreadyApplied,
} from "./live-delta.ts";
export {
	type CreateSessionRunObserverOptions,
	createSessionCausalTelemetry,
	createSessionRunObserver,
	DEFAULT_RUN_EVENTS_MAX_BYTES,
	DEFAULT_RUN_EVENTS_MODE,
	DEFAULT_RUN_EVENTS_ROOT_MAX_BYTES,
	OFF_SESSION_RUN_OBSERVER,
	otlpLogsHeadersFromEnv,
	parseRunEventsMaxBytes,
	parseRunEventsMode,
	parseRunEventsRootMaxBytes,
	RUN_EVENTS_ENV,
	RUN_EVENTS_MAX_BYTES_ENV,
	RUN_EVENTS_MODES,
	RUN_EVENTS_OTLP_ENDPOINT_ENV,
	RUN_EVENTS_ROOT_MAX_BYTES_ENV,
	type RunEventsMode,
	resolveReducerAttemptTelemetry,
	SESSION_METRICS_SERVICE_NAME,
	SESSION_RUN_DRIVER,
	SESSION_ARTIFACTS_ROOT_ENV,
	type SessionCausalTelemetry,
	type SessionRunObserver,
	type SessionRunObserverStatus,
	sessionRunArtifactPath,
} from "./observability.ts";
export {
	bindingHash12,
	ensureParentDir,
	logPath,
	restrictSocketPermissions,
	runEventsPath,
	runtimeDir,
	SESSION_RUNTIME_DIR_ENV,
	sha256HexNode,
	socketPath,
} from "./paths.ts";
export * from "./author-findings.ts";
export * from "./player-run-observer.ts";
export {
	type DrainPushesRequest,
	type ErrorDetail,
	type ErrResponse,
	encodeFrame,
	type HelloRequest,
	type InvokeRequest,
	type SessionProgressFrame,
	isSessionProgressFrame,
	isErrResponse,
	isOkResponse,
	isRequest,
	isResponse,
	JsonlFrameDecoder,
	type OkResponse,
	PROTOCOL_VERSION,
	type Request,
	type Response,
	requestId,
	type SessionNotice,
	type ShutdownRequest,
	type StatusRequest,
} from "./protocol.ts";
export { DaemonStartupError } from "./startup.ts";
export {
	DAEMON_ENV,
	type DaemonAttachment,
	type DaemonCommand,
	type EnsureDaemonOptions,
	ensureDaemon,
	probeSocket,
	type SpawnDaemonFn,
	type SpawnedProcessLike,
} from "./spawn.ts";
export {
	createSessionWorldEventFeed,
	type SessionWorldEventFeed,
	type SessionWorldEventFeedDeps,
} from "./world-events.ts";

export { LOCAL_CREDENTIAL_LEASE_MS, localCredentialLeaseDeadline, validateLocalCredential } from "./local-credential.ts";

export { attachLocalSessionDaemon } from "./local-client.ts";

export { createPlayerProfile, playerProfileParameters, playerProfileCollision, type PlayerLookup, type PlayerProfileParameters, type PlayerProvisioningClient } from "./player-profile.ts";
export { openPlayerProvisioning, type PlayerProvisioningOptions, type PlayerProvisioning } from "./player-provisioning.ts";
export { createAuthorProfile } from "./author-profile.ts";
export { openPublisherInspection, type PublisherInspection, type PublisherInspectionOptions } from "./publisher-inspection.ts";

export { projectMapInWorker } from "./map-project.ts";

export { playerProfileDestinations, authorProfileDestinations } from "./profile-paths.ts";

export { playerOperatorContext, playerOperatorProfile } from "./operator-profile.ts";

export { reportConnectionDiagnostic } from "./connection-diagnostics.ts";

export { createLoginOperations, loginProfileStatus } from "./login-profile.ts";
export { createWorldOperations, WorldResetRefused, type WorldManagementServices, type WorldAddress, type WorldRole, type WorldResetResult } from "../world-operations.ts";
export { createNodeWorldServices } from "./world-management.ts";
export { hostedOperation, hostedRoutes, managementOperations } from "./hosted-api.ts";
