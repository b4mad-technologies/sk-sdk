export { deriveFlags, type FlagKind, type FlagSpec, parseToolArgs, UsageError } from "./args.ts";
export { buildAgentArgv, resolveAgentExtension, type AgentRole, type AgentCut, type AgentArgvOptions } from "./agent.ts";
export {
	type InspectResult,
	inspectBundle,
	type LintResult,
	lintBundle,
	readBundleBodies,
	readMergedManifest,
	stripRootOnlyHeader,
	type ValidateResult,
	validateBundle,
} from "./bundle.ts";
export {
	type CliIo,
	EXIT_IN_WORLD,
	EXIT_LINT,
	EXIT_OK,
	EXIT_USAGE,
	FILE_COMMAND_NAMES,
	runCli,
} from "./cli.ts";
export { mapInspect, renderAuthorMap } from "./map.ts";
export {
	createRecordIo,
	type OutputFormat,
	prepareHumanRecord,
	projectJsonToMarkdown,
	type RecordIo,
	renderHumanRecord,
	resolveOutputFormat,
	type StructuredRecord,
} from "./output.ts";
export {
	applySeedRoots,
	type ConnectSeed,
	connectSeedTarget,
	type FlattenedSeedRoot,
	flattenSeedRoot,
	SEED_ENTITIES_MISSING,
	SEED_LOSS_CHECK_UNAVAILABLE,
	type SeedRootRecord,
	type SeedRunResult,
	type SeedTarget,
} from "./seed.ts";
export { assertNotCoreProfile, createFileAuthorWorkspace, SK_SCRATCH_DIR } from "./workspace.ts";
export {
	createValidationFileOperations,
	createRenderingFileOperations,
	type RenderingFileServices,
	type ValidationFileServices,
	type FileOperation,
	type FileOperationOutcome,
} from "./file-operations.ts";
export { createSeedOperations, prepareSeedRoots, closeSeedInvocation, type SeedServices, type SeedOperation, type SeedOperationValue, type SeedInvocation } from "./seed-operations.ts";
export { createPreparationOperations, type PreparationServices } from "./preparation-operations.ts";
export { prepareAuthoring, type AuthoringPreparationPorts, type AuthoringPreparationResult, type AuthoringDiagnostic } from "./authoring-prepare.ts";
export { createConfigOperations, type ConfigManagementServices } from "./config-operations.ts";

export { createSessionOperations, drainSessionEvents, SessionManagementError, type SessionReply, type SessionSocket, type SessionManagementServices, type SessionManagementResult, type SessionEventsClient, type SessionEventsAttachment } from "./session-operations.ts";

export { tutorialCheckOperation, TUTORIAL_IDS, type TutorialWorldReader, type TutorialCheck, type TutorialCheckResult } from "./tutorial-operations.ts";
export { createMetadataOperations, type MetadataServices, type MetadataValue } from "./metadata-operations.ts";

export { createVersionOperation, type VersionRecord, type PackageVersion } from "./version-operation.ts";
