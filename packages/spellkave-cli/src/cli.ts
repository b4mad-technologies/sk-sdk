import { seatCommand, type OpenSeat } from "./seat-command.ts";
import { auditCommand, inventoryPath, machineCommand, WORLD_HELP, runWorldCommand } from "./world-command.ts";
import { createNodeWorldServices, type WorldManagementServices } from "@spellkave/host/node";
import { LOGIN_HELP, runLoginCommand } from "./login-command.ts";
import { createVersionOperation, renderVersionText } from "./version-operation.ts";
import { cliPackageVersion, installationVersions } from "./package-version.ts";
import { reportConnectionDiagnostic } from "@spellkave/host/node";
import { grantRestoreOperation, grantRestoreValue, playerRequestOperation, type PlayerInvocation, type PlayerSessionAttachment } from "./orchestration-operations.ts";
import { CliUsageError, projectCliFailure } from "./cli-errors.ts";
import { AGENT_HELP, AGENT_LIMIT_EXIT, AGENT_ROLES, runAgentCommand, type AgentLaunchPorts } from "./agent.ts";
import { pluginConfigRegistry, NO_PLUGIN_CONFIG, type PluginConfigRegistry } from "./plugin-config.ts";
import { runAuthorOperation, authorUsageResult, type AuthorInvocationPorts } from "./author-operation-dispatch.ts";
import { renderAuthorResult, resultText } from "./author-operation-render.ts";
import {
	openWorldAuthorBinding, guardWorldPort, createWorldPublisherSqlReader, createWorldManifestApplyPort,
	observeWorldManifestApply, createWorldAuthorManifestPort, createWorldDisclosurePort, SEED_READ_PATH_PREFIX_REASON,
} from "@spellkave/host";
import {
	AUTHOR_CONNECTED_TOOL_NAMES,
	type GrantsPort,
} from "@spellkave/author-tools";
import {
	EXPORT_GRANTS_TOOL,
	PUBLIC_READERS_TOOL,
	LIST_GRANTS_TOOL,
	REVOKE_ROLE_TOOL,
	STAGE_SCENE_TOOL,
} from "@spellkave/tool-contracts/schemas";
// `sk` — the registry-driven Spellkave CLI (#1983).
//
// Tool schemas, flags and help are derived at runtime from
// `@spellkave/author-tools`'s `authorFacingToolDefinitions`. Adding a tool there
// makes it callable through the generic tool dispatch; dedicated aliases and connection requirements are explicit here. That registry
// property is what `__tests__/registry-parity.test.ts` pins.
//
// Three destinations back the registry's connected tools (#1990):
//
//   - AUTHOR, offline: every tool in `AUTHOR_OFFLINE_TOOL_NAMES` runs
//     against the workspace alone, no connection at all. Grant/revoke/list/export use optional caller grant ports when connected.
//   - AUTHOR, connected: `spellkave_apply_manifest_delta` (the one AUTHOR
//     tool supporting either a local or live flush destination) takes `--target <dir>` (a local TOML
//     folder, `createLocalAuthorTarget`) or `--live` (a per-call SDK
//     connection, `createLiveAuthorTarget` — slice 2). The two are mutually
//     exclusive; `--live` connects once per invocation and closes after the
//     tool settles — no session held across calls. `--live`'s own url/db/token
//     ladder (`resolveLiveConnection`, #2002 follow-up): `--profile <name>`,
//     when given, supplies the connection outright — the same "explicit flag
//     beats ambient env" precedence PLAYER's `resolveBinding` uses, so the
//     same flag never means opposite things on the two paths. `--profile`
//     used to be silently ignored on this path (flushing to whatever
//     `SPELLKAVE_URL` happened to be exported); that's the bug this fixed.
//     Without `--profile`, the plain env chain resolves as before. No
//     last-used-profile fallback for `--live` (unlike PLAYER below) — a bare
//     `--live` with an exported `SPELLKAVE_URL` has an unambiguous meaning
//     with no ambient profile needed; the profile's identity/actor is
//     irrelevant for an AUTHOR flush either way.
//   - PLAYER, always connected: every `playerFacingToolDefinitions` tool
//     dispatches through a binding-keyed `@spellkave/host` daemon (slice
//     3) — `ensureDaemon` attaches to (or spawns) the ONE background daemon
//     for `(url, db, identity, actor)`, `sk` sends one `invoke` frame over
//     its unix socket, and disconnects; the daemon itself persists (idle
//     timeout, `sk session list`/`stop` manage it). PLAYER tools always need
//     `url`/`db`/`actor`/`token` resolvable — there is no offline PLAYER
//     mode, because subscribe-on-connect (`openSession`, #1987/#1990) is
//     what makes an unbuilt affordance palette unrepresentable instead of
//     silently looking like a blocked gate. Resolution precedence (#2002,
//     `resolveBinding` below): explicit `--actor` > `--profile <name>` >
//     the plain env chain (`SPELLKAVE_URL`/`SPELLKAVE_DB`/`SPELLKAVE_ACTOR`).
//     `--profile` resolves through `@spellkave/world-client`'s
//     `loadProfileFromDisk`/`resolveConnection`/`CredentialRef` chain — the
//     same seam the session connection controller uses and the
//     installed Rust `spellkave` CLI's own `profile.rs`/`resolve.rs` mirror
//     (shared FILE contract, not shared code — `openspec/specs/spellkave-cli`).
//     A bare invocation with neither `--profile` nor a resolvable env chain
//     falls back to `last_used_profile` state, announced on stderr (ambient
//     state must stay visible); nothing resolvable at all is a loud usage
//     error naming every remedy, `--profile` included. A successful
//     explicitly-named `--profile` is remembered as `last_used_profile`
//     afterward (write failure is non-fatal — convenience state, never
//     connection authority).
//
// Contrast with the CLI this eventually retires,
// `packages/spellkave-author-cli/src/cli.ts`: a 1198-line hand-written
// `domain`/`command` switch over `@spellkave/world-manifest`, where every new
// verb needed a new arm.
//
// Output contract: commands emit structured records once.
// Explicit `--format json` serializes canonical records; the text default
// prints shared tool content or a readable non-tool projection of those records
// through the generic Pi-TUI Markdown renderer in `output.ts`. Human-facing
// usage text stays on stderr. `createProcessIo` and
// `withConsoleLogOnStderr` below preserve EPIPE behavior and keep a connected
// dependency's stray `console.log` off the structured stdout stream.
//
// Exit codes (ADR-0002): 0 = ok, 1 = infra/usage, 2 = in-world rejection
// (an invalid manifest, a refused delta, or an explicitly rejected/unobserved
// PLAYER receipt). An accepted action with a failed roll stays 0; a tool that
// THROWS is infra (1).

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { AgentToolResult } from "@earendil-works/pi-agent-core";
// The exit ladder is shared with every plugin (ADR-0144 D-3); `EXIT_LINT` is
// `sk lint --strict` only — findings are advisory by contract, so it is opt-in.
import {
	createNodeOperationHost,
	runOperationCli,
	projectOperationCli,
	type CliInvocationPorts,
	EXIT_IN_WORLD,
	EXIT_LINT,
	EXIT_OK,
	EXIT_USAGE,
	type SkContext,
	type SkPlugin,
	type SkVerb,
	type SkNode,
	operationVerb,
	verbPaths,
} from "@spellkave/cli-plugin";
import {
	checkedProfileFile,
	type PersonaProfile,
	type ProfileSource,
	type ResolvedConnection,
} from "@spellkave/world-client";
import {
	loadProfileFromDisk,
	readCurrentContext,
	readLastUsedProfile,
	resolveCliPaths,
	resolveConnection,
	resolveCredential,
	resolveSpacetimeClientCredentialToken,
	resolveSpacetimeConfigPathToken,
	resolveSpacetimeLoginToken,
	writeLastUsedProfile,
} from "@spellkave/world-client/node";
import type { SessionBinding } from "@spellkave/host";
import {
	createLiveApplysetPort,
	createPublicReaderPort,
	createLiveAuthorTarget,
	createLiveExplorationPort,
	createLiveGrantsPort,
	createLiveScenesPort,
	createLiveScopedSnapshotPort,
} from "@spellkave/host/authoring";
import {
	createAuthorFindingRecorder,
	localCredentialLeaseDeadline,
	validateLocalCredential,
	type DaemonCommand,
	DaemonStartupError,
	ensureDaemon as defaultEnsureDaemon,
	socketPath as deriveSessionSocketPath,
	runtimeDir,
	type EnsureDaemon as SessionEnsureDaemon,
	type Response as SessionResponse,
	sha256HexNode,
} from "@spellkave/host/node";
import {
	type PlayerFacingToolDefinition,
	playerFacingToolDefinitions,
	renderWorldEventLine,
} from "@spellkave/host/player-tools";
import { createConfigOperations, type ConfigManagementServices } from "./config-operations.ts";
import { createMetadataOperations, type MetadataServices } from "./metadata-operations.ts";
import { runTutorialCommand, TUTORIAL_HELP, type OpenTutorialReader } from "./tutorial-command.ts";
import { renderMetadata } from "./metadata-render.ts";
import { areaCommand, type AreaRegistries } from "./area-command.ts";
import { skillCommand } from "./skill-command.ts";
import { coreOverviewAreas, overviewLines, overviewRecord, pluginOverviewAreas, skillFileText, type OverviewContext, type OverviewProgram } from "./overview.ts";
import { createSessionOperations, drainSessionEvents, SessionManagementError, type SessionManagementServices, type SessionSocket, type SessionEventsAttachment } from "./session-operations.ts";
import { createNodeSessionServices, openNodeSessionEvents, openNodePlayerSession } from "./session-services.ts";
import { renderSessionManagement } from "./session-render.ts";
import { createNodeConfigServices } from "./config-management-services.ts";
import { PLAYER_CREATE_HELP, PROFILE_CREATE_HELP, prepareProfileCreate } from "./profile-create.ts";
import type { PlayerProvisioningOptions, PlayerProvisioning } from "@spellkave/host/node";
import {
	type ApplysetPort,
	AUTHOR_OFFLINE_TOOL_NAMES,
	type AuthorFinding,
	type AuthorTarget,
	type AuthorToolContext,
	authorFacingToolDefinitions,
	composeExplorationPort,
	connectedAuthorAnswer,
	type ExplorationPort,
	type ManifestExportRow,
	PLACED_INSTANCE_READ_TOOLS,
} from "@spellkave/author-tools";
import {
	APPLY_MANIFEST_DELTA_TOOL,
	APPLYSET_APPLY_TOOL,
	CAN_I_TOOL,
	DESCRIBE_TOOL,
	DOCS_TOOL,
	EXPLAIN_TOOL,
	EXPORT_MANIFEST_TOOL,
	GET_TOOL,
	QUERY_TOOL,
} from "@spellkave/tool-contracts";
import { nodeToolCapability } from "@spellkave/author-tools/node";
import {
	applysetRootPath,
	createFileExplorationReaders,
	LocalAuthorTargetDirectoryError,
	resolveLocalAuthorTarget,
} from "@spellkave/author-tools/node/authoring";
import type { WorldEvent, RosterOperationOutcome } from "@spellkave/tool-contracts/runtime";
import { ToolArgumentValidationError, isRosterToolResult, toolArgumentIssues } from "@spellkave/tool-contracts/runtime";
import { isOperationError, isToolArgumentValidationError, OperationError, type OperationHost, type OperationOutcome, ToolCapabilityUnavailableError } from "@spellkave/tool-contracts/operation";
import {
	createOwnerInstanceRead,
	readPublisherSnapshot,
	createScopedInstanceRead,
	loadBundleChainDetailed,
	type OwnerSnapshot,
} from "@spellkave/world-manifest";
import {
	type InstanceRead,
	type OwnerDescribeInput,
	type OwnerGetInput,
} from "@spellkave/world-model/instance-read";
import type { TSchema } from "typebox";
import { Check as typeboxCheck } from "typebox/value";
import { APPLYSET_APPLY_USAGE, type ApplysetVerb, applysetVerbArgs, finishApplysetVerb } from "./applyset-verbs.ts";
import { deriveFlags, exampleCommand, parseToolArgs, UsageError } from "./args.ts";
import {
	type ConnectSeed,
	connectSeedTarget,
	parseSeedArgs,
	SEED_ENTITIES_MISSING,
	SEED_LOSS_CHECK_UNAVAILABLE,
	SEED_USAGE,
} from "./seed.ts";
import type { AuthoringPreparationPorts, AuthoringPreparationResult } from "./authoring-prepare.ts";
import { nodeAuthoringPreparation } from "./authoring-prepare-node.ts";
import { createPreparationOperations } from "./preparation-operations.ts";
import { createSeedOperations, prepareSeedRoots, closeSeedInvocation, seedInvocationError, type SeedServices, type SeedOperationValue, type SeedInvocation } from "./seed-operations.ts";
import { nodeSeedServices } from "./preparation-services.ts";
import { createLiveCanIPort } from "./can-i-port";
import {
	checkedToolLoading,
	configValues,
	loadSkConfig,
	type ResolvedSkConfig,
} from "./config.ts";
import { createValidationFileOperations, createRenderingFileOperations, type ValidationFileServices, type RenderingFileServices } from "./file-operations.ts";
import { nodeValidationFileServices, nodeRenderingFileServices } from "./file-operation-services.ts";
import { fileOperationResult } from "./file-operation-render.ts";
import {
	EXPLORE_VERBS,
	type ExploreLiveTarget,
	exploreVerb,
	parseExploreArgs,
	projectExploreRecord,
	requireSourceId,
} from "./explore-verbs.ts";
import { recordLiveDelta, resolveLiveDeltaJournalDir } from "./live-delta-journal.ts";
import { liveAuthorProgress } from "./live-progress.ts";
import { createRecordIo, isOutputFormat, isDetailsJson, type OutputFormat, type RecordIo } from "./output.ts";
import {
	checkRootCollisions,
	defaultPluginSource,
	inspectPlugins,
	pluginInspectionRecord,
	type PluginInspection,
	cachePluginSource,
	loadPlugin,
	type PluginEntry,
	type PluginSource,
	resolveNode,
} from "./plugins.ts";
import {
	emitSpatialGraphPresentation,
	parseImagesModeFlag,
	presentSpatialGraphOnTerminal,
	type TerminalImagesMode,
} from "./spatial-graph-terminal.ts";
import { createFileAuthorWorkspace, SK_SCRATCH_DIR } from "./workspace.ts";
import { CLI_DEFAULT_DATABASE, cliEnvironment } from "./program-config.ts";

import { showUpdateNotice } from "./update-notice.ts";

export { EXIT_IN_WORLD, EXIT_LINT, EXIT_OK, EXIT_USAGE };

/** Injectable streams so tests can drive `runCli` without touching process state. */
export interface CliIo {
	out(line: string): void;
	err(line: string): void;
	/** Optional raw byte writer for terminal graphics (timg/Kitty). */
	writeBytes?(data: Uint8Array): void;
	/** Terminal capabilities used for width-aware text and optional graphics. */
	stdoutIsTTY?: boolean;
	stderrIsTTY?: boolean;
	stdoutColumns?: number;
}

/**
 * Build a `CliIo` over a stdout/stderr pair, guarded against EPIPE. A
 * downstream reader closing early (`sk ... | head`) is ordinary CLI usage,
 * not a crash: a Writable with no `'error'` listener throws on the NEXT
 * write after the pipe breaks — Node's default behavior turns that into an
 * unhandled exception (the full crash banner this guards against). Once a
 * stream has broken this way, every later write on it is a silent no-op —
 * the work already done keeps its own exit code; there is nothing left to
 * usefully report to a reader who is gone. A non-EPIPE error still throws:
 * this only special-cases the one broken-pipe case, never hides a real bug.
 *
 * Exported (not just the process-bound singleton below) so tests can drive
 * it against a stream double instead of the real process streams.
 */
export function createProcessIo(
	stdout: NodeJS.WritableStream,
	stderr: NodeJS.WritableStream,
): CliIo {
	const terminal = stdout as NodeJS.WritableStream & {
		isTTY?: boolean;
		columns?: number;
	};
	let stdoutBroken = false;
	let stderrBroken = false;

	function isEpipe(err: unknown): boolean {
		return (err as NodeJS.ErrnoException | undefined)?.code === "EPIPE";
	}

	// The stream ALSO emits `'error'` asynchronously (independent of any
	// particular `write()` call) — an unhandled `'error'` event is itself
	// how Node crashes a process with no listener present, so this listener
	// is required even though `write()` below is separately guarded for the
	// synchronous-throw case.
	stdout.on("error", (err: NodeJS.ErrnoException) => {
		if (isEpipe(err)) {
			stdoutBroken = true;
			return;
		}
		throw err;
	});
	stderr.on("error", (err: NodeJS.ErrnoException) => {
		if (isEpipe(err)) {
			stderrBroken = true;
			return;
		}
		throw err;
	});

	return {
		stdoutIsTTY: terminal.isTTY === true,
		stderrIsTTY: (stderr as NodeJS.WriteStream).isTTY === true,
		...(typeof terminal.columns === "number" ? { stdoutColumns: terminal.columns } : {}),
		out: (line) => {
			if (stdoutBroken) return;
			try {
				stdout.write(`${line}\n`);
			} catch (err) {
				if (!isEpipe(err)) throw err;
				stdoutBroken = true;
			}
		},
		writeBytes: (data: Uint8Array) => {
			if (stdoutBroken) return;
			try {
				stdout.write(data);
			} catch (err) {
				if (!isEpipe(err)) throw err;
				stdoutBroken = true;
			}
		},
		err: (line) => {
			if (stderrBroken) return;
			try {
				stderr.write(`${line}\n`);
			} catch (err) {
				if (!isEpipe(err)) throw err;
				stderrBroken = true;
			}
		},
	};
}

const processIo: CliIo = createProcessIo(process.stdout, process.stderr);

/**
 * Keep dependency console output off structured stdout for one invocation,
 * restoring console.log in finally. Suppress only the known INFO connect
 * progress, including the installed SDK logger's CSS-format arguments;
 * unknown messages still reach stderr. The connector separately suppresses
 * recognized additive-schema metadata through onDiagnostic, retaining failures
 * and unknown diagnostic shapes. io.test.ts and live-diagnostics.test.ts pin
 * the boundary and restoration without changing the SDK's other consumers.
 */
async function withConsoleLogOnStderr<T>(fn: () => Promise<T>): Promise<T> {
	const original = console.log;
	console.log = (...args: unknown[]) => {
		if (
			(args.length === 1 && args[0] === "ℹ️ INFO Connecting to SpacetimeDB WS...") ||
			(args.length === 3 &&
				args[0] === "%cℹ️ INFO%c Connecting to SpacetimeDB WS..." &&
				typeof args[1] === "string" &&
				typeof args[2] === "string")
		)
			return;
		console.error(...args);
	};
	try {
		return await fn();
	} finally {
		console.log = original;
	}
}

interface GlobalOptions {
	/** Non-tool aliases can retain their existing record rendering. */
	renderToolRecords?: boolean;
	authorInvocation?: AuthorInvocationPorts;
	format: OutputFormat;
	workspaceDir: string;
	targetDir?: string;
	fixturesRoot?: string;
	defaultBundle?: string;
	/** `--live`: flush destination is a per-call SDK connection, not `--target`. */
	live: boolean;
	/**
	 * `--actor <id>`: the PLAYER tool identity a session binding is keyed on.
	 * EXPLICIT flag value only — `SPELLKAVE_ACTOR` is consulted separately by
	 * `resolveBinding`'s own env-chain tier (#2002), so its priority relative
	 * to `--profile` stays enforceable instead of being pre-merged away here.
	 */
	actorId?: string;
	/**
	 * `--profile <name>`: resolve url/db/actor/token through the shared SDK
	 * profile chain (#2002) — see `resolveBinding` below.
	 */
	profileName?: string;
	config: ResolvedSkConfig;
}

/** Extract output style once for every dispatch path, stopping at passthrough `--`. */
export function extractOutputFormat(argv: string[]): { argv: string[]; format?: OutputFormat } {
	// Locate the actual verb, skipping values belonging to leading global options.
	const globalValues = new Set(["--format", "--workspace", "--target", "--fixtures-root", "--default-bundle", "--actor", "--profile"]);
	let verbIndex = 0;
	for (; verbIndex < argv.length; verbIndex++) {
		const token = argv[verbIndex]!;
		if (!token.startsWith("--") || token === "--" || token === "--version" || token === "--help") break;
		if (!token.includes("=") && globalValues.has(token)) verbIndex++;
	}
	const verb = argv[verbIndex];
	const toolName = verb === "tool" ? argv[verbIndex + 1] : verb === undefined ? undefined : registryCommand(verb, argv[verbIndex + 1]);
	const definition = toolName === undefined ? undefined : definitionFor(toolName) ?? playerDefinitionFor(toolName);
	const ownsFormat = (definition?.parameters as { properties?: Record<string, unknown> } | undefined)?.properties?.format !== undefined;
	const rest: string[] = [];
	let format: OutputFormat | undefined;
	for (let i = 0; i < argv.length; i++) {
		const token = argv[i]!;
		if (token === "--") { rest.push(...argv.slice(i)); break; }
		if (token !== "--format" && !token.startsWith("--format=")) { rest.push(token); continue; }
		if (i > verbIndex && ownsFormat) {
			rest.push(token);
			if (token === "--format" && argv[i + 1] !== undefined) rest.push(argv[++i]!);
			continue;
		}
		const value = token === "--format" ? argv[++i] : token.slice(9);
		// Only map-render's own legacy option selects a file type.
		if (i > verbIndex && verb === "map-render" && (value === "html" || value === "svg")) {
			rest.push("--file-format", value);
			continue;
		}
		if (!isOutputFormat(value)) throw new UsageError(`--format: expected text, json, jsonl, or toon; received ${JSON.stringify(value)}.`);
		format = value === "jsonl" ? "json" : value;
	}
	return { argv: rest, format };
}

/**
 * Global options are read from argv ONLY before the tool name, and from the
 * environment otherwise. That ordering is not stylistic: tool parameters are
 * derived from schemas this CLI does not control, and `bundle` is already a
 * real parameter on most write verbs — a global `--bundle` accepted anywhere
 * would shadow it. Output style is extracted separately; other arguments after the tool name
 * belong to the tool.
 */
function parseGlobals(argv: string[], config: ResolvedSkConfig): { options: GlobalOptions; rest: string[] } {
	const env = process.env;
	const options: GlobalOptions = {
		format: config.format.value,
		workspaceDir: config.workspace.value,
		...(config.target.value ? { targetDir: config.target.value } : {}),
		...(config.defaultBundle.value ? { defaultBundle: config.defaultBundle.value } : {}),
		live: false,
		config,
	};
	let explicitTarget = false;
	let inventory: string | undefined;
	let i = 0;
	for (; i < argv.length; i += 1) {
		const token = argv[i] as string;
		if (!token.startsWith("--")) break;
		const eq = token.indexOf("=");
		const name = eq === -1 ? token : token.slice(0, eq);
		const inline = eq === -1 ? undefined : token.slice(eq + 1);
		const take = (): string => {
			const value = inline ?? argv[++i];
			if (value === undefined) throw new UsageError(`${name}: missing value.`);
			return value;
		};
		switch (name) {
			case "--local":
			case "--hosted":
				if (inventory || inline !== undefined) throw new UsageError("Choose one inventory flag for world list.");
				inventory = name;
				break;
			case "--workspace":
				options.workspaceDir = take();
				options.config.workspace = {
					value: options.workspaceDir,
					display: options.workspaceDir,
					source: "flag",
				};
				break;
			case "--target":
				options.targetDir = take();
				explicitTarget = true;
				options.config.target = {
					value: options.targetDir,
					display: options.targetDir,
					source: "flag",
				};
				break;
			case "--no-target":
				options.targetDir = undefined;
				explicitTarget = false;
				options.config.target = {
					value: undefined,
					display: "none",
					source: "flag",
				};
				break;
			case "--fixtures-root":
				options.fixturesRoot = take();
				break;
			case "--default-bundle":
				options.defaultBundle = take();
				options.config.defaultBundle = {
					value: options.defaultBundle,
					display: options.defaultBundle,
					source: "flag",
				};
				break;
			case "--no-default-bundle":
				options.defaultBundle = undefined;
				options.config.defaultBundle = {
					value: undefined,
					display: "none",
					source: "flag",
				};
				break;
			case "--live":
				options.live = true;
				// An explicit live destination outranks a configured local
				// target. Only two flags in the same invocation are ambiguous.
				if (!explicitTarget) {
					options.targetDir = undefined;
					options.config.target = {
						value: undefined,
						display: "none (--live)",
						source: "flag",
					};
				}
				break;
			case "--actor":
				options.actorId = take();
				break;
			case "--profile":
				options.profileName = take();
				break;
			case "--version":
				return { options, rest: ["version", ...argv.slice(i + 1)] };
			case "--help":
			case "-h":
				return { options, rest: ["help", ...argv.slice(i + 1)] };
			default:
				throw new UsageError(
					`unknown global option ${name} — global options must precede the tool name; ` +
						"run `sk help` for the list.",
				);
		}
	}
	if (options.live && explicitTarget) {
		throw new UsageError(
			`--live and --target are mutually exclusive — pick one flush destination for ${APPLY_MANIFEST_DELTA_TOOL}.`,
		);
	}
	if (inventory) {
		if (!inventoryPath.every((part, index) => argv[i + index] === part)) throw new UsageError("Inventory flags require world list.");
		return { options, rest: [...argv.slice(i), inventory] };
	}
	return { options, rest: argv.slice(i) };
}

/**
 * Whether a tool can run given what this invocation has wired. Derived from
 * the registry's own offline/connected split rather than a curated list:
 * `spellkave_apply_manifest_delta` needs a flush
 * destination, and either a local `--target` folder (`createLocalAuthorTarget`
 * merges the delta into that folder's `manifest.toml`) or `--live` (a per-call
 * connection, `createLiveAuthorTarget` flushes via `r_apply_manifest_delta`)
 * IS one, so it becomes available the moment either is configured.
 */
function connectsOnItsOwn(name: string): boolean {
	const resolved = definitionFor(name)?.name;
	return resolved === CAN_I_TOOL || resolved === GET_TOOL || resolved === DESCRIBE_TOOL;
}

function isAvailable(name: string, options: GlobalOptions): boolean {
	if ((AUTHOR_OFFLINE_TOOL_NAMES as readonly string[]).includes(name)) return true;
	if (name === APPLY_MANIFEST_DELTA_TOOL) {
		return options.targetDir !== undefined || options.live;
	}
	if (
		name === EXPORT_MANIFEST_TOOL ||
		name === REVOKE_ROLE_TOOL ||
		name === LIST_GRANTS_TOOL ||
		name === EXPORT_GRANTS_TOOL
	)
		return options.live;
	if (name === APPLYSET_APPLY_TOOL || name === STAGE_SCENE_TOOL)
		return options.live;
	if (name === CAN_I_TOOL || name === GET_TOOL || name === DESCRIBE_TOOL) return options.live;
	if (AUTHOR_CONNECTED_TOOL_NAMES.includes(name)) return options.live;
	return true;
}

function unavailableReason(name: string): string {
	if (name === PUBLIC_READERS_TOOL) return "Use --live with a configured world. Public views use no credentials.";
	if (name === STAGE_SCENE_TOOL)
		return `${name} needs --live and a reviewed source on the selected caller connection.`;
	if (name === EXPORT_MANIFEST_TOOL) {
		return `${name} needs --live against a running node (r_export_manifest).`;
	}
	if (name === APPLYSET_APPLY_TOOL) {
		return `${name} needs --live against a running node (it reads the applyset memory); \`sk apply -k\` connects on its own.`;
	}
	return (
		`${name} needs a flush destination: pass \`--target <bundle-dir>\` (e.g. ` +
		"`--target ./world/manifest.toml`) to commit into a local bundle, `--live` to commit " +
		"against a running node, or set SPELLKAVE_AUTHOR_LOCAL_TARGET."
	);
}

/**
 * A live flush destination for one invocation: `target` backs
 * `AuthorToolContext.target`, `close` tears the connection down once the
 * tool's result is in hand. Injectable (`ConnectLive`) so tests drive
 * `--live` without a real node.
 */
export interface LiveConnection {
	target: AuthorTarget;
	exportManifest?: (bundleId: string) => Promise<ManifestExportRow>;
	applyset?: ApplysetPort;
	grants?: GrantsPort;
	scenes?: AuthorToolContext["scenes"];
	canI?: import("@spellkave/author-tools").CanIPort;
	/** Same-session get/describe projector. No db/session/tick on this object. */
	readInstance?: InstanceRead;
	explainDisclosure?: AuthorToolContext["explainDisclosure"];
	/** Isolated caller-scoped exploration snapshot; serves only `source: "live"`. */
	exploration?: ExplorationPort;
	/** Authenticated identity matches the configured publisher. Cached views remain caller-scoped. */
	readsAsPublisher: boolean;
	/** Hex identity the connection authenticated with, without a 0x prefix. */
	connectedIdentity: string;
	close(): void | Promise<void>;
}

/**
 * Dependency-injection seam for `--live` — see `defaultConnectLive` below for
 * production. Takes the ALREADY-RESOLVED `{url, db, token}` (resolved by
 * `resolveLiveConnection` in `runTool`, before this is ever called) rather
 * than resolving anything itself — mirrors `EnsureDaemon`'s own shape
 * (`ensureDaemon(binding, {token, ...})`) on the PLAYER side, so a test
 * double can assert on exactly what connection info this invocation resolved
 * to (#2002 follow-up).
 */
export type ConnectLive = (resolved: {
	url: string;
	db: string;
	token?: string;
	publicVocabularyOnly?: boolean;
	signal?: AbortSignal;
}) => Promise<LiveConnection>;

/**
 * Plain environment connection: explicit token, then URL/database client
 * credentials, then the selected SpacetimeDB config file. Named profiles
 * resolve their own credentials through `resolveProfileToken` instead.
 */
function resolveLiveToken(url: string, db: string): string | undefined {
	const explicit = process.env[cliEnvironment.connectToken.name];
	if (explicit !== undefined && explicit.length > 0) return explicit;
	return (
		resolveSpacetimeClientCredentialToken(url, db, { env: process.env, home: process.env[cliEnvironment.processHome.name] }) ??
		resolveSpacetimeConfigPathToken({ env: process.env })
	);
}

/** Where the author path got its connection (sk-config-contexts). */
export type AuthorConnectionSource = "flag" | "environment" | "context";

export interface ResolvedLiveConnection {
	url: string;
	db: string;
	token: string | undefined;
	/** The profile that supplied the connection (flag or context tier); unset on the environment tier. */
	profile: string | undefined;
	source: AuthorConnectionSource;
	/** The current context, when one is set (even if a higher tier won). */
	context?: string;
	/** Set when the environment won over a current context naming another world. */
	overriddenContext?: { name: string; url: string; db: string };
	/** Set when the current context names a profile that no longer exists. */
	danglingContext?: string;
}

function loadNamedProfile(name: string, label: string): PersonaProfile {
	try {
		return loadProfileFromDisk(checkedProfileFile(resolveCliPaths(), name));
	} catch (err) {
		throw new UsageError(`${label} ${name}: ${err instanceof Error ? err.message : String(err)}`);
	}
}

const NO_AUTHOR_CONNECTION =
	"no world to connect to: pass --profile <name>, select one with `sk config use-context <name>`, " +
	"or export SPELLKAVE_URL (and SPELLKAVE_DB).";

/**
 * The author path's connection ladder (sk-config-contexts D2): `--profile
 * <name>` > the environment (`SPELLKAVE_URL`/`SPELLKAVE_DB`) > the
 * per-worktree current context > a usage error naming every remedy. The
 * last-used profile is never consulted here: `play-stage` and PLAYER
 * `--profile` move it, and an apply target must not move with them.
 *
 * `--profile` still beats the environment (#2002 follow-up: an explicit flag
 * means THAT world). The environment beats the context so `just` recipes,
 * which export it, keep their target; the caller warns about that override
 * once (`announceAuthorConnection`). A context naming a deleted profile is an
 * error unless the environment already supplies the target, in which case it
 * is only reported. The profile's `identity` stays irrelevant for an AUTHOR
 * flush (it attaches no actor); only `connection` and the
 * credential are read.
 */
export function resolveLiveConnection(profileName: string | undefined, credential = true): ResolvedLiveConnection {
	if (profileName !== undefined) {
		const profileObj = loadNamedProfile(profileName, "--profile");
		if (!profileObj.connection.url || !profileObj.connection.db) throw new UsageError(`Profile '${profileName}' needs connection.url and connection.db in its profile TOML before using a world.`);
		return {
			url: profileObj.connection.url,
			db: profileObj.connection.db,
			token: credential ? resolveProfileToken(profileObj) : undefined,
			profile: profileName,
			source: "flag",
		};
	}

	const paths = resolveCliPaths();
	const contextName = readCurrentContext(paths);
	let contextProfile: PersonaProfile | undefined;
	let dangling: string | undefined;
	if (contextName !== undefined) {
		try {
			contextProfile = loadProfileFromDisk(checkedProfileFile(paths, contextName));
		} catch {
			dangling = contextName;
		}
	}

	const envUrl = process.env[cliEnvironment.worldUrl.name];
	if (envUrl !== undefined && envUrl.length > 0) {
		const db = process.env[cliEnvironment.database.name] ?? CLI_DEFAULT_DATABASE;
		const resolved: ResolvedLiveConnection = {
			url: envUrl,
			db,
			token: credential ? resolveLiveToken(envUrl, db) : undefined,
			profile: undefined,
			source: "environment",
			...(contextName === undefined ? {} : { context: contextName }),
			...(dangling === undefined ? {} : { danglingContext: dangling }),
		};
		if (
			contextName !== undefined &&
			contextProfile !== undefined &&
			(contextProfile.connection.url !== envUrl || contextProfile.connection.db !== db)
		) {
			resolved.overriddenContext = {
				name: contextName,
				url: contextProfile.connection.url,
				db: contextProfile.connection.db,
			};
		}
		return resolved;
	}

	if (dangling !== undefined) {
		throw new UsageError(
			`current context '${dangling}' names a profile that does not exist; ` +
				"select another with `sk config use-context <name>` (list them with `sk config get-contexts`).",
		);
	}
	if (contextName !== undefined && contextProfile !== undefined) {
		if (!contextProfile.connection.url || !contextProfile.connection.db) throw new UsageError(`Profile '${contextName}' needs connection.url and connection.db in its profile TOML before using a world.`);
		return {
			url: contextProfile.connection.url,
			db: contextProfile.connection.db,
			token: credential ? resolveProfileToken(contextProfile) : undefined,
			profile: contextName,
			source: "context",
			context: contextName,
		};
	}
	throw new UsageError(NO_AUTHOR_CONNECTION);
}

/**
 * Print, once per invocation, which world the author path uses when that is
 * not obvious from the command line: a flag or context profile, the
 * environment overriding a context, or a dangling context behind the
 * environment.
 */
function announceAuthorConnection(
	io: RecordIo,
	resolved: ResolvedLiveConnection,
	what: string,
): void {
	if (resolved.source === "flag") {
		io.err(`sk: using profile '${resolved.profile}' (${what})`);
	} else if (resolved.source === "context") {
		io.err(`sk: using context '${resolved.profile}' (${what})`);
	}
	if (resolved.overriddenContext !== undefined) {
		const ctx = resolved.overriddenContext;
		io.err(
			`sk: environment wins over context '${ctx.name}' (${ctx.url} ${ctx.db}): ` +
				`using SPELLKAVE_URL ${resolved.url} ${resolved.db}`,
		);
	}
	if (resolved.danglingContext !== undefined) {
		io.err(
			`sk: current context '${resolved.danglingContext}' names a missing profile; ` +
				"the environment supplies the target (fix with `sk config use-context <name>`)",
		);
	}
}

/**
 * `--live`'s production connector: one actorless `@spellkave/host` binding per `sk`
 * invocation, closed by the caller once the tool settles (see `runTool`).
 * `resolved` is ALREADY the outcome of `resolveLiveConnection` — see the
 * `ConnectLive` type doc for why resolution lives outside this function.
 */
async function defaultConnectLive(resolved: {
	url: string;
	db: string;
	token?: string;
	publicVocabularyOnly?: boolean;
	signal?: AbortSignal;
}): Promise<LiveConnection> {
	liveAuthorProgress("connect");
	const token = validateLocalCredential(resolved.token);
	const world = await openWorldAuthorBinding(
		{ url: resolved.url, db: resolved.db },
		{
			token, leaseExpiresAt: localCredentialLeaseDeadline(token),
			onDiagnostic: reportConnectionDiagnostic,
			publicVocabularyOnly: resolved.publicVocabularyOnly,
		},
	);
	let closed = false;
	const close = () => {
		if (closed) return;
		closed = true;
		resolved.signal?.removeEventListener("abort", close);
		world.close();
	};
	resolved.signal?.addEventListener("abort", close, { once: true });
	if (resolved.signal?.aborted) { close(); throw new OperationError("aborted", "Operation cancelled."); }
	world.signal.addEventListener("abort", () => resolved.signal?.removeEventListener("abort", close), { once: true });
	const session = world.session;
	const cleanup = new Set<() => void>();
	world.signal.addEventListener("abort", () => {
		for (const dispose of cleanup) { try { dispose(); } catch { /* Continue owner teardown. */ } }
		cleanup.clear();
	}, { once: true });
	const applyManifest = createWorldManifestApplyPort(world);
	try {
		return await world.run(async () => {
			liveAuthorProgress("initial_subscription");
			if (resolved.publicVocabularyOnly)
				return guardWorldPort(world, {
					target: createLiveAuthorTarget({ db: () => world.snapshot() }),
					readsAsPublisher: false,
					connectedIdentity: connectedIdentityHex(session.authenticatedIdentity),
					close,
				});
			if (session.readsAsPublisher) liveAuthorProgress("publisher_sql");
			let inspectionSnapshot: OwnerSnapshot | undefined;
			let publisherInspectionError: string | undefined;
			if (session.readsAsPublisher) {
				try {
					inspectionSnapshot = await readPublisherSnapshot(createWorldPublisherSqlReader(world, {
						url: resolved.url, db: resolved.db, token,
					}));
				} catch (error) {
					publisherInspectionError = `publisher inspection unavailable: ${error instanceof Error ? error.message : "SQL read failed"}`;
					console.warn(`sk: ${publisherInspectionError}`);
				}
			}
			const publisherSnapshot = () => {
				world.assertOpen();
				if (!world.session.readsAsPublisher) throw new Error("reader_unavailable: publisher inspection requires publisher access");
				if (!inspectionSnapshot) throw new Error("reader_unavailable: publisher inspection unavailable");
				return inspectionSnapshot;
			};
			const publisherSnapshotTick = session.currentWorldTick();
			// The export view is subscribed only when the module lists it
			// (`manifest_export_result`). `manifest_export` is no longer written.
			liveAuthorProgress("manifest_subscription");
			await observeWorldManifestApply(world);
			world.assertOpen();
			const scopedSnapshot = createLiveScopedSnapshotPort({
				session: () => world.session,
				world: { url: resolved.url, db: resolved.db },
			});
			const exploration = createLiveExplorationPort({
				session: () => world.session,
				world: { url: resolved.url, db: resolved.db },
				publisher: session.readsAsPublisher ? {
					snapshot: () => {
						if (publisherInspectionError) throw new Error(publisherInspectionError);
						return publisherSnapshot();
					},
					query: (sql) => createWorldPublisherSqlReader(world, {
						url: resolved.url, db: resolved.db, token,
					})(sql),
				} : undefined,
			});
			cleanup.add(() => scopedSnapshot.close());
			cleanup.add(() => exploration.close());
			const { applyDelta, exportManifest } = createWorldAuthorManifestPort(world, liveAuthorProgress);
			return guardWorldPort(world, {
				target: createLiveAuthorTarget({
					db: () => world.snapshot(),
					applyDelta,
					scopedSnapshot,
					readsAsPublisher: () => session.readsAsPublisher,
					readsAsWorldAdmin: () => session.readsAsWorldAdmin,
				}),
				scenes: createLiveScenesPort({
					session: () => world.session,
					endpoint: () => `${resolved.url}/${resolved.db}`,
					apply: applyDelta,
				}),
				grants: createLiveGrantsPort({
					session: () => world.session,
					endpoint: () => `${resolved.url}/${resolved.db}`,
					apply: applyDelta,
					writeArtifact: async (path, text) => {
						world.assertOpen();
						writeFileSync(resolve(path), text);
					},
				}),
				exportManifest,
				applyset: createLiveApplysetPort({
					world: world.binding,
					session: () => world.session,
					enqueueAndWait: applyManifest,
					rootPathFor: applysetRootPath,
					definitionTablesSubscribed: true,
					publisherSnapshot: inspectionSnapshot ? publisherSnapshot : undefined,
					publisherInspectionError,
					scopedSnapshot,
				}),
				canI: createLiveCanIPort({
					conn: session.conn as never,
					db: () => world.snapshot() as never,
				}),
				explainDisclosure: createWorldDisclosurePort(world, {
					publisherInspectionError,
					publisherIdentities: () => publisherSnapshot()?.raw_actor_identity?.iter() ?? [],
				}),
				readInstance: session.readsAsPublisher
					? publisherInspectionError ? {
						get: () => ({ ok: false, code: "reader_unavailable", message: publisherInspectionError! }),
						describe: () => ({ ok: false, code: "reader_unavailable", message: publisherInspectionError! }),
					} : createOwnerInstanceRead({
						snapshot: () => publisherSnapshot() as OwnerSnapshot,
						worldTick: () => publisherSnapshotTick,
						get readsAsPublisher() { return world.session.readsAsPublisher; },
					})
					: createScopedInstanceRead(scopedSnapshot),
				exploration,
				get readsAsPublisher() { return world.session.readsAsPublisher; },
				connectedIdentity: connectedIdentityHex(session.authenticatedIdentity),
				close,
			});
		});
	} catch (error) {
		try {
			close();
		} catch {
			// The socket may already be closed.
		}
		throw error instanceof Error ? error : new Error(String(error));
	}
}

function connectedIdentityHex(value: unknown): string {
	if (typeof value === "string") return value.replace(/^0x/i, "").toLowerCase();
	if (value && typeof value === "object" && "toHexString" in value) {
		const hex = (value as { toHexString?: () => string }).toHexString;
		if (typeof hex === "function") return hex.call(value).replace(/^0x/i, "").toLowerCase();
	}
	return "";
}

function publisherAnswerFields(
	live: LiveConnection,
	toolName: string,
): {
	reads_as_publisher: boolean;
	connected_identity: string;
	note?: string;
} {
	return connectedAuthorAnswer({
		readsAsPublisher: live.readsAsPublisher,
		connectedIdentity: live.connectedIdentity,
		readsPlacedInstances: PLACED_INSTANCE_READ_TOOLS.has(toolName),
	});
}

// ---------------------------------------------------------------------------
// PLAYER tools: binding-keyed session daemon (#1990 slice 3). Every PLAYER
// tool dispatches through `@spellkave/host`'s `ensureDaemon` + a one-shot
// JSONL `invoke` frame over its unix socket — `sk` itself never holds the
// live SpacetimeDB connection; the daemon does, persisting across `sk`
// invocations (idle-timeout, `sk session list`/`stop` below manage it).
// ---------------------------------------------------------------------------

/**
 * `--profile <name>` (#2002): `sk` as the third consumer of the shared
 * persona-profile FILE contract (`profiles/<name>.toml` + `last_used_profile`
 * state under the XDG config/state roots, pinned by
 * `openspec/specs/spellkave-cli`) — reusing `@spellkave/world-client`'s
 * `loadProfileFromDisk`/`resolveConnection`/`CredentialRef` chain, the SAME
 * seam the session connection controller uses. The
 * Rust `spellkave` CLI has its own implementation of the same contract
 * (`client/src/profile.rs`/`resolve.rs`) — the shared artifact is the file
 * format, never code.
 */
function resolveProfileToken(profile: PersonaProfile): string {
	return profile.identity.credential === undefined
		? resolveSpacetimeLoginToken()
		: resolveCredential(profile.identity.credential);
}

function profileErrorMessage(name: string | undefined, err: unknown): string {
	const detail = err instanceof Error ? err.message : String(err);
	return name === undefined ? `--profile: ${detail}` : `--profile ${name}: ${detail}`;
}

interface ProfileChainResult {
	url: string;
	db: string;
	actorId: string | undefined;
	profileName: string | undefined;
	profileSource: ProfileSource | undefined;
	profileObj: PersonaProfile | undefined;
}

/**
 * Resolve url/db/actor (never token — see `resolveBinding`, which needs the
 * url/db checks to fire before it bothers resolving a credential) through the
 * precedence `--actor` (explicit flag) > `--profile <name>` > the plain env
 * chain (`SPELLKAVE_URL`/`SPELLKAVE_DB`/`SPELLKAVE_ACTOR`). A profile ALWAYS
 * supplies `connection.{url,db}` and `identity.in_world_self` once selected
 * (required, non-empty fields in the persona contract), so every field below
 * comes from the selected profile except an explicit `--actor` override.
 */
function resolveConnectionViaProfileChain(options: GlobalOptions): ProfileChainResult {
	const explicitActor = options.actorId;
	const envUrl = process.env[cliEnvironment.worldUrl.name];
	const envDb = process.env[cliEnvironment.database.name];
	const envActor = process.env[cliEnvironment.actor.name];

	const legacy = (): ProfileChainResult => ({
		url: envUrl ?? "",
		db: envDb ?? CLI_DEFAULT_DATABASE,
		actorId: explicitActor ?? envActor,
		profileName: undefined,
		profileSource: undefined,
		profileObj: undefined,
	});

	// Fast path: the plain env chain alone already resolves url+actor and no
	// `--profile` was requested — behaves EXACTLY as before #2002, touching
	// no profile-chain filesystem state (`resolveCliPaths`/
	// `readLastUsedProfile`) at all.
	if (options.profileName === undefined && envUrl && (explicitActor ?? envActor)) {
		return legacy();
	}

	const paths = resolveCliPaths();
	const lastUsed = options.profileName === undefined ? readLastUsedProfile(paths) : undefined;
	let resolved: ResolvedConnection;
	try {
		resolved = resolveConnection(
			options.profileName === undefined ? {} : { profile: options.profileName },
			{
				paths,
				built_in_url: envUrl ?? "",
				built_in_db: envDb ?? CLI_DEFAULT_DATABASE,
				last_used_profile: lastUsed,
			},
		);
	} catch (err) {
		throw new UsageError(profileErrorMessage(options.profileName, err));
	}

	// No profile resolved at all (no flag, no last-used state, no app-config
	// default) — the plain env chain's own url/actor checks in `resolveBinding`
	// still apply, unchanged.
	if (resolved.profile === undefined) return legacy();

	let profileObj: PersonaProfile;
	try {
		profileObj = loadProfileFromDisk(checkedProfileFile(paths, resolved.profile));
	} catch (err) {
		throw new UsageError(profileErrorMessage(resolved.profile, err));
	}

	return {
		url: resolved.url,
		db: resolved.db,
		actorId: explicitActor ?? profileObj.identity.in_world_self,
		profileName: resolved.profile,
		profileSource: resolved.profile_source,
		profileObj,
	};
}

/**
 * Write `last_used_profile` under the resolved state root. Convenience state, never
 * connection authority — a write failure here must never fail the tool call
 * that triggered it (#2002 decision 4).
 */
function rememberProfile(name: string): void {
	try {
		writeLastUsedProfile(resolveCliPaths(), name);
	} catch {
		// Remembered profile is convenience state, never connection authority.
	}
}

/**
 * Resolve the `(url, db, identity, actor)` binding a PLAYER invocation keys
 * its daemon on. `identity` is a SHA-256 of the resolved token (never the raw
 * token) — `SessionDispatcher` echoes the binding verbatim in `hello`/`status`
 * responses (`@spellkave/host/node`'s `daemon.ts`), so the binding itself
 * must stay a safe thing to hand back over the socket. `context` names who
 * needed the binding, for the loud "missing SPELLKAVE_URL"/"missing --actor"
 * errors below — never a silent guess. `profile` (when set) tells the caller
 * WHICH resolved-profile behaviors to run (stderr announce for `last_used`,
 * remember-on-use for `flag` — see `runPlayerTool`); `resolveBinding` itself
 * stays free of stderr/fs-write side effects so `playerAvailability` (`sk
 * list`) and `sk session stop` can share it safely.
 */
function resolveBinding(
	options: GlobalOptions,
	context: string,
): {
	binding: SessionBinding;
	token?: string;
	profile?: { name: string; source: ProfileSource };
} {
	const chain = resolveConnectionViaProfileChain(options);
	if (chain.url.length === 0) {
		throw new UsageError(
			`${context} needs SPELLKAVE_URL — set it directly or select a configured profile ` +
				"with --profile <name>.",
		);
	}
	if (chain.actorId === undefined || chain.actorId.length === 0) {
		throw new UsageError(
			`${context} needs an actor — pass \`--actor <id>\`, set SPELLKAVE_ACTOR, or resolve one ` +
				"through --profile <name> (or a remembered last-used profile).",
		);
	}
	const token =
		chain.profileObj === undefined || chain.profileName === undefined
			? resolveLiveToken(chain.url, chain.db)
			: resolveProfileToken(chain.profileObj);
	const identity = token === undefined ? "anonymous" : sha256HexNode(token);
	return {
		binding: { url: chain.url, db: chain.db, identity, actorId: chain.actorId },
		...(token === undefined ? {} : { token }),
		...(chain.profileName === undefined || chain.profileSource === undefined
			? {}
			: { profile: { name: chain.profileName, source: chain.profileSource } }),
	};
}

/** Backwards-compatible CLI test seam; the implementation now belongs to `@spellkave/host/node`. */
export type EnsureDaemon = SessionEnsureDaemon;

/**
 * `ensureDaemon`'s default spawn target relies on `bin/spellkave-host-daemon.js`'s
 * OWN `#!/usr/bin/env tsx` shebang resolving on the spawned child's `PATH` —
 * true under `pnpm`/`just`, not guaranteed for an arbitrary parent process
 * (flagged on `DEFAULT_DAEMON_BIN`, `@spellkave/host/node`'s `spawn.ts`).
 * Use `node --import <tsx loader> <daemon bin>` so the daemon itself owns
 * the startup IPC channel. Both paths are resolved once via Node's module
 * resolution (`require.resolve`, honoring each package's `exports` map),
 * never `PATH`.
 */
let cachedDaemonCommand: DaemonCommand | undefined;
function sessionDaemonCommand(): DaemonCommand {
	if (cachedDaemonCommand === undefined) {
		// `require.resolve` (via `createRequire`), not `import.meta.resolve`:
		// both honor each package's `exports` map identically, but
		// `import.meta.resolve` is unavailable under Vitest's SSR module
		// runtime (`vite-node`) — this needs to resolve the same way whether
		// `sk` is run for real or exercised by `__tests__/player.test.ts`.
		const require = createRequire(import.meta.url);
		const loader = pathToFileURL(require.resolve("tsx")).href;
		const sessionNodeEntryDir = dirname(require.resolve("@spellkave/host/node"));
		const daemonBin = join(sessionNodeEntryDir, "..", "..", "bin", "spellkave-host-daemon.js");
		cachedDaemonCommand = { command: process.execPath, args: ["--import", loader, daemonBin] };
	}
	return cachedDaemonCommand;
}

/*
 * `--target`'s local `AuthorTarget` construction is `resolveLocalAuthorTarget`
 * (`@spellkave/author-tools/node/authoring`, #2004).
 * It resolves `--target`/`--fixtures-root` to absolute paths (this used to
 * happen here directly) and rejects a blank directory loudly — an explicit
 * `--target ""` used to silently resolve to the current working directory;
 * it now surfaces as a `UsageError` instead.
 */
function configuredDependencies(options: GlobalOptions, io: RecordIo): Record<string, string> {
	// An explicit fixture-root retains the legacy per-call override.
	if (options.fixturesRoot !== undefined && Object.keys(options.config.dependencies).length > 0) {
		io.err("sk: --fixtures-root overrides configured dependency mappings for this call");
	}
	return options.fixturesRoot !== undefined
		? {}
		: Object.fromEntries(
				Object.entries(options.config.dependencies).map(([id, entry]) => [id, entry.value]),
			);
}

function buildContext(
	options: GlobalOptions,
	io: RecordIo,
	liveTarget: AuthorTarget | undefined,
	exportManifest?: (bundleId: string) => Promise<ManifestExportRow>,
	applyset?: ApplysetPort,
	canI?: import("@spellkave/author-tools").CanIPort,
	readInstance?: InstanceRead,
	explainDisclosure?: AuthorToolContext["explainDisclosure"],
	grants?: GrantsPort,
	liveExploration?: ExplorationPort,
	scenes?: AuthorToolContext["scenes"],
): AuthorToolContext {
	const dependencyManifests = configuredDependencies(options, io);
	const workspace = createFileAuthorWorkspace(resolve(options.workspaceDir));
	const recordFinding = createAuthorFindingRecorder({ surface: "cli" });
	let target: AuthorTarget | undefined = liveTarget;
	if (target === undefined && options.targetDir !== undefined) {
		try {
			target = resolveLocalAuthorTarget(options.targetDir, {
				fixturesRoot: options.fixturesRoot,
				dependencyManifests,
				readPendingManifest: workspace.readToml,
			}).target;
		} catch (err) {
			if (err instanceof LocalAuthorTargetDirectoryError) {
				throw new UsageError(`--target: ${err.message}`);
			}
			throw err;
		}
	}
	return {
		callStyle: "cli",
		workspace,
		...(grants === undefined ? {} : { grants }),
		// Each source only when this call can read it; an unserved one says how to get it.
		exploration: (() => {
			const files = createFileExplorationReaders({
				workspace,
				workspacePath: resolve(options.workspaceDir),
				localPath: options.targetDir,
				fixturesRoot: options.fixturesRoot,
				dependencyManifests,
			});
			return composeExplorationPort({
				workspace: files.workspace,
				...(options.targetDir === undefined ? {} : { local: files.local }),
				...(liveExploration === undefined ? {} : { live: liveExploration }),
			}, {
				live: options.targetDir === undefined
					? "Put --live (and --profile <name> if needed) before the command to read the connected world."
					: "--live reads the connected world but excludes --target: run the command with --live instead of --target.",
				local: "Source local needs a manifest, but no --target was given: pass --target <manifest.toml or a directory holding manifest.toml> before the command.",
			});
		})(),
		...(scenes === undefined ? {} : { scenes }),
		// Findings are a first-class result of an authoring run, not a log
		// line — `spellkave_declare_inexpressible` reporting "the substrate
		// cannot express this" is a SUCCESSFUL outcome per its own docs. Emit
		// them on the JSONL stream so a script gets them alongside results.
		//
		// NESTED, not spread: `AuthorFinding` carries its own `kind`
		// discriminator (`doc_gap` / `inexpressible`), which a spread would
		// silently write over ADR-0002's line-level `kind`. Two discriminators
		// at two levels, neither shadowing the other.
		//
		// The shared host port keeps the finding in the local findings log, as on
		// every other host; its receipt is what the tool answers.
		onFinding: (finding: AuthorFinding) => {
			const receipt = recordFinding(finding);
			io.record({ kind: "finding", finding });
			return receipt;
		},
		...(target === undefined ? {} : { target }),
		...(exportManifest === undefined ? {} : { exportManifest }),
		...(applyset === undefined ? {} : { applyset }),
		...(canI === undefined ? {} : { canI }),
		...(readInstance === undefined ? {} : { readInstance }),
		...(explainDisclosure === undefined ? {} : { explainDisclosure }),
		...(options.defaultBundle === undefined ? {} : { defaultBundle: options.defaultBundle }),
	};
}

/**
 * Look `name` up in a registry tool list. Shared by the AUTHOR (in-process)
 * and PLAYER (daemon-dispatched) lookups below — the prefix-tolerance rule is
 * the same for both, and the lookup itself is what keeps tool membership
 * registry-derived rather than name-cased per call site.
 */
function findDefinition<T extends { name: string }>(
	defs: readonly T[],
	name: string,
): T | undefined {
	// Callers may drop the registry's `spellkave_` prefix — `sk query` and
	// `sk spellkave_query` are the same tool. The prefix exists so a model
	// sees Spellkave tools as a namespaced family; a shell caller has no such
	// ambiguity to resolve.
	const wanted = name.startsWith("spellkave_") ? name : `spellkave_${name}`;
	return defs.find((def) => def.name === wanted);
}

function definitionFor(name: string) {
	return findDefinition(authorFacingToolDefinitions, name);
}

function playerDefinitionFor(name: string): PlayerFacingToolDefinition | undefined {
	return findDefinition(playerFacingToolDefinitions, name);
}

/**
 * CLI examples of a registry tool: the hand-written `cli.examples`, then one command per
 * contract example whose args can be typed as flags and positionals. The same args feed the
 * model's example calls, so the two cannot drift.
 */
function toolCliExamples(def: {
	name: string;
	parameters: unknown;
	cli?: { positionals?: readonly string[]; examples?: readonly { command: string; description: string }[] };
	examples?: readonly { args: Readonly<Record<string, unknown>>; description: string }[];
}): { command: string; description: string }[] {
	const generated = (def.examples ?? []).flatMap((example) => {
		const command = exampleCommand(def.name, def.parameters as TSchema, example.args, def.cli?.positionals);
		return command === undefined ? [] : [{ command, description: example.description }];
	});
	return [...(def.cli?.examples ?? []), ...generated];
}

function flagSummaries(def: { parameters: unknown }) {
	return deriveFlags(def.parameters as TSchema).map((spec) => ({
		flag: spec.flag,
		kind: spec.kind,
		required: spec.required,
	}));
}

/**
 * Whether a PLAYER tool call would resolve a binding right now — reuses
 * `resolveBinding` itself (same URL/actor checks, same messages `runPlayerTool`
 * throws) rather than re-deriving the rule, so `sk list`'s `available`/`reason`
 * can never drift from what actually happens on a real invocation.
 * `resolveBinding` does only local env/file reads (no network), so calling it
 * here — for every PLAYER tool, on every `sk list` — is safe and cheap.
 */
function playerAvailability(
	def: PlayerFacingToolDefinition,
	options: GlobalOptions,
): { available: boolean; reason?: string } {
	try {
		resolveBinding(options, def.name);
		return { available: true };
	} catch (err) {
		return { available: false, reason: err instanceof Error ? err.message : String(err) };
	}
}

function authorToolSummary(
	def: (typeof authorFacingToolDefinitions)[number],
	options: GlobalOptions,
) {
	const available = isAvailable(def.name, options);
	return {
		name: def.name,
		label: def.label,
		facing: "author" as const,
		available,
		...(available ? {} : { reason: unavailableReason(def.name) }),
		flags: flagSummaries(def),
	};
}

function playerToolSummary(def: PlayerFacingToolDefinition, options: GlobalOptions) {
	const { available, reason } = playerAvailability(def, options);
	return {
		name: def.name,
		label: def.label,
		facing: "player" as const,
		available,
		...(reason === undefined ? {} : { reason }),
		flags: flagSummaries(def),
	};
}

function byName<T extends { name: string }>(left: T, right: T): number {
	return left.name < right.name ? -1 : left.name > right.name ? 1 : 0;
}

function alphabetically<T extends { name: string }>(definitions: readonly T[]): T[] {
	return [...definitions].sort(byName);
}

/** Native spellings share one registry mapping between invocation and help. */
function registryCommand(command: string, subcommand?: string): string {
	if (command === "can-i") return "can_i";
	if (command === "grant") return "grant_role";
	if (command === "revoke") return "revoke_role";
	if (command === "grants") {
		if (subcommand === "prepare-hand-over") return "prepare_hand_over";
		if (subcommand === "hand-over") return "hand_over_role";
		if (subcommand === "export") return "export_grants";
		return "list_grants";
	}
	return command;
}

/** Built-in help shared with reference generation; never loads config or plugins. */
function renderBuiltinHelp(
	io: Pick<RecordIo, "err">,
	toolName: string,
	subcommand?: string,
	registry: PluginConfigRegistry = NO_PLUGIN_CONFIG,
): boolean {
	const coreGroup = CORE_OPERATION_GROUPS.find(group => group.name === toolName);
	if (coreGroup) { io.err(coreGroup.help); return true; }
	if (toolName === "world") { io.err(WORLD_HELP); return true; }
	if (toolName === "login" || toolName === "logout") { io.err(LOGIN_HELP); return true; }
	if (toolName === "version") {
		io.err("sk version — print installed CLI, source, docs, bindings and plugin versions (alias: sk --version).");
		io.err("Prints text by default; --format json emits the version record.");
		io.err("Versions come from each package.json at runtime; unavailable versions are null.");
		io.err("JSON includes cli.commit when available, docs.revision and the pinned bindings.version. Use --format json for structured output.");
		return true;
	}
	if (toolName === "agent") {
		if (subcommand !== undefined && !Object.hasOwn(AGENT_ROLES, subcommand)) throw new UsageError(AGENT_HELP);
		io.err(AGENT_HELP);
		return true;
	}
	if (toolName === "player") { io.err(PLAYER_CREATE_HELP); return true; }
	if (toolName === "config") {
		io.err("sk config — inspect or change shell defaults");
		io.err("");
		io.err("Usage:");
		io.err("  sk config show");
		io.err("  sk config path");
		io.err("  sk config set --project <key> <value>");
		io.err("  sk config set --global <key> <value>");
		io.err("  sk config unset --project|--global <key>");
		io.err("  sk config get-contexts");
		io.err("  sk config use-context <profile>");
		io.err("  sk config current-context");
		io.err("  sk config view");
		io.err(PROFILE_CREATE_HELP);
		io.err("");
		io.err("Contexts are persona profiles (profiles/<name>.toml); the current context is");
		io.err("remembered per git worktree. Author path (--live, apply) precedence:");
		io.err("  --profile > SPELLKAVE_URL/SPELLKAVE_DB > current context. When the environment");
		io.err("  overrides a context naming another world, sk warns once on stderr.");
		io.err("");
		io.err(
			"Common keys: author.workspace, author.target, author.dependencies.<bundle>, author.default-bundle, author.tool-loading, output.format",
		);
		if (registry.size) {
			io.err("Plugin keys (project > global; original strings):");
			for (const [name, entry] of registry) io.err(`  ${name} — ${entry.declaration.description} (${entry.owner})`);
		}
		io.err("Precedence: flags > environment > project > global > built-in.");
		io.err("");
		io.err(CONFIG_COMMON_CHANGES);
		return true;
	}
	if (toolName === "get" || toolName === "describe") {
		io.err(
			toolName === "get"
				? "sk get — list or fetch an admitted authored instance row"
				: "sk describe — one authored entity plus admitted belonging and place",
		);
		io.err("");
		io.err("Usage:");
		io.err("  sk get <kind> [<key>] [--bundle <id>] [--pattern <text>] [--fields a,b] [--limit n]");
		io.err("  sk describe <key> [--bundle <id>]");
		io.err("");
		io.err("Connects on the author path (no --live), using publisher closure when admitted");
		io.err("or the caller's scoped reader with coverage. Exit 0 on a row or listing, 2 on");
		io.err(
			"an unknown/out-of-scope key or unavailable reader, 1 on usage or an unreachable world.",
		);
		io.err("Does not call r_export_manifest; authored_entities_only remains a reader limit.");
		return true;
	}
	if (toolName === "explore") { renderExploreHelp(io); return true; }
	if (toolName === "session") {
		if (subcommand !== undefined && subcommand !== "list" && subcommand !== "stop")
			throw new UsageError(`sk session: expected list or stop, got ${JSON.stringify(subcommand)}`);
		io.err("sk session — inspect or stop the local player-session daemons");
		io.err("Usage:");
		if (subcommand !== "stop") io.err("  sk session list");
		if (subcommand !== "list") {
			io.err("  sk session stop [<hash-or-socket-path> | --all]");
			io.err("With no selector, stop the session selected by the current --actor/--profile/world.");
		}
		io.err("Examples:");
		io.err("  sk session list");
		if (subcommand !== "list") io.err("  sk session stop <hash>");
		return true;
	}
	if (toolName === "grants" && subcommand === "restore") {
		io.err("sk grants restore — preview a grant artifact; --apply commits the reviewed restore");
		io.err("Usage: sk grants restore <artifact.json> [--rebase-expiry] [--apply]");
		return true;
	}
	if (toolName === "tutorial") {
		for (const line of TUTORIAL_HELP) io.err(line);
		return true;
	}
	if (toolName === "events") {
		io.err("sk events --drain — drain pending world-push events for this binding");
		io.err("");
		io.err("Usage:");
		io.err("  sk events --drain");
		io.err("");
		io.err(
			"Every PLAYER invoke already piggybacks pending WorldEvents as extra JSONL lines (kind: push).",
		);
		io.err("This command drains the same session-lifetime builder without running a PLAYER tool.");
		return true;
	}
	const fileCommand = FILE_COMMAND_HELP[toolName];
	if (fileCommand !== undefined) {
		io.err(`sk ${toolName} — ${fileCommand.summary}`);
		io.err("");
		io.err(fileCommand.usage);
		return true;
	}
	return false;
}

function renderHelp(
	io: Pick<RecordIo, "err">,
	options: GlobalOptions,
	toolName?: string,
	plugins: readonly SkPlugin[] = [],
	subcommand?: string,
): void {
	if (toolName === undefined) {
		io.err(USAGE);
		io.err("Registry tools — derived from canonical role surfaces, never listed here.");
		io.err("Run `sk help <tool>` for one tool's schema-derived flags.");
		io.err("");
		io.err("AUTHOR (offline, or connected via --target/--live):");
		for (const def of alphabetically(authorFacingToolDefinitions)) {
			const mark = isAvailable(def.name, options) ? " " : "!";
			io.err(`  ${mark} ${def.name.replace(/^spellkave_/, "").padEnd(24)} ${def.label}`);
		}
		io.err("");
		io.err(
			"PLAYER (always connected via the session daemon — needs --actor/--profile/SPELLKAVE_URL resolvable):",
		);
		for (const def of alphabetically(playerFacingToolDefinitions)) {
			const mark = playerAvailability(def, options).available ? " " : "!";
			io.err(`  ${mark} ${def.name.replace(/^spellkave_/, "").padEnd(24)} ${def.label}`);
		}
		io.err("");
		io.err("  ! = unavailable with the current options; run the tool to see why.");
		io.err("");
		io.err("Configuration:");
		io.err("    login / logout           sign in to a profile or remove its stored OIDC tokens");
		io.err("    config show              effective values and where each came from");
		io.err("    config path              global and project config file locations");
		io.err("    config set               write one explicit project or global value");
		io.err("    config get-contexts      profiles you can author against; marks the current one");
		io.err("    config use-context       select this worktree's world for --live / apply");
		io.err("    config view              the world connection the author path uses now, and why");
		io.err("");
		// Listed apart because they ARE different in kind, not merely in
		// implementation: these take filesystem paths, which no registry tool
		// does. Collapsing the two groups would teach a reader that `sk`'s
		// surface is uniform when the boundary is exactly what keeps the
		// registry host-neutral.
		io.err("File commands — take a manifest path; not registry tools (see `sk help <command>`):");
		for (const [name, command] of Object.entries(FILE_COMMAND_HELP).sort(([left], [right]) =>
			left < right ? -1 : left > right ? 1 : 0,
		)) {
			io.err(`    ${name.padEnd(24)} ${command.summary}`);
		}
		io.err("");
		if (plugins.length > 0) {
			io.err("Plugins — command groups from sk.plugins (see `sk help <group>`):");
			for (const plugin of plugins) {
				io.err(`    ${plugin.root.name.padEnd(24)} ${plugin.root.description}`);
			}
			io.err("");
		}
		io.err("Core: sk plugin list · sk tool <registry-name> (explicit form of any registry tool)");
		io.err("      sk tutorial check <id> (did a world reach a tutorial's end state)");
		io.err("");
		io.err("Agents: run 'sk skill' for the skill; plain 'sk' for the topic areas.");
		return;
	}
	const builtin = renderBuiltinHelp(io, toolName, subcommand, options.config.registry);
	if (builtin) return;
	const registryName = registryCommand(toolName, subcommand);
	const def = definitionFor(registryName) ?? playerDefinitionFor(registryName);
	if (def === undefined) throw new UsageError(unknownToolMessage(toolName));
	const nativePath =
		toolName === "grants" && registryName !== "list_grants"
			? `${toolName} ${subcommand}`
			: toolName;
	io.err(`sk ${nativePath} — ${def.label}`);
	const authorDefinition = authorFacingToolDefinitions.some(
		(candidate) => candidate.name === def.name,
	);
	const availability = authorDefinition
		? {
				available: isAvailable(def.name, options),
				reason: unavailableReason(def.name),
			}
		: playerAvailability(def as PlayerFacingToolDefinition, options);
	if (!availability.available && availability.reason !== undefined) {
		io.err(`Unavailable: ${availability.reason}`);
	}
	// PLAYER tools are never in `authorFacingToolDefinitions` (disjoint
	// registries, see `runCli`'s dispatch) — this membership check, not a
	// name literal, is what tells a reader which dispatch path applies.
	if (!authorDefinition) {
		io.err(
			"(PLAYER tool — dispatches through the session daemon; needs --actor/--profile/SPELLKAVE_URL resolvable.)",
		);
	}
	io.err("");
	io.err(def.description);
	io.err("");
	if (!renderFlags(io, def.parameters as TSchema, [], def.cli?.positionals)) return;
	const examples = toolCliExamples(def);
	if (examples.length > 0) {
		io.err("");
		io.err("Examples:");
		for (const example of examples) {
			io.err(`  ${example.command.padEnd(48)} ${example.description}`);
		}
	}
	return;
}

/** Schema-derived flag help, shared by registry tools and plugin verbs. False when there are no flags. */
function renderFlags(
	io: Pick<RecordIo, "err">,
	schema: TSchema,
	positionals: readonly string[] = [],
	alternativePositionals: readonly string[] = [],
): boolean {
	const flags = deriveFlags(schema).filter((flag) => !positionals.includes(flag.name));
	if (flags.length === 0) {
		io.err("Takes no parameters.");
		return false;
	}
	io.err("Flags:");
	for (const spec of flags) {
		const suffix = spec.kind === "boolean" ? "" : ` <${spec.choices?.join("|") ?? spec.kind}>`;
		const requirement = spec.required
			? alternativePositionals.includes(spec.name)
				? `  (required positionally or with ${spec.flag})`
				: "  (required)"
			: "";
		io.err(`  ${spec.flag}${suffix}${requirement}`);
		if (spec.description !== undefined) io.err(`      ${spec.description}`);
		if (spec.kind === "json") {
			io.err("      Structured — pass JSON, or supply the whole payload with --json.");
		}
	}
	return true;
}

// --- Plugins (ADR-0144 D-3): one root namespace, groups mounted from `sk.plugins`. ---

/** Native built-in command trees use the same operation dispatcher as plugins. */
export const CORE_OPERATION_GROUPS = [seatCommand, areaCommand, skillCommand, machineCommand, auditCommand] as const;

/**
 * Commands the core itself owns at the root. `runCliDispatch` may only branch
 * on names listed here; a test holds the two in step, so a new core command
 * cannot be shadowed by a plugin group without a load error.
 */
export const CORE_COMMANDS: readonly string[] = [
	...CORE_OPERATION_GROUPS.map(group => group.name),
	"agent",
	"world",
	"version",
	"login",
	"logout",
	"list",
	"tools",
	"help",
	"config",
	"player",
	"session",
	"events",
	"plugin",
	"tool",
	"apply",
	"can-i",
	"get",
	"describe",
	"explain",
	"explore",
	"grant",
	"grants",
	"revoke",
	"tutorial",
];

/** Command names and registries the topic areas sort. */
export function docsAreaRegistries(): AreaRegistries {
	return {
		commands: [...CORE_COMMANDS, ...FILE_COMMAND_NAMES],
		authorTools: authorFacingToolDefinitions,
		playerTools: playerFacingToolDefinitions,
	};
}

/** Every non-plugin root name, mapped to a label naming its owner. */
function rootReservations(): Map<string, string> {
	const reserved = new Map<string, string>();
	for (const name of CORE_COMMANDS) reserved.set(name, `core command ${name}`);
	for (const name of Object.keys(FILE_COMMAND_HELP)) reserved.set(name, `file command ${name}`);
	for (const def of [...authorFacingToolDefinitions, ...playerFacingToolDefinitions]) {
		reserved.set(def.name, `registry tool ${def.name}`);
		reserved.set(def.name.replace(/^spellkave_/, ""), `registry tool ${def.name}`);
	}
	return reserved;
}

function pluginVerbSummaries(plugins: readonly SkPlugin[]) {
	return plugins.flatMap((plugin) =>
		verbPaths(plugin.root).map((path) => {
			const node = resolveNode(plugin.root, path).node as SkVerb;
			return {
				name: path.join(" "),
				path,
				label: node.description,
				facing: "plugin" as const,
				package: plugin.package,
				available: true,
				flags: flagSummaries(node),
			};
		}),
	);
}

const PLUGIN_LIST_USAGE = "usage: sk plugin list";
const EXPLICIT_TOOL_USAGE = "usage: sk tool <registry-name> [flags]";

function renderPluginHelp(io: Pick<RecordIo, "err">, plugin: SkPlugin, tokens: readonly string[]): void {
	const { node, path } = resolveNode(plugin.root, tokens);
	io.err(`sk ${path.join(" ")} — ${node.description}`);
	io.err(`(plugin ${plugin.package})`);
	io.err("");
	if (node.kind === "group") {
		io.err("Commands:");
		for (const child of node.children) {
			const suffix = child.kind === "group" ? " …" : "";
			io.err(`    ${`${child.name}${suffix}`.padEnd(24)} ${child.description}`);
		}
		io.err("");
		io.err(`Run \`sk help ${path.join(" ")} <command>\` for one command's flags.`);
		return;
	}
	const positionals = (node.positionals ?? []).map((name) => ` [${name}]`).join("");
	io.err(`Usage: sk ${path.join(" ")}${positionals} [flags]`);
	io.err("");
	renderFlags(io, node.parameters as TSchema);
	return;
}

async function runPluginVerb(
	output: RecordIo,
	options: GlobalOptions,
	plugin: SkPlugin,
	argv: readonly string[],
	host: OperationHost,
	invocation: CliInvocationPorts = {},
): Promise<number> {
	const resolved = resolveNode(plugin.root, argv);
	const { path, consumed } = resolved;
	let node = resolved.node;
	// A bare group with a default verb runs that verb; its flags still apply.
	if (node.kind === "group" && node.default !== undefined) {
		const wanted = node.default;
		const fallback = node.children.find((child) => child.name === wanted);
		if (fallback?.kind === "verb") {
			node = fallback;
			path.push(fallback.name);
		}
	}
	if (node.kind === "group") {
		throw new UsageError(
			`sk ${path.join(" ")}: choose one of: ${node.children.map((child) => child.name).join(", ")} ` +
				`— run \`sk help ${path.join(" ")}\`.`,
		);
	}
	const schema = node.parameters as TSchema;
	const params = parseToolArgs(deriveFlags(schema), argv.slice(consumed), node.positionals);
	if (!typeboxCheck(schema, params)) {
		const errors = toolArgumentIssues(schema, params);
		const failure = new ToolArgumentValidationError(node.name, errors);
		return projectOperationCli(node.operation, { out: output }, Promise.reject(failure), {
			renderError() {
				output.record({
					kind: "error", scope: "usage", command: path.join(" "),
					message: `invalid parameters: ${errors.map(e => `${e.path || "/"} ${e.message}`).join("; ")}`,
				});
			},
		});
	}
	const context: SkContext = {
		...invocation,
		out: output,
		host,
		config: configValues(options.config),
		resolveConnection: () => resolveLiveConnection(options.profileName),
	};
	return runOperationCli(node.operation, params, context, node);
}

// --- File commands: the fs half (#1983). See `./bundle.ts`'s header for why
// these are NOT registry tools. Kept in one table so `sk help` can list them
// as a distinct group and `__tests__/registry-parity.test.ts` can assert that
// no name here ever shadows a registry tool. ---

interface FileCommandMetadata {
	summary: string;
	usage: string;
}

/**
 * `sk skill path`'s answer, resolved once from THIS package's own install
 * location — `import.meta.url`-relative, never cwd-relative, so it prints
 * the right path whether `sk` is invoked from inside this monorepo or from
 * an arbitrary directory after an external install (the docs-packaging
 * contract this file command exists to serve). `cli.ts` lives at
 * `<pkg>/src/cli.ts`; the packaged skill ships one level up, at
 * `<pkg>/skill/SKILL.md` (see this package's own `package.json` `files`).
 */
const PACKAGED_SKILL_MD_PATH = fileURLToPath(new URL("../skill/SKILL.md", import.meta.url));

/** Shared parsing for the file commands' path + `--bundle`/`--dep` closure. */
function parseBundleArgs(
	argv: string[],
	command: string,
	boolFlags: string[] = [],
	valueFlags: string[] = [],
): {
	path: string;
	deps: string[];
	bundle: boolean;
	flags: Set<string>;
	values: Map<string, string>;
} {
	const deps: string[] = [];
	const flags = new Set<string>();
	const values = new Map<string, string>();
	let path: string | undefined;
	let bundle = false;
	for (let i = 0; i < argv.length; i += 1) {
		const token = argv[i] as string;
		if (token === "--bundle") {
			bundle = true;
		} else if (token === "--dep") {
			const value = argv[++i];
			if (value === undefined) throw new UsageError("--dep: missing manifest path.");
			deps.push(value);
			// A `--dep` without `--bundle` is a silent no-op otherwise: the
			// dependency closure only exists in the merged document.
			bundle = true;
		} else if (boolFlags.includes(token)) {
			flags.add(token);
		} else if (valueFlags.includes(token)) {
			const value = argv[++i];
			if (value === undefined) throw new UsageError(`${token}: missing value.`);
			values.set(token, value);
		} else if (token.startsWith("--")) {
			throw new UsageError(`sk ${command}: unknown flag ${token}.`);
		} else if (path === undefined) {
			path = token;
		} else {
			throw new UsageError(`sk ${command}: unexpected second path ${JSON.stringify(token)}.`);
		}
	}
	if (path === undefined) throw new UsageError(`sk ${command}: requires a manifest path.`);
	return { path, deps, bundle, flags, values };
}

function resolveReadManifestArgs(
	argv: string[],
	options: GlobalOptions,
	command: string,
	valueFlags: string[] = [],
): { argv: string[]; configuredTarget: boolean } {
	let hasPath = false;
	for (let index = 0; index < argv.length; index += 1) {
		const token = argv[index] as string;
		if (token === "--dep" || valueFlags.includes(token)) {
			index += 1;
		} else if (!token.startsWith("--")) {
			hasPath = true;
			break;
		}
	}
	if (hasPath) return { argv, configuredTarget: false };
	if (options.targetDir === undefined) {
		throw new UsageError(
			`sk ${command}: no manifest path and no author.target — ` +
				"pass <manifest.toml> or run `sk config set --project author.target <bundle-dir>`.",
		);
	}
	return {
		argv: [
			options.targetDir.endsWith(".toml")
				? options.targetDir
				: join(options.targetDir, "manifest.toml"),
			"--bundle",
			...argv,
		],
		configuredTarget: true,
	};
}

function shellArg(value: string): string {
	return /^[A-Za-z0-9_./:@+-]+$/.test(value) ? value : `'${value.replace(/'/g, "'\\''")}'`;
}

/** Parse --images for map commands; default auto (env SPELLKAVE_TERMINAL_IMAGES also works). */
function requireImagesMode(raw: string | undefined): TerminalImagesMode {
	if (raw === undefined) return "auto";
	const mode = parseImagesModeFlag(raw);
	if (mode === undefined) {
		throw new UsageError(
			`--images: expected auto|kitty|iterm2|half|quarter|sixel|timg|off; received ${JSON.stringify(raw)}.`,
		);
	}
	return mode;
}

function bundleFollowup(
	command: string,
	path: string,
	deps: string[],
	bundle: boolean,
	configuredTarget: boolean,
): string {
	if (configuredTarget) return `sk ${command}`;
	const args = [shellArg(path)];
	if (bundle) args.push("--bundle");
	for (const dep of deps) args.push("--dep", shellArg(dep));
	return `sk ${command} ${args.join(" ")}`;
}

interface NativeFileCommand<Operations> extends FileCommandMetadata {
	prepare(argv: string[], options: GlobalOptions, operations: Operations, presentation: typeof presentSpatialGraphOnTerminal, extras: CliExtras): {
		params: unknown; verb: Extract<SkNode, { kind: "verb" }>;
	};
}

const VALIDATION_FILE_COMMANDS: Record<string, NativeFileCommand<ReturnType<typeof createValidationFileOperations>>> = {
	delta: {
		summary:
			"Inspect a delta offline, or export the scratch as a delta file without redundant scaffold headers",
		usage:
			"sk delta inspect <delta.toml> --against <roots...>\n" +
			"sk delta export [<delta.toml>] [--out <file>] --against <roots...>\n\n" +
			"Roots are manifest files or directories containing manifest.toml; --against may repeat.\n\n" +
			"inspect validates with the same context as sk validate --bundle --dep <root>..., then reports\n" +
			"scaffold bundle headers a root already defines, potential preservation-sensitive rows, git\n" +
			"tracking, unkeyed regression kinds and census recapture guidance. Read-only and offline:\n" +
			"roots do not establish live state or ownership.\n" +
			"With --format json, emits one delta_inspect_result record. Advisory risks do not fail.\n\n" +
			"export writes a delta without the [[bundles]] headers that the write tools scaffold for\n" +
			"bundles a root defines; such a header would replace the root's own bundle row. Without a\n" +
			"path it reads the scratch workspace (--workspace). Every other row and every header you\n" +
			"wrote yourself stays. With --out it writes that file, never the delta or a root; without,\n" +
			"it prints the TOML. It does not validate, does not change the scratch and sends nothing.\n" +
			"With --format json, emits one delta_export_result record (with `toml` when --out is absent).\n\n" +
			"Exit: 0 valid context or export written, 2 fatal diagnostics or missing includes (inspect),\n" +
			"1 usage/input/tool failure.",
		prepare: (argv, options, operations) => {
			const action = argv[0];
			const exporting = action === "export";
			let rest = argv.slice(1);
			let path: string | undefined;
			if (rest[0] !== undefined && !rest[0].startsWith("-")) {
				path = rest[0];
				rest = rest.slice(1);
			}
			if ((action !== "inspect" && !exporting) || (!exporting && path === undefined)) {
				throw new UsageError(
					"sk delta: expected inspect <delta.toml> --against <roots...> or export [<delta.toml>] [--out <file>] --against <roots...>.",
				);
			}
			const roots: string[] = [];
			let out: string | undefined;
			let inAgainst = false;
			let groupCount = 0;
			for (let index = 0; index < rest.length; index++) {
				const token = rest[index]!;
				if (token === "--against") {
					if (inAgainst && groupCount === 0)
						throw new UsageError("--against: requires a dependency root.");
					inAgainst = true;
					groupCount = 0;
				} else if (exporting && token === "--out") {
					const value = rest[++index];
					if (value === undefined || value.startsWith("-") || out !== undefined)
						throw new UsageError("--out: requires one file path, once.");
					if (inAgainst && groupCount === 0)
						throw new UsageError("--against: requires a dependency root.");
					out = value;
					inAgainst = false;
				} else if (token.startsWith("-") || !inAgainst) {
					throw new UsageError(`sk delta ${action}: unexpected argument ${JSON.stringify(token)}.`);
				} else {
					roots.push(token);
					groupCount++;
				}
			}
			if (roots.length === 0 || (inAgainst && groupCount === 0))
				throw new UsageError("--against: requires at least one dependency root.");
			if (exporting) {
				const source = path ?? join(resolve(options.workspaceDir), "manifest.toml");
				return { params: { path: source, roots, ...(out === undefined ? {} : { out }) }, verb: operationVerb(operations.deltaExport, {
					render(outcome, { out: io }) {
						const result = fileOperationResult(outcome);
						const removed = result.removedScaffoldBundles;
						// A person who asks for the text gets the text alone on stdout, so it can be piped to a file.
						if (result.out === null && io.format === "human") {
							io.rawHuman((result.toml ?? "").replace(/\n$/, ""));
							io.err(removed.length === 0
								? "sk delta export: no scaffold bundle header to remove."
								: `sk delta export: removed the scaffold bundle header of ${removed.join(", ")}.`);
							return;
						}
						io.record({ kind: "delta_export_result", ...result });
						if (result.out !== null)
							io.hint(`Next:\n  sk delta inspect ${shellArg(result.out)} ${roots.map((root) => `--against ${shellArg(root)}`).join(" ")} — check the file against its roots`);
					},
				}) };
			}
			return { params: { path: path as string, roots }, verb: operationVerb(operations.delta, {
				render(outcome, { out: io }) { io.record({ kind: "delta_inspect_result", ...fileOperationResult(outcome) }); },
			}) };
		},
	},
	validate: {
		summary: "Validate a manifest; exit 2 on any fatal diagnostic",
		usage:
			"sk validate [<manifest.toml>] [--bundle] [--dep <manifest>]...\n\n" +
			"Without a path, validates <author.target>/manifest.toml and its include closure.\n" +
			"--bundle merges the root's [[include]] fragments (and each --dep bundle's, for the\n" +
			"depends_on closure) into one document, so cross-row checks a single-file validate\n" +
			"structurally cannot see fire against the real merged catalog. `valid` means no FATAL\n" +
			"diagnostic — the server admits with warnings.\n\n" +
			"Exit: 0 valid, 2 fatal diagnostics present.",
		prepare: (argv, options, operations) => {
			const resolved = resolveReadManifestArgs(argv, options, "validate");
			const { path, deps, bundle } = parseBundleArgs(resolved.argv, "validate");
			return { params: { path, deps, bundle }, verb: operationVerb(operations.validate, {
				render(outcome, { out: io }) {
					const result = fileOperationResult(outcome);
					io.record({ kind: "validate_result", ...result });
					const inspect = bundleFollowup("inspect", path, deps, bundle, resolved.configuredTarget);
					if (result.valid) {
						io.hint(
							`Next:\n  ${bundleFollowup("lint", path, deps, bundle, resolved.configuredTarget)} — check non-fatal authoring problems\n  ${inspect} — review the bundle's populated row kinds`,
						);
					} else {
						const firstCode = result.diagnostics[0]?.code ?? "manifest validation";
						io.hint(
							`Next:\n  sk docs --query ${shellArg(`validation ${firstCode}`)} — understand the first diagnostic\n  ${inspect} — review the bundle's shape and includes`,
						);
					}
				},
			}) };
		},
	},
	lint: {
		summary: "Lint a manifest for non-fatal smells; advisory unless --strict",
		usage:
			"sk lint [<manifest.toml>] [--bundle] [--dep <manifest>]... [--strict]\n\n" +
			"Without a path, lints <author.target>/manifest.toml and its include closure.\n" +
			"The author-time companion to validate: the same rows, but only NON-FATAL duplication\n" +
			"and binding smells (twin actions, dangling spell-capability bindings, delimiter drift,\n" +
			"repeated tag sets). Findings are advisory, so this exits 0 by default; --strict exits 3\n" +
			"when a root-bundle finding fires; dependency findings remain listed. The JSON is identical either way.\n\n" +
			"Exit: 0 always, or 3 under --strict with root findings.",
		prepare: (argv, options, operations) => {
			const resolved = resolveReadManifestArgs(argv, options, "lint");
			const { path, deps, bundle, flags } = parseBundleArgs(resolved.argv, "lint", ["--strict"]);
			return { params: { path, deps, bundle }, verb: operationVerb(operations.lint, {
				failOnFindings: flags.has("--strict"),
				render(outcome, { out: io }) {
					const result = fileOperationResult(outcome);
					io.record({ kind: "lint_result", ...result });
					const validate = bundleFollowup("validate", path, deps, bundle, resolved.configuredTarget);
					const inspect = bundleFollowup("inspect", path, deps, bundle, resolved.configuredTarget);
					io.hint(
						result.clean
							? `Next:\n  ${validate} — confirm fatal validation is also clean\n  ${inspect} — review the bundle's populated row kinds`
							: `Next:\n  sk docs --query "lint findings" — review authoring guidance for these findings\n  ${validate} — confirm the bundle still passes fatal validation`,
					);
				},
			}) };
		},
	},
	patch: {
		summary: "Apply one named patch op to a manifest FILE",
		usage:
			"sk patch <manifest.toml> --op <op> --json '<payload>' --output <file> [--no-validate]\n\n" +
			"The op name is pass-through to the Rust wasm dispatcher, so this gains every op the\n" +
			"crate gains with no change here. An unknown --op fails with `unknown patch op: <op>`;\n" +
			"the authoring engine determines the accepted operation names.\n\n" +
			"Distinct from the registry write verbs (place, define_*, write_rows), and both are\n" +
			"worth having: the verbs author into a workspace and flush to a bundle's ROOT manifest,\n" +
			"while this writes whichever FILE you name — which is how a row lands in a specific\n" +
			"[[include]] fragment of an include-heavy bundle.\n\n" +
			"Nothing is written when validation fails. Exit: 0 written, 2 diagnostics (no write).",
		prepare: (argv, _options, operations) => {
			const { path, values, flags } = parseBundleArgs(
				argv,
				"patch",
				["--no-validate"],
				["--op", "--json", "--output"],
			);
			const op = values.get("--op");
			const output = values.get("--output");
			const raw = values.get("--json");
			if (op === undefined) throw new UsageError("sk patch: requires --op <op>.");
			if (output === undefined) throw new UsageError("sk patch: requires --output <file>.");
			if (raw === undefined) throw new UsageError("sk patch: requires --json '<payload>'.");
			let payload: unknown;
			try {
				payload = JSON.parse(raw);
			} catch (err) {
				throw new UsageError(`sk patch --json: ${(err as Error).message}`);
			}
			if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
				throw new UsageError("sk patch --json: payload must be a JSON object.");
			}
			return { params: { path, op, payload, output, noValidate: flags.has("--no-validate") }, verb: operationVerb(operations.patch, {
				render(outcome, { out: io }) {
					const result = fileOperationResult(outcome), ok = outcome.kind === "ok";
					io.record({ kind: "patch_result", ...result });
					io.hint(
						ok
							? `Next:\n  sk validate ${shellArg(output)} — check the written manifest\n  sk inspect ${shellArg(output)} — review its populated row kinds`
							: `Next:\n  sk docs --query "manifest validation" — understand why nothing was written\n  sk inspect ${shellArg(path)} — review the source manifest`,
					);
				},
			}) };
		},
	},
};

function hasInspectQueryArgs(argv: readonly string[]): boolean {
	return argv.some(token => ["--kind", "--id", "--pattern", "--schema"].includes(token));
}

// This alias uses the existing native AUTHOR query lifetime and renderer.
async function runInspectQuery(io: RecordIo, argv: string[], options: GlobalOptions, connectLive: ConnectLive): Promise<number> {
	const valueFlags = new Set([
		"--kind",
		"--id",
		"--pattern",
		"--bundle",
		"--refs",
		"--source",
	]);
	for (let index = 0; index < argv.length; index += 1) {
		const token = argv[index] as string;
		if (valueFlags.has(token)) {
			index += 1;
		} else if (token !== "--schema" && !token.startsWith("--")) {
			throw new UsageError(
				"sk inspect: a manifest path cannot be combined with --kind/--id/--pattern/--schema; " +
					"use the configured author.target or pass `--target <bundle-dir>` before `inspect`.",
			);
		}
	}
	let queryDetails: Record<string, unknown> | undefined;
	const code = await runTool(
		io,
		{ ...options, renderToolRecords: true },
		"query",
		argv,
		connectLive,
		false,
		"inspect_result",
		(details) => {
			if (typeof details === "object" && details !== null && !Array.isArray(details)) {
				queryDetails = details as Record<string, unknown>;
			}
		},
	);
	if (code !== EXIT_OK) return code;
	const valueAfter = (flag: string): string | undefined => {
		const index = argv.indexOf(flag);
		return index < 0 ? undefined : argv[index + 1];
	};
	const kind = valueAfter("--kind");
	const id = valueAfter("--id");
	if (kind !== undefined) {
		const firstItem =
			Array.isArray(queryDetails?.items) &&
			typeof (queryDetails.items[0] as { id?: unknown } | undefined)?.id === "string"
				? ((queryDetails.items[0] as { id: string }).id ?? undefined)
				: undefined;
		const firstInbound =
			Array.isArray(queryDetails?.inbound_refs) &&
			typeof (queryDetails.inbound_refs[0] as { kind?: unknown } | undefined)?.kind ===
				"string" &&
			typeof (queryDetails.inbound_refs[0] as { id?: unknown } | undefined)?.id === "string"
				? (queryDetails.inbound_refs[0] as { kind: string; id: string })
				: undefined;
		io.hint(
			id === undefined
				? firstItem === undefined
					? `No rows of this kind are authored.\nNext: sk inspect — return to the bundle overview.`
					: `Next:\n  sk inspect --kind ${shellArg(kind)} --id ${shellArg(firstItem)} — inspect the first listed row and its references\n  sk inspect — return to the bundle overview`
				: `Next:\n${firstInbound === undefined ? "" : `  sk inspect --kind ${shellArg(firstInbound.kind)} --id ${shellArg(firstInbound.id)} — follow the first inbound reference\n`}  sk inspect --kind ${shellArg(kind)} — return to all rows of this kind\n  sk inspect — return to the bundle overview`,
		);
	}
	return code;
}

const RENDERING_FILE_COMMANDS: Record<string, NativeFileCommand<ReturnType<typeof createRenderingFileOperations>>> = {
	render: {
		summary: "Render a schema-shaped JSON manifest to TOML",
		usage:
			"sk render --input <manifest.json> --output <manifest.toml> [--no-validate]\n\n" +
			"The bulk path: build ONE schema-shaped JSON object carrying whole row arrays and render\n" +
			"it in a single call (the Rust renderer fills defaults and validates) rather than looping\n" +
			"a patch op per row.\n\n" +
			"Nothing is written when validation fails. Exit: 0 written, 2 diagnostics (no write).",
		prepare: (argv, _options, operations) => {
			// `--input` stands in for the positional path every other file
			// command takes, so this one is parsed directly.
			const values = new Map<string, string>();
			let noValidate = false;
			for (let i = 0; i < argv.length; i += 1) {
				const token = argv[i] as string;
				if (token === "--no-validate") {
					noValidate = true;
				} else if (token === "--input" || token === "--output") {
					const value = argv[++i];
					if (value === undefined) throw new UsageError(`${token}: missing value.`);
					values.set(token, value);
				} else {
					throw new UsageError(`sk render: unexpected argument ${JSON.stringify(token)}.`);
				}
			}
			const input = values.get("--input");
			const output = values.get("--output");
			if (input === undefined) throw new UsageError("sk render: requires --input <json>.");
			if (output === undefined) throw new UsageError("sk render: requires --output <toml>.");
			return { params: { input, output, noValidate }, verb: operationVerb(operations.render, {
				render(outcome, { out: io }) {
					const result = fileOperationResult(outcome), ok = outcome.kind === "ok";
					io.record({ kind: "render_result", ...result });
					io.hint(
						ok
							? `Next:\n  sk validate ${shellArg(output)} — check the rendered manifest\n  sk inspect ${shellArg(output)} — review its populated row kinds`
							: 'Next:\n  sk docs --query "manifest validation" — understand why nothing was written\n  Fix the reported input fields, then run this render command again.',
					);
				},
			}) };
		},
	},
	"map-inspect": {
		summary: "Report an authored place-graph's shape and reachability",
		usage:
			"sk map-inspect [<manifest.toml>] [--bundle] [--dep <manifest>]... [--graph <id>]\n" +
			"                [--images auto|kitty|iterm2|half|quarter|sixel|timg|off]\n\n" +
			"Without a path, inspects author.target (a manifest file or directory) and its include closure.\n" +
			"Counts graphs, places, routes, and actor clusters, and names every node NOT reachable\n" +
			"from the graph's anchor — an unreachable place is authored but unwalkable.\n" +
			"Text mode on a TTY draws the map inline. --images half|quarter uses timg unicode blocks\n" +
			"(best over herdr --remote); kitty|iterm2 use graphics protocols; auto tries kitty\n" +
			"then falls back to quarter when timg is installed.\n\n" +
			"Exit: 0.",
		prepare: (argv, options, operations, presentation) => {
			// valueFlags must match parseBundleArgs so `--graph region` is not
			// mistaken for a bare path token when no manifest path is given.
			const mapInspectFlags = ["--graph", "--images"];
			const resolved = resolveReadManifestArgs(argv, options, "map-inspect", mapInspectFlags);
			const { path, deps, bundle, values } = parseBundleArgs(
				resolved.argv,
				"map-inspect",
				[],
				mapInspectFlags,
			);
			const graphId = values.get("--graph");
			const imagesMode = requireImagesMode(values.get("--images"));
			return { params: { path, deps, bundle, ...(graphId === undefined ? {} : { graphId }) }, verb: operationVerb(operations.mapInspect, {
				async render(outcome, { out }) {
					const io = out as RecordIo, result = fileOperationResult(outcome);
					const svg = typeof result.svg === "string" ? result.svg : null;
					const inventory =
						typeof result.inventory === "string"
							? result.inventory
							: "Spatial graph: empty (no outdoor positioned place_nodes).";
					// Human path: SVG → PNG → Kitty/iTerm2 inline image (Ghostty uses Kitty).
					let showedImage = false;
					if (io.format === "human" && io.stdoutIsTTY === true) {
						const presented = await presentation({
							svg,
							inventory,
							maxWidthCells: Math.max(40, process.stdout.columns ?? 100),
							imagesMode,
						});
						emitSpatialGraphPresentation(io, presented);
						showedImage = presented.showedImage;
					}
					// JSONL keeps additive svg/inventory; human summary omits the large svg blob.
					// When an inline image was shown, skip the Markdown wall (it scrolls/
					// obscures the picture — timg only emits graphics + one newline).
					const { svg: _svg, ...summary } = result;
					if (io.format === "jsonl") {
						io.record({ kind: "map_inspect_result", ...result });
					} else if (!showedImage) {
						io.record({ kind: "map_inspect_result", ...summary });
					} else {
						io.hint(
							`${Number(result.places)} places · ${Number(result.routes)} routes` +
								(graphId ? ` · graph ${graphId}` : "") +
								`  ·  sk map-render --out map.svg to save`,
						);
					}
					if (!showedImage) {
						const sourceArgs = [shellArg(path)];
						if (bundle) sourceArgs.push("--bundle");
						for (const dep of deps) sourceArgs.push("--dep", shellArg(dep));
						if (graphId !== undefined) sourceArgs.push("--graph", shellArg(graphId));
						const inspect = bundleFollowup("inspect", path, deps, bundle, resolved.configuredTarget);
						const available = Array.isArray(result.availableGraphIds)
							? result.availableGraphIds.filter((id): id is string => typeof id === "string")
							: [];
						const chooseGraph = available
							.map(
								(id) =>
									`  ${bundleFollowup("map-inspect", path, deps, bundle, resolved.configuredTarget)} --graph ${shellArg(id)}`,
							)
							.join("\n");
						io.hint(
							Number(result.graphs) > 0 || Number(result.places) > 0
								? `Next:\n  sk map-render ${sourceArgs.join(" ")} --out map.svg — write the SVG file\n  ${inspect} — review the rest of the bundle`
								: available.length > 0
									? `No positioned places in this view. Authored graphs are available.\nNext:\n${chooseGraph}`
									: `No place graph is authored yet.\nNext:\n  sk docs --query "place graph" — learn the map authoring shape\n  ${inspect} — review what the bundle already contains`,
						);
					}
				},
			}) };
		},
	},
	"map-render": {
		summary: "Draw an authored place-graph as SVG or HTML",
		usage:
			"sk map-render [<manifest.toml>] [--out <file>] [--bundle] [--dep <manifest>]...\n" +
			"                [--graph <id>] [--file-format html|svg] [--asset-root <path-or-url>]\n" +
			"                [--images auto|kitty|iterm2|half|quarter|sixel|timg|off]\n\n" +
			"With --out, writes SVG/HTML to that path. Without --out, text mode on a TTY paints the map\n" +
			"inline. --images quarter|half shells out to timg (unicode blocks — best for\n" +
			"herdr --remote); kitty|iterm2 use graphics protocols; auto tries kitty then\n" +
			"quarter. Requires `timg` on PATH for half/quarter/sixel (brew install timg).\n" +
			"--graph draws one place_graph instead of every graph composed together.\n" +
			"--asset-root resolves backdrop images (a path or a URL prefix); without it, a map with\n" +
			"backdrops still renders, just without them.\n\n" +
			"Exit: 0.",
		prepare: (argv, options, operations, presentation) => {
			const mapRenderValueFlags = ["--out", "--graph", "--file-format", "--asset-root", "--images"];
			const resolved = resolveReadManifestArgs(argv, options, "map-render", mapRenderValueFlags);
			const { path, deps, bundle, values } = parseBundleArgs(
				resolved.argv,
				"map-render",
				[],
				mapRenderValueFlags,
			);
			const out = values.get("--out");
			const graphId = values.get("--graph");
			const imagesMode = requireImagesMode(values.get("--images"));
			const params = { path, deps, bundle, ...(graphId === undefined ? {} : { graphId }) };
			if (out === undefined) {
				return { params, verb: operationVerb(operations.mapInspect, {
					async render(outcome, { out }) {
						const io = out as RecordIo, inspected = fileOperationResult(outcome);
						const svg = typeof inspected.svg === "string" ? inspected.svg : null;
						const inventory =
							typeof inspected.inventory === "string"
								? inspected.inventory
								: "Spatial graph: empty (no outdoor positioned place_nodes).";
						let showedImage = false;
						if (io.format === "human" && io.stdoutIsTTY === true) {
							const presented = await presentation({
								svg,
								inventory,
								maxWidthCells: Math.max(40, process.stdout.columns ?? 100),
								imagesMode,
							});
							emitSpatialGraphPresentation(io, presented);
							showedImage = presented.showedImage;
						}
						const { svg: _svg, ...summary } = inspected;
						if (io.format === "jsonl") {
							io.record({
								kind: "map_render_result",
								output: null,
								format: "terminal",
								graph: graphId ?? "all",
								...inspected,
							});
						} else if (!showedImage) {
							io.record({
								kind: "map_render_result",
								output: null,
								format: "terminal",
								graph: graphId ?? "all",
								...summary,
							});
							io.hint(
								`Next: sk map-render ${shellArg(path)}${bundle ? " --bundle" : ""} --out map.svg — write the SVG file`,
							);
						} else {
							io.hint(
								`${Number(inspected.places)} places · ${Number(inspected.routes)} routes` +
									(graphId ? ` · graph ${graphId}` : "") +
									`  ·  sk map-render --out map.svg to save`,
							);
						}
					},
				}) };
			}
			return { params: { ...params, output: out, format: values.get("--file-format") ?? "svg",
				...(values.has("--asset-root") ? { assetRoot: values.get("--asset-root")! } : {}) }, verb: operationVerb(operations.mapRender, {
				render(outcome, { out: io }) {
					const result = fileOperationResult(outcome);
					io.record({ kind: "map_render_result", ...result });
					io.hint(
						`Rendered map: ${out}\nNext: ${bundleFollowup("map-inspect", path, deps, bundle, false)} — check reachability.`,
					);
				},
			}) };
		},
	},
	inspect: {
		summary: "Explore a bundle from row-kind overview to row detail",
		usage:
			"sk inspect [<manifest.toml>] [--bundle] [--dep <manifest>]...\n\n" +
			"sk inspect --kind <row-kind> [--id <row-id> | --pattern <text> | --schema]\n\n" +
			"Without a path, inspects <author.target>/manifest.toml and its include closure from config.\n" +
			"Use the exact row-kind keys shown in the overview with --kind to list rows, then --id\n" +
			"to inspect one complete row and its references. These deeper forms delegate to the\n" +
			"registry's query tool over the configured workspace/target. `sk query` remains its\n" +
			"direct, machine-oriented name. An explicit manifest path supports only the overview.\n\n" +
			"Exit: 0.",
		prepare: (argv, options, operations) => {
			const resolved = resolveReadManifestArgs(argv, options, "inspect");
			const { path, deps, bundle } = parseBundleArgs(resolved.argv, "inspect");
			return { params: { path, deps, bundle }, verb: operationVerb(operations.inspect, {
				render(outcome, { out: io }) {
					const result = fileOperationResult(outcome);
					io.record({ kind: "inspect_result", ...result });
					const next = [
						"Next:",
						"  sk inspect --kind ROW_KIND — browse rows using an exact kind shown above",
						`  ${bundleFollowup("validate", path, deps, bundle, resolved.configuredTarget)} — check fatal manifest problems`,
						`  ${bundleFollowup("lint", path, deps, bundle, resolved.configuredTarget)} — check non-fatal authoring problems`,
					];
					io.hint(next.join("\n"));
				},
			}) };
		},
	},
};

type PreparationOperations = ReturnType<typeof createPreparationOperations> & ReturnType<typeof createSeedOperations>;
const PREPARATION_FILE_COMMANDS: Record<string, NativeFileCommand<PreparationOperations>> = {
	authoring: {
		summary: "Prepare the SDK authoring corpus",
		usage:
			"sk authoring prepare\n\n" +
			"In an sk-sdk source checkout with dependencies installed, regenerate the authoring " +
			"corpus and verify its reviewed diagnostics using the installed validator. No world connection is required.",
		prepare(argv, _options, operations) {
			if (argv.length !== 1 || argv[0] !== "prepare") throw new UsageError("usage: sk authoring prepare");
			return { params: {}, verb: operationVerb(operations.authoring, {
				render(outcome, { out }) { if (outcome.kind === "ok") { const { diagnostics: _diagnostics, ...record } = outcome.value; out.record(record); } },
				renderError(error, { out }) {
					const cause = error.cause;
					if (isOperationError(error) && error.reason === "process" && typeof cause === "object" && cause !== null && "kind" in cause && cause.kind === "authoring_step") {
						const { diagnostics: _diagnostics, ...record } = cause as AuthoringPreparationResult; out.record(record);
					} else out.record({ kind: "error", scope: "infra", message: error.message });
				},
			}) };
		},
	},
	seed: {
		summary: "Load compiled world manifests into a running world over websocket",
		usage: SEED_USAGE,
		prepare(argv, options, operations, _presentation, extras) {
			const args = parseSeedArgs(argv), params = { roots: args.roots, tolerateApplied: args.tolerateApplied, ...(args.replace ? { replace: true } : {}) };
			let acquired: { client: SeedInvocation; signal: AbortSignal } | undefined;
			const render = (outcome: OperationOutcome<SeedOperationValue, "seed_refused">, { out: io }: SkContext) => {
				const result = fileOperationResult(outcome);
				for (const record of result.roots) io.record({ ...record });
				if (result.dryRun) { io.record({ kind: "seed_result", ok: true, dry_run: true, roots: result.total }); return; }
				io.record({ kind: "seed_result", ok: result.ok, db: result.db, roots: result.total,
					applied: result.roots.filter(root => root.status === "applied").length,
					already_applied: result.roots.filter(root => root.status === "already_applied").length });
				// A rerun meets every root this run found sealed, whether it sealed it now (applied) or
				// it was sealed before (already_applied); without --tolerate-applied the world refuses both.
				const sealed = result.roots.some(root => root.status === "applied" || root.status === "already_applied");
				const tolerate = sealed ? " --tolerate-applied" : "";
				if (!result.ok && result.roots.some(root => root.code === SEED_LOSS_CHECK_UNAVAILABLE && root.detail?.includes(SEED_READ_PATH_PREFIX_REASON)))
					io.hint("Next:\n  the world URL has a path, so its entities cannot be checked\n" +
						`  sk seed <roots...>${tolerate} --replace — skip the check and seed anyway`);
				else if (!result.ok && result.roots.some(root => root.code === SEED_LOSS_CHECK_UNAVAILABLE))
					io.hint("Next:\n  sk could not read the world's entities as the publisher; connect with the publishing identity and rerun" +
						(sealed ? " with --tolerate-applied" : "") + "\n" +
						`  sk seed <roots...>${tolerate} --replace — skip the check and seed anyway`);
				else if (!result.ok && result.roots.some(root => root.code === SEED_ENTITIES_MISSING))
					io.hint("Next:\n  add the listed entities to the root, then rerun" + (sealed ? " with --tolerate-applied" : "") + "\n" +
						`  sk seed <roots...>${tolerate} --replace — seed anyway and delete what the root does not list`);
				else if (!result.ok) io.hint("Next:\n  sk validate <root> --bundle --dep <dependency>... — check the refused root offline\n" +
					"  sk seed <roots...> --tolerate-applied — rerun after a fix; sealed roots are skipped");
			};
			const renderError = (error: OperationError | ToolArgumentValidationError | ToolCapabilityUnavailableError, { out }: SkContext) => {
				// Cancellation may arrive after domain cleanup but before the generic runner settles.
				if (acquired && isOperationError(error) && error.reason === "aborted") error = seedInvocationError(error, acquired.client, acquired.signal);
				out.record({ kind: "error", scope: isOperationError(error) && error.reason === "configuration" ? "usage" : "infra", message: error.message });
			};
			if (args.dryRun) return { params, verb: operationVerb(operations.dryRun, { render, renderError }) };
			return { params, verb: operationVerb(operations.seed, { render, renderError,
				async acquire(params, context, signal) {
					const roots = await prepareSeedRoots(extras.seedServices ?? nodeSeedServices, params.roots, signal);
					const resolved = resolveLiveConnection(options.profileName);
					announceAuthorConnection(context.out as RecordIo, resolved, "sk seed");
					const target = await (extras.connectSeed ?? connectSeedTarget)({ url: resolved.url, db: resolved.db,
						...(resolved.token === undefined ? {} : { token: resolved.token }) }, { signal });
					const client: SeedInvocation = { target, roots, records: [], db: resolved.db };
					acquired = { client, signal };
					return { world: { kind: "per-call", connection: { url: resolved.url, db: resolved.db, profile: resolved.profile }, client },
						close: () => closeSeedInvocation(client, signal) };
				},
			}) };
		},
	},
	skill: {
		summary: "Print the absolute path to sk's own packaged SKILL.md",
		usage:
			"sk skill path\n\n" +
			"Prints the absolute path to this package's OWN packaged skill file, resolved from\n" +
			"sk's own install location (never cwd-relative — works from any invocation directory,\n" +
			"inside or outside the Spellkave monorepo). Agents: run this once per session, then\n" +
			"read the file at the printed path before authoring or taking connected-mode actions.\n\n" +
			"Exit: 0.",
		prepare(argv, _options, operations) {
			if (argv[0] !== "path") throw new UsageError("sk skill: requires a subcommand — run `sk skill path`.");
			return { params: {}, verb: operationVerb(operations.skill, {
				render(outcome, { out }) { if (outcome.kind === "ok") {
					out.record({ kind: "skill_path", path: outcome.value.path });
					out.hint(`Next: read ${shellArg(outcome.value.path)} before using sk as an agent.`);
				} },
			}) };
		},
	},
};

// Retain the public file-command names and order across native operation families.
// `skill` moved to a core operation group; its frozen table entry is no longer reachable.
const { skill: _skillMovedToCoreGroup, ...PREPARATION_FILE_COMMAND_HELP } = PREPARATION_FILE_COMMANDS;
const FILE_COMMAND_HELP: Record<string, FileCommandMetadata> = { authoring: PREPARATION_FILE_COMMANDS.authoring!, ...VALIDATION_FILE_COMMANDS, ...RENDERING_FILE_COMMANDS, ...PREPARATION_FILE_COMMAND_HELP };
export const FILE_COMMAND_NAMES: readonly string[] = Object.keys(FILE_COMMAND_HELP);

function unknownToolMessage(name: string): string {
	return `unknown tool ${JSON.stringify(name)} — run \`sk help\` to browse commands.`;
}
/** Preserve the CLI's existing argument and infrastructure diagnostic records. */
function renderAuthorError(io: RecordIo, error: Error) {
	if (isToolArgumentValidationError(error)) {
		io.record({ kind: "error", scope: "usage", tool: error.toolName,
			message: `invalid parameters: ${error.issues.map(issue => `${issue.path || "/"} ${issue.message}`).join("; ")}` });
		return;
	}
	io.record({ kind: "error", scope: isOperationError(error) && error.cause instanceof UsageError ? "usage" : "infra", message: error.message });
}

async function runTool(
	io: RecordIo,
	options: GlobalOptions,
	toolName: string,
	argv: string[],
	connectLive: ConnectLive,
	emitHints = true,
	resultKind?: string,
	afterRender?: (details: unknown) => void,
	/**
	 * Re-encodes the finished result record for the sink's format (CLI-only rendering such as
	 * `sk explore` command lines and its TOON shape). JSONL stays the canonical record.
	 */
	projectRecord?: (
		record: Record<string, unknown>,
		format: RecordIo["format"],
		liveTarget: ExploreLiveTarget | undefined,
	) => Record<string, unknown>,
	failOnFindings = false,
): Promise<number> {
	const def = definitionFor(toolName);
	if (def === undefined) throw new UsageError(unknownToolMessage(toolName));
	if (!isAvailable(def.name, options)) throw new CliUsageError(unavailableReason(def.name), def.name);

	const schema = def.parameters as TSchema;
	const toolArgv = argv;

	const params = parseToolArgs(deriveFlags(schema), toolArgv, def.cli?.positionals);
	if (!typeboxCheck(schema, params)) throw new ToolArgumentValidationError(def.name,
		toolArgumentIssues(schema, params));

	let live: LiveConnection | undefined;
	let liveBinding: ExploreLiveTarget | undefined;
	let publisher: Readonly<Record<string, unknown>> = {};
	let startedAt = 0;
	const journalLiveDelta = (resource: { author: ReturnType<typeof buildContext> }, ok: boolean, detail: string | undefined) => {
		if (!options.live || def.name !== APPLY_MANIFEST_DELTA_TOOL || liveBinding === undefined)
			return;
		const dir = resolveLiveDeltaJournalDir();
		if (dir === undefined) return;
		const explicitToml = (params as { toml?: unknown }).toml;
		const source: "toml" | "scratch" =
			typeof explicitToml === "string" && explicitToml.length > 0 ? "toml" : "scratch";
		const toml =
			source === "toml" ? (explicitToml as string) : (resource.author.workspace.readToml() ?? "");
		try {
			const entry = recordLiveDelta({
				dir,
				toml,
				source,
				url: liveBinding.url,
				db: liveBinding.db,
				ok,
				...(detail === undefined ? {} : { detail }),
				durationMs: Date.now() - startedAt,
			});
			io.err(`sk: live delta journaled -> ${entry.path} (${ok ? "ok" : "failed"})`);
		} catch (error) {
			io.err(
				`sk: live delta journal skipped — ${error instanceof Error ? error.message : String(error)}`,
			);
		}
	};

	const baseline = (details: unknown): details is { code: "baseline_unavailable"; message: string } =>
		typeof details === "object" && details !== null && "code" in details && details.code === "baseline_unavailable";
	const render = (result: Parameters<typeof renderAuthorResult>[0], rejected: boolean) => {
		if (baseline(result.details)) {
			io.record({ kind: "error", scope: "in_world", tool: def.name, message: result.details.message, ...publisher });
			return;
		}
		renderAuthorResult(result, rejected, {
			definition: def, io, publisher, emitHints, resultKind, binding: liveBinding, projectRecord, renderToolRecords: options.renderToolRecords,
		});
		afterRender?.(result.details);
	};
	return runAuthorOperation({
		name: def.name, params, io, failOnFindings, config: configValues(options.config), ports: options.authorInvocation,
		async open(signal) {
			if (def.name === PUBLIC_READERS_TOOL) {
				const { url, db } = resolveLiveConnection(options.profileName, false);
				const author = buildContext(options, io, undefined);
				author.publicReaders = createPublicReaderPort({ url, db });
				author.publicReadSignal = signal;
				return { author, connection: { url, db, profile: undefined }, close() {} };
			}
			if (options.live) {
				const resolved = resolveLiveConnection(options.profileName);
				liveBinding = { url: resolved.url, db: resolved.db, source: resolved.source, ...(resolved.profile === undefined ? {} : { profile: resolved.profile }) };
				announceAuthorConnection(io, resolved, "--live");
				if (resolved.source === "flag" && resolved.profile !== undefined) rememberProfile(resolved.profile);
				try {
					live = await connectLive({ signal, ...(def.name === EXPLAIN_TOOL && params.kind !== "binding" ? { publicVocabularyOnly: true } : {}), url: resolved.url, db: resolved.db, ...(resolved.token === undefined ? {} : { token: resolved.token }) });
				} catch (error) {
					if (def.name === CAN_I_TOOL) throw new Error(`no reachable world. Configure a profile with sk profile or select one with sk config use-context. ${error instanceof Error ? error.message : String(error)}`);
					throw error;
				}
			}
			try {
				const author = buildContext(options, io, live?.target, live?.exportManifest, live?.applyset, live?.canI, live?.readInstance,
					live?.explainDisclosure ?? (live === undefined ? undefined : { connectedIdentity: live.connectedIdentity, readsAsPublisher: live.readsAsPublisher }), live?.grants, live?.exploration, live?.scenes);
				publisher = live === undefined ? {} : publisherAnswerFields(live, def.name);
				startedAt = Date.now();
				return { author, capabilities: { node: nodeToolCapability }, connection: liveBinding === undefined ? undefined : { url: liveBinding.url, db: liveBinding.db, profile: liveBinding.profile }, close: () => live?.close() };
			} catch (error) { await live?.close(); throw error; }
		},
		onResult(result, rejected, resource) {
			const details = result.details as { detail?: unknown; message?: string } | undefined;
			journalLiveDelta(resource, !rejected, baseline(details) ? details.message : typeof details?.detail === "string" ? details.detail : undefined);
		},
		onFailure(error, resource) { journalLiveDelta(resource, false, error instanceof Error ? error.message : String(error)); },
		render,
		async renderError(error, _resource, executionFailure) {
			const result = authorUsageResult(error);
			if (result) { await render(result, true); return; }
			if (executionFailure && live !== undefined) io.record({ kind: "error", scope: "infra", tool: def.name, message: error.message, ...publisher });
			else renderAuthorError(io, error);
		},
	});
}

/**
 * Dispatch one PLAYER tool through the binding-keyed session daemon:
 * `ensureDaemon` attaches to (or spawns) the ONE daemon for this invocation's
 * `(url, db, identity, actor)`, `sk` sends a single `invoke` frame, and the
 * connection to the SOCKET closes when `SessionDaemonClient.invoke` resolves — the
 * DAEMON keeps running (idle timeout, `sk session stop` below), unlike
 * `--live`'s own per-call SDK connection, which `sk` owns and closes itself.
 */
async function runPlayerTool(io: RecordIo, options: GlobalOptions, def: PlayerFacingToolDefinition, argv: string[], ensureDaemonFn: EnsureDaemon, extras: CliExtras): Promise<number> {
	const params = parseToolArgs(deriveFlags(def.parameters as TSchema), argv);
	let invocation: PlayerInvocation | undefined;
	const notices = () => { for (const notice of invocation?.response?.notices ?? []) io.record({ kind: "notice", notice, text: notice.text }); };
	const context: SkContext = { ...extras.invocation, out: io, host: extras.host ?? createNodeOperationHost(process.env, process.cwd()),
		config: configValues(options.config), resolveConnection: () => resolveLiveConnection(options.profileName) };
	return runOperationCli(playerRequestOperation(def), params, context, {
		async acquire(_params, _context, signal) {
			const { binding, token, profile } = resolveBinding(options, def.name);
			if (profile?.source === "last_used") io.err(`sk: using profile '${profile.name}' (last used)`);
			const attachment = await (extras.openPlayerSession?.(binding, signal) ?? openNodePlayerSession(binding, {
				ensureDaemonFn, token: validateLocalCredential(token), leaseExpiresAt: localCredentialLeaseDeadline(token), command: sessionDaemonCommand(),
			}, signal));
			try { if (profile?.source === "flag") rememberProfile(profile.name); }
			catch (error) { await attachment.close(); throw error; }
			invocation = { attachment };
			return { world: { kind: "session", connection: { url: binding.url, db: binding.db, profile: profile?.name }, client: invocation }, async close() { try { await attachment.close(); } catch (error) { throw new OperationError("connection", error instanceof Error ? error.message : String(error), { cause: error }); } } };
		},
		render(outcome) {
			notices();
			const roster = outcome as RosterOperationOutcome<AgentToolResult<unknown>>, result = roster.kind === "ok" ? roster.value : roster.result;
			if (io.format === "human" && !isDetailsJson(resultText(result), result.details)) io.rawHuman(resultText(result).trimEnd());
			else io.record({ kind: "tool_result", tool: def.name, ok: outcome.kind === "ok", text: resultText(result), details: result.details });
			emitConsequences(io, result.details); emitPushes(io, invocation?.response?.pushes);
			if (outcome.kind === "ok" && def.cli?.examples !== undefined) io.hint(["Next:", ...def.cli.examples.map(example => `  ${example.command} — ${example.description}`)].join("\n"));
		},
		renderError(error) {
			notices();
			if (isToolArgumentValidationError(error)) renderAuthorError(io, error);
			else io.record({ kind: "error", scope: isOperationError(error) && error.reason === "configuration" ? "usage" : "infra", tool: def.name, message: error.message,
				...(error instanceof DaemonStartupError ? { code: error.code, phase: error.phase,
					...(error.worldVersion ? { world_version: error.worldVersion } : {}),
					...(error.clientVersion ? { bindings_version: error.clientVersion } : {}) } : {}) });
			const response = invocation?.response;
			if (response?.ok && isRosterToolResult(response.result)) emitConsequences(io, response.result.details);
			emitPushes(io, response?.pushes);
		},
	});
}

/** sk-0m4.22: each pending WorldEvent is its own JSONL line (`kind: "push"`),
 * never folded into the carrying `tool_result`. A missing / empty piggyback
 * is silence — the common case. */
function emitPushes(io: RecordIo, pushes: readonly unknown[] | undefined): void {
	if (pushes === undefined) return;
	for (const event of pushes) {
		if (!isWorldEvent(event)) continue;
		io.record({
			kind: "push",
			event,
			text: renderWorldEventLine(event),
		});
	}
}

/** sk-0m4.74: each same-tick, caused-by-me `WorldEvent` the act tool already
 * took (`consequences`, additive to the carrying `tool_result.details`) is
 * its OWN JSONL line (`kind: "consequence"`) — distinct from a `push`
 * (later reaction/world news) even though both render through the SAME
 * `renderWorldEventLine`. A missing/absent `consequences` field (no host
 * builder was injected, or nothing matched) is silence, same discipline as
 * `emitPushes`. */
function emitConsequences(io: RecordIo, details: unknown): void {
	for (const event of consequenceEvents(details)) {
		io.record({
			kind: "consequence",
			event,
			text: renderWorldEventLine(event),
		});
	}
}

function consequenceEvents(details: unknown): WorldEvent[] {
	if (typeof details !== "object" || details === null) return [];
	const raw = (details as { consequences?: unknown }).consequences;
	if (!Array.isArray(raw)) return [];
	return raw.filter(isWorldEvent);
}

function isWorldEvent(value: unknown): value is WorldEvent {
	return (
		typeof value === "object" &&
		value !== null &&
		typeof (value as { kind?: unknown }).kind === "string"
	);
}

/** Parse session selectors before running the native management operation. */
async function runSessionCommand(io: RecordIo, options: GlobalOptions, argv: string[], extras: CliExtras): Promise<number> {
	const operations = createSessionOperations(extras.sessionManagement ?? createNodeSessionServices());
	const context: SkContext = { ...extras.invocation, out: io, host: extras.host ?? createNodeOperationHost(process.env, process.cwd()),
		config: configValues(options.config), resolveConnection: () => resolveLiveConnection(options.profileName) };
	const sub = argv[0];
	if (sub === "list") return runOperationCli(operations.list, {}, context, {
		render(outcome) { if (outcome.kind === "ok") renderSessionManagement(io, outcome.value, "list"); },
		renderError(error) {
			if (error instanceof SessionManagementError) renderSessionManagement(io, error.result, "list");
			else io.record({ kind: "error", scope: "infra", message: error.message });
		},
	});
	if (sub !== "stop") throw new UsageError(`sk session: unknown subcommand ${JSON.stringify(sub ?? "")} — expected \`list\` or \`stop\`.`);
	const args = argv.slice(1), all = args.includes("--all"), selector = args[0];
	const sockets = all ? undefined : [selector === undefined ? deriveSessionSocketPath(resolveBinding(options, "sk session stop").binding)
		: selector.includes("/") ? selector : join(runtimeDir(), `session-${selector}.sock`)];
	const action = all ? "stop-all" : "stop";
	return runOperationCli(operations.stop, { sockets }, context, {
		render(outcome) { if (outcome.kind === "ok") renderSessionManagement(io, outcome.value, action); },
		renderError(error) {
			if (error instanceof SessionManagementError) renderSessionManagement(io, error.result, action);
			else io.record({ kind: "error", scope: "infra", message: error.message });
		},
	});
}

/** Drain a host-acquired attachment; disposal leaves the daemon and held PLAYER seat alive. */
async function runEventsCommand(io: RecordIo, options: GlobalOptions, argv: string[], ensureDaemonFn: EnsureDaemon, extras: CliExtras): Promise<number> {
	if (argv[0] !== "--drain" || argv.length !== 1) throw new UsageError("sk events: expected `--drain` (no other arguments).");
	const { binding, token, profile } = resolveBinding(options, "sk events --drain");
	if (profile?.source === "last_used") io.err(`sk: using profile '${profile.name}' (last used)`);
	const context: SkContext = { ...extras.invocation, out: io, host: extras.host ?? createNodeOperationHost(process.env, process.cwd()),
		config: configValues(options.config), resolveConnection: () => resolveLiveConnection(options.profileName) };
	return runOperationCli(drainSessionEvents, {}, context, {
		async acquire(_params, _context, signal) {
			const attachment = await (extras.openSessionEvents?.(binding, signal) ?? openNodeSessionEvents(binding, {
				ensureDaemonFn, token: validateLocalCredential(token), leaseExpiresAt: localCredentialLeaseDeadline(token), command: sessionDaemonCommand(),
			}, signal));
			// If persistence fails after acquisition, close the attachment before propagating it.
			try { if (profile?.source === "flag") rememberProfile(profile.name); }
			catch (error) { await attachment.close(); throw error; }
			return { world: { kind: "session", connection: { url: binding.url, db: binding.db, profile: profile?.name }, client: attachment.client }, close: () => attachment.close() };
		},
		render(outcome) { if (outcome.kind === "ok") emitPushes(io, outcome.value.pushes); },
		renderError(error) { io.record({ kind: "error", scope: isOperationError(error) && error.reason === "configuration" ? "usage" : "infra", message: error.message }); },
	});
}

const CONFIG_COMMON_CHANGES = `Common changes:
  Use another bundle once:
    sk --target ./adventure/manifest.toml inspect

  Make that bundle the project default:
    sk config set --project author.target ./adventure/manifest.toml
    sk config set --project author.default-bundle kavemouth

  Override a dependency (this checkout's .spellkave/defaults.toml maps srd and dm):
    sk config set --project author.dependencies.srd ./rules/manifest.toml

  Choose a global output default:
    sk config set --global output.format text

  Find the files:
    sk config path`;

/** A leftover arg after `config <verb>` is almost always a global option placed too late. */
function configTakesNoArguments(verb: string): UsageError {
	return new UsageError(
		`sk config ${verb}: takes no arguments.`,
	);
}

function prepareConfigCommand(argv: string[], operations: ReturnType<typeof createConfigOperations>): {
	params: unknown; verb: Extract<SkNode, { kind: "verb" }>;
} {
	const subcommand = argv[0];
	if (subcommand === undefined || subcommand === "show") {
		if (argv.length > 1) {
			throw configTakesNoArguments("show");
		}
		return { params: {}, verb: operationVerb(operations.show, {
			render(outcome, { out: io }) {
				if (outcome.kind !== "ok") return;
				const { values, current_context } = outcome.value, currentContext = current_context ?? undefined;
				io.record({ kind: "config", values, current_context });
				io.hint(
					`World connection: context ${currentContext === undefined ? "none" : `'${currentContext}'`} (details: sk config view)`,
				);
				io.hint(CONFIG_COMMON_CHANGES);
			},
		}) };
	}
	if (subcommand === "get-contexts") {
		if (argv.length !== 1) throw configTakesNoArguments("get-contexts");
		return { params: {}, verb: operationVerb(operations.contexts, {
			render(outcome, { out: io }) {
				if (outcome.kind !== "ok") return;
				const { current, contexts } = outcome.value;
				io.record({ kind: "config_contexts", current: current ?? null, contexts });
				if (contexts.length === 0) io.hint("No profiles yet. Configure one with `sk profile`.");
			},
		}) };
	}
	if (subcommand === "use-context") {
		const name = argv[1];
		if (name === undefined || argv.length !== 2) {
			throw new UsageError("sk config use-context: expected exactly <name>.");
		}
		return { params: { name }, verb: operationVerb(operations.useContext, {
			render(outcome, { out: io }) {
				if (outcome.kind !== "ok") return;
				const { context, path } = outcome.value;
				io.record({ kind: "config_context_change", context, path });
				io.hint("Next: run sk config view to see the connection the author path now uses.");
			},
		}) };
	}
	if (subcommand === "current-context") {
		if (argv.length !== 1) throw configTakesNoArguments("current-context");
		return { params: {}, verb: operationVerb(operations.currentContext, {
			render(outcome, { out: io }) {
				if (outcome.kind !== "ok") return;
				const current = outcome.value.context ?? undefined;
				io.record({ kind: "config_current_context", context: current ?? null });
				if (current === undefined) io.hint("No context set. Select one with sk config use-context <name>.");
			},
		}) };
	}
	if (subcommand === "view") {
		if (argv.length !== 1) throw configTakesNoArguments("view");
		return { params: {}, verb: operationVerb(operations.view, {
			render(outcome, { out }) { if (outcome.kind === "ok") out.record({ kind: "config_view", ...outcome.value }); },
		}) };
	}
	if (subcommand === "path") {
		if (argv.length !== 1) {
			throw configTakesNoArguments("path");
		}
		return { params: {}, verb: operationVerb(operations.path, {
			render(outcome, { out: io }) {
				if (outcome.kind !== "ok") return;
				io.record({ kind: "config_paths", paths: outcome.value.paths });
				io.hint("Next: run sk config set --project <key> <value> for repository defaults.");
			},
		}) };
	}
	if (subcommand === "set") {
		const scopeFlag = argv[1];
		if (scopeFlag !== "--project" && scopeFlag !== "--global") {
			throw new UsageError(
				"sk config set: choose --project or --global, then provide <key> <value>.",
			);
		}
		const key = argv[2];
		const value = argv[3];
		if (key === undefined || value === undefined || argv.length !== 4) {
			throw new UsageError(`sk config set ${scopeFlag}: expected exactly <key> <value>.`);
		}
		const scope = scopeFlag.slice(2) as "project" | "global";
		return { params: { scope, key, value }, verb: operationVerb(operations.set, {
			render(outcome, { out: io }) {
				if (outcome.kind !== "ok") return;
				io.record({ kind: "config_change", ...outcome.value });
				io.hint("Next: run sk config show to verify the effective value and source.");
			},
		}) };
	}
	if (subcommand === "unset") {
		const scopeFlag = argv[1];
		if (scopeFlag !== "--project" && scopeFlag !== "--global") {
			throw new UsageError("sk config unset: choose --project or --global, then provide <key>.");
		}
		const key = argv[2];
		if (key === undefined || argv.length !== 3) {
			throw new UsageError(`sk config unset ${scopeFlag}: expected exactly <key>.`);
		}
		const scope = scopeFlag.slice(2) as "project" | "global";
		return { params: { scope, key }, verb: operationVerb(operations.unset, {
			render(outcome, { out: io }) {
				if (outcome.kind !== "ok") return;
				io.record({ kind: "config_change", ...outcome.value });
				io.hint("Next: run sk config show to verify the effective value and source.");
			},
		}) };
	}
	throw new UsageError(
		`sk config: unknown subcommand ${JSON.stringify(subcommand ?? "")} — expected show, path, set, unset, get-contexts, use-context, current-context, view, create-player, or create-author.`,
	);
}

const GLOBAL_OPTIONS_HELP = `Global options (--format also works after the verb):
  --version              print CLI and loaded plugin package versions
  --format <mode>         text, json (jsonl alias), or toon  [default: text]
  --workspace <dir>       scratch bundle dir      [$SPELLKAVE_AUTHOR_WORKSPACE, default ${SK_SCRATCH_DIR}]
  --target <dir>          local bundle to resolve refs against and flush into
                                                  [$SPELLKAVE_AUTHOR_LOCAL_TARGET]
  --no-target             ignore a configured local target for this invocation
  --fixtures-root <dir>   sibling-bundle root for depends_on  [default: parent of --target]
  --default-bundle <id>   bundle_id write verbs fall back to  [$SPELLKAVE_AUTHOR_BUNDLE]
  --no-default-bundle     require write commands to name their bundle explicitly
  --live                  flush against a running node instead of --target; world from
                                                  --profile > $SPELLKAVE_URL > current context
                                                  (mutually exclusive with --target). Every live
                                                  apply_manifest_delta is journaled under
                                                  .local/live-deltas/ (NNN-<utc>.toml + journal.jsonl;
                                                  off: SPELLKAVE_LIVE_DELTA_JOURNAL=0,
                                                  elsewhere: SPELLKAVE_LIVE_DELTA_JOURNAL_DIR)
  --actor <id>            connected identity for PLAYER tools  [$SPELLKAVE_ACTOR]
  --profile <name>        persona profile for PLAYER connections (url/db/actor/token) —
                                                  precedence: --actor > --profile > env chain;
                                                  a bare invocation falls back to the remembered
                                                  last_used_profile (announced on stderr)`;

const USAGE = `Agents: run plain \`sk\` first. It prints the agent skill with the live topic areas;
\`sk skill\` prints the same skill as a SKILL.md file to save.

sk — registry-driven Spellkave CLI over canonical tool surfaces.

Usage:
  sk [global options] <tool> [--flag value ...]
  sk [global options] <tool> --json '{"param": "value"}'
  sk <file command> <manifest.toml> [...]
  sk agent <dm|player> [<profile>] [--model <provider/model>] [--owner] [--print-command] [-- <extra pi args>]
  sk agent tester [--cut <strict|wide>] [--headless --brief <file>]   a fresh agent that only knows sk
  sk explain <role|binding|capability|extent-kind|place|verb|persona|table|view|reducer> <id> [--source files|live] [--full]
  sk explore <search|detail|neighbors|references|field> ...   find and inspect world rows
  sk session list                session-daemon inventory
  sk session stop [--all | <hash-or-socket>]   stop one or every session daemon
  sk events --drain              drain pending world-push events for this binding
  sk config                     effective defaults, sources, and common changes
  sk config path                project and global config locations
  sk config set --project <key> <value>
  sk config get-contexts        profiles to author against; use-context <name> selects one
  sk config view                the world --live / apply would use, and why
  sk seat list|claim|held        discover and claim your own playable seat
  sk world create|add|list|reset   manage hosted worlds and local profiles
  sk machine list|create|secret|remove   manage machine applications
  sk audit list|notices         read the World API journal and notices (administrators)
  sk version                    CLI and loaded plugin versions (also --version)
  sk list                       tool registry
  sk help [<tool|command>]      this text, or one tool's schema-derived flags

${GLOBAL_OPTIONS_HELP}

Configuration precedence:
  flags > environment > project .spellkave/config.toml (optional) > XDG config.toml > built-in defaults
  Run \`sk help config\` for writable keys and examples.

PLAYER tools (the perceive/act registry subset — see @spellkave/host/player-tools's
playerFacingToolDefinitions; \`sk help <tool>\` renders one's flags) always dispatch through a
per-binding session daemon: need url/db/actor/token resolvable via --actor/--profile/the plain
env chain ($SPELLKAVE_URL/$SPELLKAVE_DB/$SPELLKAVE_ACTOR) or a remembered last-used profile;
\`sk session list\`/\`stop\` manage the daemon(s) that spawns; pending world-push events (hits, XP, turn transitions) piggyback on every PLAYER invoke as extra JSONL lines, or drain on demand with \`sk events --drain\`.

Every sk command defaults to text, on terminals and pipes alike. Real tool prose is printed directly; JSON dumps of details use the readable projection. Use --format json (jsonl alias) or toon before or after the verb for structure; output.format config accepts the same values. Help is always text.
Exit: 0 ok, 1 usage/infra, 2 in-world rejection.
`;

// Exit meanings follow the shared plugin exit ladder and current dispatch.
const CLI_EXIT_CODES = [
	[EXIT_OK, "Success."],
	[EXIT_USAGE, "Usage or infrastructure error, such as invalid arguments, an unreachable world, or cooperative AUTHOR cancellation."],
	[EXIT_IN_WORLD, "A world operation or validation rejected the request, including any explicit AUTHOR get/describe refusal except usage, or a PLAYER action receipt was rejected or unobserved (even with outer ok: true)."],
	[EXIT_LINT, "Strict lint found findings, or an applyset dry run found differences."],
	[AGENT_LIMIT_EXIT, "sk agent --headless stopped pi at --max-turns or --max-tokens. Other sk agent runs return pi's own exit code."],
] as const;

const CORE_REFERENCE_USAGE: Readonly<Record<string, string>> = {
	list: "sk list — list registry tools and loaded plugin verbs with availability.",
	tools: "sk tools — alias for sk list.",
	help: "sk help [<tool|command>] — show command groups or one topic's help.",
	plugin: PLUGIN_LIST_USAGE,
	tool: EXPLICIT_TOOL_USAGE,
	apply: APPLYSET_APPLY_USAGE,
	explain: "Text by default; --format json keeps structured output. Omit the id for table, view or reducer to list names; --prefix narrows a list. Use --source live for connected vocabulary.",
};

/** Static command reference from current help and registries; reads no user config or plugins. */
export function cliReference() {
	const variants: Record<string, readonly string[]> = {
		agent: ["", "dm", "player", "tester"],
		explore: ["", ...EXPLORE_VERBS.map((verb) => verb.name)],
		player: ["create"],
		session: ["", "list", "stop"],
		grants: ["", "prepare-hand-over", "hand-over", "export", "restore"],
	};
	const topic = (name: string, subcommand?: string) => {
		const title = subcommand ? `${name} ${subcommand}` : name;
		const lines: string[] = [];
		const io = { err: (line: string) => lines.push(line) };
		if (name === "explore" && subcommand !== undefined) {
			renderExploreHelp(io, subcommand);
			return { title, lines };
		}
		if (renderBuiltinHelp(io, name, subcommand)) return { title, lines };
		const syntax = CORE_REFERENCE_USAGE[name];
		if (syntax) lines.push(syntax);
		const applyset = name === "apply";
		const registryName = applyset ? APPLYSET_APPLY_TOOL : registryCommand(name, subcommand);
		const def = definitionFor(registryName) ?? playerDefinitionFor(registryName);
		if (def !== undefined) {
			lines.push(def.description, "");
			if (def.cli?.positionals?.length) {
				lines.push(`Positional parameters: ${def.cli.positionals.join(", ")}`, "");
			}
			renderFlags(io, def.parameters as TSchema, applyset ? ["dir"] : [], def.cli?.positionals);
			for (const example of toolCliExamples(def)) lines.push("", example.command, example.description);
		}
		if (lines.length === 0) throw new Error(`Missing reference help for sk ${title}`);
		return { title, lines };
	};
	return {
		globalOptions: GLOBAL_OPTIONS_HELP,
		exitCodes: CLI_EXIT_CODES,
		core: CORE_COMMANDS.flatMap((name) => (variants[name] ?? [""]).map((sub) => topic(name, sub || undefined))),
		files: [...FILE_COMMAND_NAMES].sort().map((name) => topic(name)),
		author: alphabetically(authorFacingToolDefinitions).map(({ name }) => topic(name)),
		player: alphabetically(playerFacingToolDefinitions).map(({ name }) => topic(name)),
	};
}

/** This installation's version and executable path, home shown as `~`. */
function installedProgram(): OverviewProgram {
	const path = process.argv[1] ?? "sk";
	const home = homedir();
	return { version: cliPackageVersion().version, path: home && path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path };
}

async function quickStartContext(options: GlobalOptions, services: SessionManagementServices, signal: AbortSignal): Promise<OverviewContext> {
	const liveSessions: SessionBinding[] = [];
	let staleSessions = 0;
	let inventory: readonly SessionSocket[];
	try { inventory = await services.inventory(); }
	catch { if (signal.aborted) throw new OperationError("aborted", "Operation cancelled."); inventory = []; }
	for (const { socket } of inventory) {
		if (signal.aborted) throw new OperationError("aborted", "Operation cancelled.");
		try {
			const response = await services.request(socket, "status", signal);
			if (response === "stale") { staleSessions += 1; continue; }
			if (!response.ok) continue;
			const binding = (response.result as { binding?: unknown }).binding;
			if (typeof binding === "object" && binding !== null && typeof (binding as SessionBinding).actorId === "string"
				&& typeof (binding as SessionBinding).db === "string" && typeof (binding as SessionBinding).url === "string") liveSessions.push(binding as SessionBinding);
		} catch {
			if (signal.aborted) throw new OperationError("aborted", "Operation cancelled.");
			// Orientation tolerates vanished daemons; session list reports individual failures.
		}
	}

	return {
		workspace: { value: options.config.workspace.display, source: options.config.workspace.source },
		target: {
			value: options.config.target.value === undefined ? "none (scratch workspace only)" : options.config.target.display,
			source: options.config.target.source,
		},
		defaultBundle: { value: options.config.defaultBundle.display, source: options.config.defaultBundle.source },
		format: { value: options.config.format.display, source: options.config.format.source },
		sessions: liveSessions.map((binding) => ({ actor: binding.actorId, db: binding.db, url: binding.url })),
		staleSessions,
	};
}

/** Capture static help data without executing the described operation. */
function createCliMetadataServices(options: GlobalOptions, plugins: readonly SkPlugin[], extras: CliExtras, inspections: readonly PluginInspection[]): MetadataServices {
	return {
		tools: () => [
			...alphabetically(authorFacingToolDefinitions).map(def => authorToolSummary(def, options)),
			...alphabetically(playerFacingToolDefinitions).map(def => playerToolSummary(def, options)),
			...pluginVerbSummaries(plugins),
		],
		plugins: () => [
			...(extras.plugins?.manifest ? [{ kind: "plugin_manifest", path: extras.plugins.manifest.value, source: extras.plugins.manifest.source }] : []),
			...inspections.map(pluginInspectionRecord),
		],
		help(path) {
			const lines: string[] = [], output = { err: (line: string) => lines.push(line) };
			const plugin = plugins.find(candidate => candidate.root.name === path[0]);
			if (plugin) renderPluginHelp(output, plugin, path);
			else if (path[0] === "explore" && path[1] !== undefined) renderExploreHelp(output, exploreVerb(path[1]).name);
			else renderHelp(output, options, path[0], path[0] === undefined ? plugins : [], path[1]);
			return lines;
		},
		async quickStart(signal) {
			const context = await quickStartContext(options, extras.sessionManagement ?? createNodeSessionServices(), signal);
			const areas = [...coreOverviewAreas(), ...pluginOverviewAreas(plugins)];
			const skill = readFileSync(PACKAGED_SKILL_MD_PATH, "utf8"), program = installedProgram();
			return { lines: overviewLines(context, areas, skill, program), record: overviewRecord(context, areas, skill, program) };
		},
	};
}

/** Select metadata descriptors; the shared runner alone maps their outcomes to exits. */
async function runMetadataCommand(output: RecordIo, options: GlobalOptions, extras: CliExtras, plugins: readonly SkPlugin[], command: "list" | "help" | "pluginList" | "quickStart", path: readonly string[], line: (text: string) => void, inspections: readonly PluginInspection[] = []): Promise<number> {
	const operation = createMetadataOperations(extras.metadataServices ?? createCliMetadataServices(options, plugins, extras, inspections))[command];
	const context: SkContext = { ...extras.invocation, out: output, host: extras.host ?? createNodeOperationHost(process.env, process.cwd()),
		config: configValues(options.config), resolveConnection: () => resolveLiveConnection(options.profileName) };
	return runOperationCli(operation, command === "help" ? { path: [...path] } : {}, context, {
		render(outcome) { if (outcome.kind === "ok") renderMetadata(outcome.value, output, line); },
		renderError(error) { output.record({ kind: "error", scope: isOperationError(error) && error.reason === "configuration" ? "usage" : "infra", message: error.message }); },
	});
}

/** Test seams for plugin loading and the host every plugin verb receives. */
export interface CliExtras {
	/** Interactive pi process boundary; offline tests supply a fake child. */
	agentLaunch?: AgentLaunchPorts;
	/** Host-owned local PLAYER request attachment; disposal must leave the daemon alive. */
	openPlayerSession?: (binding: SessionBinding, signal: AbortSignal) => Promise<PlayerSessionAttachment>;
	/** Publisher reader for `sk tutorial check`; offline tests supply a fake. */
	openTutorialReader?: OpenTutorialReader;
	/** Read-only metadata ports; help discovery must never execute a target verb. */
	metadataServices?: MetadataServices;
	/** Profile/file services use the resolved config snapshot; no second configuration load. */
	configManagement?: (config: ResolvedSkConfig) => ConfigManagementServices;
	worldManagement?: WorldManagementServices;
	/** Caller-scoped pre-actor seat connection; offline tests supply a fixture. */
	openSeat?: OpenSeat;
	/** Read-only inventory and explicit status/shutdown request ports. */
	sessionManagement?: SessionManagementServices;
	/** Acquire a local events attachment; closing it must leave the daemon alive. */
	openSessionEvents?: (binding: SessionBinding, signal: AbortSignal) => Promise<SessionEventsAttachment>;
	/** Explicit file/validator effects; defaults to the Node services. */
	fileServices?: ValidationFileServices;
	/** Seed preflight/apply effects; acquisition remains host-owned. */
	seedServices?: SeedServices;
	/** Corpus generator ports; offline callers supply captured diagnostics. */
	authoringPreparation?: AuthoringPreparationPorts;
	/** Manifest/map effects, separate from terminal presentation. */
	renderServices?: RenderingFileServices;
	/** Renderer-only terminal image seam; defaults to the existing presentation helper. */
	filePresentation?: typeof presentSpatialGraphOnTerminal;
	/** Native AUTHOR invocation ports for embedded callers and offline tests. */
	authorInvocation?: AuthorInvocationPorts;
	plugins?: PluginSource;
	host?: OperationHost;
	/** Cancellation/progress/interrupt ports for plugin and profile invocations. */
	invocation?: CliInvocationPorts;
	/** `sk seed`'s connector; tests pass a fake so no node is needed. */
	connectSeed?: ConnectSeed;
	/** Explicit operator provisioning; offline tests supply a narrow client. */
	openPlayerProvisioning?: (options: PlayerProvisioningOptions) => Promise<PlayerProvisioning>;
}

export async function runCli(
	argv: string[],
	io: CliIo = processIo,
	connectLive: ConnectLive = defaultConnectLive,
	ensureDaemonFn: EnsureDaemon = defaultEnsureDaemon,
	extras: CliExtras = {},
): Promise<number> {
	// Scoped to this ONE call (`withConsoleLogOnStderr`'s own header comment)
	// — covers every dispatch path uniformly (AUTHOR offline/--live, PLAYER,
	// `sk session`) with one guard, rather than patching each connect-capable
	// call site individually.
	return withConsoleLogOnStderr(() =>
		runCliDispatch(argv, io, connectLive, ensureDaemonFn, extras),
	);
}

/** Parse get/describe arguments before acquiring the invocation's world. */
function parseInstanceReadArgs(
	verb: "get" | "describe",
	argv: string[],
): OwnerGetInput | Omit<OwnerDescribeInput, "kind"> {
	const flags =
		verb === "describe"
			? new Set(["--bundle", "--limit"])
			: new Set(["--bundle", "--pattern", "--fields", "--limit"]);
	const positionals: string[] = [];
	let bundle: string | undefined;
	let pattern: string | undefined;
	let fields: string[] | undefined;
	let limit: number | undefined;
	for (let i = 0; i < argv.length; i += 1) {
		const token = argv[i] as string;
		if (flags.has(token)) {
			const value = argv[i + 1];
			if (value === undefined || value.startsWith("--")) {
				throw new UsageError(`sk ${verb}: ${token} needs a value`);
			}
			i += 1;
			if (token === "--bundle") bundle = value;
			else if (token === "--pattern") pattern = value;
			else if (token === "--fields") {
				fields = value
					.split(",")
					.map((part) => part.trim())
					.filter(Boolean);
			} else if (token === "--limit") {
				const parsed = Number(value);
				if (!Number.isInteger(parsed) || parsed < 0) {
					throw new UsageError(`sk ${verb}: --limit must be a non-negative integer`);
				}
				limit = parsed;
			}
		} else if (token.startsWith("--")) {
			throw new UsageError(`sk ${verb}: unknown flag ${token}`);
		} else {
			positionals.push(token);
		}
	}
	if (verb === "describe") {
		// spellkave_describe reads entities only, so it takes no kind.
		if (positionals.length > 1) {
			throw new UsageError(`sk describe: unexpected argument ${positionals[1]}`);
		}
		if (positionals[0] === undefined || positionals[0] === "") {
			throw new UsageError("usage: sk describe <key> [--bundle <id>] [--limit n]");
		}
		return {
			key: positionals[0],
			...(bundle === undefined ? {} : { bundle }),
			...(limit === undefined ? {} : { limit }),
		};
	}
	if (positionals.length > 2) {
		throw new UsageError(`sk ${verb}: unexpected argument ${positionals[2]}`);
	}
	const kind = positionals[0];
	if (kind === undefined || kind === "") {
		throw new UsageError(
			"usage: sk get <kind> [<key>] [--bundle <id>] [--pattern <text>] [--fields a,b] [--limit n]",
		);
	}
	return {
		kind,
		...(positionals[1] === undefined ? {} : { key: positionals[1] }),
		...(bundle === undefined ? {} : { bundle }),
		...(pattern === undefined ? {} : { pattern }),
		...(fields === undefined ? {} : { fields }),
		...(limit === undefined ? {} : { limit }),
	};
}

async function runInstanceRead(
	io: RecordIo,
	options: GlobalOptions,
	verb: "get" | "describe",
	argv: string[],
	connectLive: ConnectLive,
): Promise<number> {
	const input = parseInstanceReadArgs(verb, argv);
	let publisher: Record<string, unknown> = {};
	const render = (result: Parameters<typeof renderAuthorResult>[0]) => {
		const answer = result.details as Record<string, unknown>;
		const { kind: instanceKind, ...rest } = answer;
		io.record({ ...rest, kind: `${verb}_result`, ...(instanceKind === undefined ? {} : { instance_kind: instanceKind }), ...publisher });
	};
	return runAuthorOperation({
		name: verb === "get" ? GET_TOOL : DESCRIBE_TOOL, params: input, io, config: configValues(options.config), ports: options.authorInvocation,
		async open(signal) {
			const resolved = resolveLiveConnection(options.profileName);
			announceAuthorConnection(io, resolved, verb);
			let live: LiveConnection;
			try { live = await connectLive({ signal, url: resolved.url, db: resolved.db, ...(resolved.token === undefined ? {} : { token: resolved.token }) }); }
			catch (error) { throw new Error(`no reachable world. Configure a profile with sk profile or select one with sk config use-context. ${error instanceof Error ? error.message : String(error)}`); }
			try {
				publisher = { reads_as_publisher: live.readsAsPublisher, connected_identity: live.connectedIdentity };
				return { author: { workspace: createFileAuthorWorkspace(resolve(options.workspaceDir)), ...(live.readInstance === undefined ? {} : { readInstance: live.readInstance }) }, connection: { url: resolved.url, db: resolved.db, profile: resolved.profile }, close: () => live.close() };
			} catch (error) { await live.close(); throw error; }
		},
		render,
		renderError(error) {
			const result = authorUsageResult(error);
			if (result) { render(result); return; }
			renderAuthorError(io, error);
		},
	});
}

/**
 * `sk explore <verb>`: build the shared explore request from flags and run it through the
 * `spellkave_query` tool, exactly as `sk query --json '{"explore":...}'` does. Only the output
 * differs: `next`/`recovery` come back as complete `sk explore ...` command lines.
 */
async function runExplore(
	io: RecordIo,
	options: GlobalOptions,
	args: string[],
	globals: readonly string[],
	connectLive: ConnectLive,
): Promise<number> {
	const verb = exploreVerb(args[0] ?? "");
	const request = parseExploreArgs(verb, args.slice(1));
	requireSourceId(request);
	// No --source: read the current target like `sk get` resolves it. Files when one is set,
	// the connected world otherwise (the contract's own default).
	const defaultSource = options.targetDir !== undefined && !options.live ? "local" : "live";
	if (request.source === undefined) request.source = defaultSource;
	return await runTool(
		io,
		request.source === "live" ? { ...options, live: true } : options,
		QUERY_TOOL,
		["--json", JSON.stringify({ explore: request })],
		connectLive,
		false,
		"explore_result",
		undefined,
		(record, format, liveTarget) =>
			projectExploreRecord(record, globals, format, defaultSource, request, liveTarget),
	);
}

function renderExploreHelp(io: Pick<RecordIo, "err">, verbName?: string): void {
	const verbs = verbName === undefined ? EXPLORE_VERBS : [exploreVerb(verbName)];
	io.err("sk explore — find and inspect rows of one world source (read-only)");
	io.err("");
	io.err("Usage:");
	for (const verb of verbs) io.err(`  ${verb.usage}`);
	io.err("");
	if (verbName === undefined) {
		for (const verb of verbs) io.err(`  ${verb.name.padEnd(10)} ${verb.summary}`);
		io.err("");
		io.err("Run `sk explore <verb> --help` for one verb's flags.");
		io.err("Seat discovery: sk docs playable-seats (authored offers and live seat state differ).");
	} else {
		const verb = verbs[0] as (typeof EXPLORE_VERBS)[number];
		renderFlags(io, verb.parameters, verb.positionals);
	}
	io.err("");
	io.err("Source: --source local|workspace|live. Default: local when --target is set, else live.");
	io.err("Globals (--target, --fixtures-root, --workspace, --profile) go BEFORE `explore`.");
	io.err(
		"Every answer prints complete `sk explore ...` commands under `next`; run them as printed.",
	);
	io.err("The same call as JSON: sk query --json '{\"explore\":{...}}'.");
	return;
}

/**
 * Without an explicit `--dep`, give `sk apply -k` the root's
 * dependency closure from the configured `author.dependencies`, as the
 * `--target` verbs and `sk explore` resolve it (sk-jay0.3.26.28). A closure
 * the map cannot resolve leaves the argv unchanged, so the tool reports the
 * missing dependency itself.
 */
export function withConfiguredDependencies(
	verb: ApplysetVerb,
	dependencies: Record<string, string>,
): ApplysetVerb {
	if (verb.argv.includes("--dep") || Object.keys(dependencies).length === 0) return verb;
	const dir = verb.argv[verb.argv.indexOf("--dir") + 1];
	if (dir === undefined) return verb;
	const rootManifestPath = dir.endsWith(".toml") ? dir : join(dir, "manifest.toml");
	try {
		const { sources } = loadBundleChainDetailed({
			rootManifestPath,
			resolveDependency: (bundleId) => dependencies[bundleId],
		});
		const closure = sources.slice(0, -1).map((source) => source.manifestPath);
		return { ...verb, argv: [...verb.argv, ...closure.flatMap((path) => ["--dep", path])] };
	} catch {
		return verb;
	}
}

async function runApplysetVerb(
	io: RecordIo,
	options: GlobalOptions,
	requested: ApplysetVerb,
	connectLive: ConnectLive,
): Promise<number> {
	const verb = withConfiguredDependencies(requested, configuredDependencies(options, io));
	return runTool(io, { ...options, live: true, renderToolRecords: true }, verb.tool, verb.argv, connectLive, false, `${verb.verb}_result`,
		details => finishApplysetVerb(io, verb, details), undefined, true);
}

async function runCliDispatch(
	argv: string[],
	io: CliIo,
	connectLive: ConnectLive,
	ensureDaemonFn: EnsureDaemon,
	extras: CliExtras,
): Promise<number> {
	let output = createRecordIo(io, "text");
	try {
		const extracted = extractOutputFormat(argv);
		output = createRecordIo(io, extracted.format ?? "text");
		// Discover declarations before reading their values. Cached imports also serve help/dispatch.
		const plugins = cachePluginSource(extras.plugins ?? defaultPluginSource());
		checkRootCollisions(plugins.entries, rootReservations(), plugins.packageVersion);
		const inspections = await inspectPlugins(plugins);
		const loadedPlugins = inspections.flatMap(info => info.plugin ? [info.plugin] : []);
		const registry = pluginConfigRegistry(loadedPlugins);
		const { options, rest: parsedRest } = parseGlobals(extracted.argv, loadSkConfig(process.env, process.cwd(), registry));
		if (extracted.format !== undefined) {
			options.format = extracted.format;
			options.config.format = { value: extracted.format, display: extracted.format, source: "flag" };
		}
		extras = { ...extras, plugins };
		options.authorInvocation = extras.authorInvocation;
		// Help is read-only even when written after a verb's positional arguments/flags.
		const piArgsStart = parsedRest[0] === "agent" ? parsedRest.indexOf("--") : -1;
		const helpFlag = parsedRest.findIndex((token, index) => (piArgsStart < 0 || index < piArgsStart) && (token === "--help" || token === "-h"));
		const rest =
			helpFlag < 0 || parsedRest[0] === "help"
				? parsedRest
				: ["help", ...parsedRest.slice(0, helpFlag)];
		output = createRecordIo(io, options.format);
		showUpdateNotice({ format: options.format, stderrIsTTY: io.stderrIsTTY, err: io.err });
		const pluginEntry = (name: string | undefined): PluginEntry | undefined =>
			plugins.entries.find((entry) => entry.group === name);
		const command = rest[0];
		const nativeGroup = CORE_OPERATION_GROUPS.find(group => group.name === command);
		if (nativeGroup) {
			return await runPluginVerb(output, options, { package: "@spellkave/cli", root: nativeGroup.create({ worldServices: () => extras.worldManagement ?? createNodeWorldServices(extras.host ?? createNodeOperationHost(process.env, process.cwd()), options.profileName), ...(options.profileName ? { profile: options.profileName } : {}), ...(extras.openSeat ? { openSeat: extras.openSeat } : {}), areas: docsAreaRegistries, plugins: loadedPlugins,
				skill: () => ({ path: () => PACKAGED_SKILL_MD_PATH, text: () => skillFileText(readFileSync(PACKAGED_SKILL_MD_PATH, "utf8"), [...coreOverviewAreas(), ...pluginOverviewAreas(loadedPlugins)]) }) }) }, rest,
				extras.host ?? createNodeOperationHost(process.env, process.cwd()), extras.invocation);
		}
		if (command === "world") {
			return await runWorldCommand(rest.slice(1), { ...extras.invocation, out: output, host: extras.host ?? createNodeOperationHost(process.env, process.cwd()), config: configValues(options.config), resolveConnection: () => resolveLiveConnection(options.profileName) }, options.profileName, extras.worldManagement);
		}
		if (command === "login" || command === "logout") {
			return await runLoginCommand(command, rest.slice(1), options.profileName, { ...extras.invocation, out: output, host: extras.host ?? createNodeOperationHost(process.env, process.cwd()), config: configValues(options.config), resolveConnection: () => resolveLiveConnection(options.profileName) });
		}
		if (command === "version") {
			if (rest.length !== 1) throw new UsageError("sk version: takes no arguments.");
			const operation = createVersionOperation(() => ({ cli: cliPackageVersion(), ...installationVersions(), plugins: inspections.map(info =>
				info.packageVersion ?? { name: info.entry.package, version: null, source: null }) }));
			return await runOperationCli(operation, {}, { ...extras.invocation, out: output,
				host: extras.host ?? createNodeOperationHost(process.env, process.cwd()), config: configValues(options.config),
				resolveConnection: () => resolveLiveConnection(options.profileName) }, {
				render(outcome) { if (outcome.kind === "ok") output.format === "human" ? output.rawHuman(renderVersionText(outcome.value)) : output.record({ ...outcome.value }); },
			});
		}
		if (command === undefined) return await runMetadataCommand(output, options, extras, loadedPlugins, "quickStart", [], line => io.err(line));
		if (command === "list" || command === "tools") return await runMetadataCommand(output, options, extras, loadedPlugins, "list", [], line => io.out(line));
		if (command === "help") {
			const entry = pluginEntry(rest[1]);
			if (entry) await loadPlugin(plugins, entry);
			return await runMetadataCommand(output, options, extras, loadedPlugins, "help", rest.slice(1), line => io.out(line));
		}
		if (command === "agent") return await runAgentCommand(rest.slice(1), io, { profile: options.profileName, toolLoading: () => options.config.toolLoading.source === "built-in" ? "on-demand" : checkedToolLoading(options.config.toolLoading), env: process.env, ports: extras.agentLaunch, invocation: extras.invocation });
		if (command === "plugin") {
			if (rest[1] !== "list" || rest.length !== 2) throw new UsageError(PLUGIN_LIST_USAGE);
			return await runMetadataCommand(output, options, extras, loadedPlugins, "pluginList", [], line => io.out(line), inspections);
		}
		if (command === "tool") {
			const toolName = rest[1];
			if (toolName === undefined) throw new UsageError(EXPLICIT_TOOL_USAGE);
			if (definitionFor(toolName) !== undefined) {
				return await runTool(
					output,
					connectsOnItsOwn(toolName) ? { ...options, live: true } : options,
					toolName,
					rest.slice(2),
					connectLive,
				);
			}
			const explicitPlayerDef = playerDefinitionFor(toolName);
			if (explicitPlayerDef !== undefined) {
				return await runPlayerTool(
					output,
					options,
					explicitPlayerDef,
					rest.slice(2),
					ensureDaemonFn, extras,
				);
			}
			throw new UsageError(unknownToolMessage(toolName));
		}
		if (command === "grant" || command === "revoke" || command === "grants") {
			if (command === "grants" && rest[1] === "restore") {
				const path = rest[2];
				if (!path)
					throw new UsageError(
						"usage: sk grants restore <artifact.json> [--rebase-expiry] [--apply]",
					);
				const context: SkContext = { ...extras.invocation, out: output, host: extras.host ?? createNodeOperationHost(process.env, process.cwd()),
					config: configValues(options.config), resolveConnection: () => resolveLiveConnection(options.profileName) };
				return await runOperationCli(grantRestoreOperation, { path: resolve(path), rebase: rest.includes("--rebase-expiry"), apply: rest.includes("--apply") }, context, {
					async acquire(_params, _ctx, signal) {
						const resolved = resolveLiveConnection(options.profileName), live = await connectLive({ ...resolved, signal });
						try {
							const author = buildContext(options, output, live.target, undefined, undefined, undefined, undefined, undefined, live.grants);
							return { world: { kind: "per-call", connection: { url: resolved.url, db: resolved.db, profile: resolved.profile }, client: author }, close: () => live.close() };
						} catch (error) { await live.close(); throw error; }
					},
					render(outcome) { output.record({ kind: "grants_restore", ...grantRestoreValue(outcome) }); },
					renderError(error) { output.record({ kind: "error", scope: "infra", message: error.message }); },
				});
			}
			const name = registryCommand(command, rest[1]);
			return await runTool(
				output,
				{ ...options, live: command !== "grant" || options.live, renderToolRecords: command === "grants" },
				name,
				command === "grants" ? rest.slice(rest[1] === undefined ? 1 : 2) : rest.slice(1),
				connectLive,
			);
		}
		const groupEntry = pluginEntry(command);
		if (groupEntry !== undefined) {
			const plugin = await loadPlugin(plugins, groupEntry, message => io.err(`Warning: ${message}`));
			return await runPluginVerb(output, options, plugin, rest, extras.host ?? createNodeOperationHost(process.env, process.cwd()), extras.invocation);
		}
		if (command === "apply") {
			// `sk apply -k` (ADR-0144 D-2); `sk diff a b` is the two-file
			// registry tool below.
			return await runApplysetVerb(output, options, applysetVerbArgs(rest.slice(1)), connectLive);
		}
		if (command === "config" || command === "player") {
			const context: SkContext = { ...extras.invocation, out: output, host: extras.host ?? createNodeOperationHost(process.env, process.cwd()),
				config: configValues(options.config), resolveConnection: () => resolveLiveConnection(options.profileName) };
			if (command === "player" || rest[1] === "create-player" || rest[1] === "create-author") {
				const verb = command === "player" ? "create-player" : rest[1] as "create-player" | "create-author";
				try {
					if (command === "player" && rest[1] !== "create") throw new OperationError("configuration", PLAYER_CREATE_HELP);
					const prepared = prepareProfileCreate(verb, rest.slice(2), context.host, extras.openPlayerProvisioning, command === "player");
					if (prepared.notice !== undefined) output.err(prepared.notice);
					return prepared.kind === "outcome"
						? await projectOperationCli({ name: prepared.name }, context, Promise.resolve(prepared.outcome))
						: await runOperationCli(prepared.verb.operation, prepared.params, context, prepared.verb);
				} catch (error) { return await projectOperationCli({ name: verb }, context, Promise.reject(error)); }
			}
			const services = extras.configManagement?.(options.config) ?? createNodeConfigServices(options.config, () => resolveLiveConnection(options.profileName), options.profileName);
			const prepared = prepareConfigCommand(rest.slice(1), createConfigOperations(services));
			return await runOperationCli(prepared.verb.operation, prepared.params, context, { ...prepared.verb,
				renderError(error) {
					if (isToolArgumentValidationError(error)) renderAuthorError(output, error);
					else output.record({ kind: "error", scope: isOperationError(error) && error.reason === "configuration" ? "usage" : "infra", message: error.message });
				},
			});
		}
		if (command === "tutorial") {
			const context: SkContext = { ...extras.invocation, out: output, host: extras.host ?? createNodeOperationHost(process.env, process.cwd()),
				config: configValues(options.config), resolveConnection: () => resolveLiveConnection(options.profileName) };
			return await runTutorialCommand(rest.slice(1), context, options.profileName, extras.openTutorialReader);
		}
		if (command === "session") return await runSessionCommand(output, options, rest.slice(1), extras);
		if (command === "events") {
			return await runEventsCommand(output, options, rest.slice(1), ensureDaemonFn, extras);
		}
		if (command === "explain") {
			const explainArgs = rest.slice(1);
			// World API kinds come from the pinned bindings package, never from a
			// world, so `--source live` opens no connection for them.
			const explainDef = definitionFor("explain")!;
			const explainParams = parseToolArgs(deriveFlags(explainDef.parameters as TSchema), explainArgs, explainDef.cli?.positionals);
			const worldApiKind = ["table", "view", "reducer"].includes(String(explainParams.kind));
			const useLive = !worldApiKind && explainParams.source === "live";
			return await runTool(output, { ...options, live: useLive }, "explain",
				explainArgs, connectLive, false, "explain_result");
		}
		if (command === "explore") {
			if (rest[1] === undefined || rest[1] === "help") return await runMetadataCommand(output, options, extras, loadedPlugins, "help", ["explore"], line => output.err(line));
			// Global tokens the user passed travel into every printed command line.
			const globals = [
				...extracted.argv.slice(0, extracted.argv.length - parsedRest.length),
				...(extracted.format === undefined ? [] : ["--format", extracted.format]),
			];
			return await runExplore(output, options, rest.slice(1), globals, connectLive);
		}
		if (command === "get") {
			return await runInstanceRead(output, options, "get", rest.slice(1), connectLive);
		}
		if (command === "describe") {
			return await runInstanceRead(output, options, "describe", rest.slice(1), connectLive);
		}
		if (command === "inspect" && hasInspectQueryArgs(rest.slice(1))) {
			return await runInspectQuery(output, rest.slice(1), options, connectLive);
		}
		const nativeFile = VALIDATION_FILE_COMMANDS[command], renderingFile = RENDERING_FILE_COMMANDS[command], preparationFile = PREPARATION_FILE_COMMANDS[command];
		const presentation = extras.filePresentation ?? presentSpatialGraphOnTerminal;
		const prepared = nativeFile
			? nativeFile.prepare(rest.slice(1), options, createValidationFileOperations(extras.fileServices ?? nodeValidationFileServices), presentation, extras)
			: renderingFile ? renderingFile.prepare(rest.slice(1), options, createRenderingFileOperations(extras.renderServices ?? nodeRenderingFileServices), presentation, extras)
			: preparationFile?.prepare(rest.slice(1), options, {
				...createSeedOperations(extras.seedServices ?? nodeSeedServices),
				...createPreparationOperations({ authoring: extras.authoringPreparation ?? nodeAuthoringPreparation, skillPath: () => PACKAGED_SKILL_MD_PATH }),
			}, presentation, extras);
		if (prepared !== undefined) {
			const context: SkContext = { ...extras.invocation, out: output,
				host: extras.host ?? createNodeOperationHost(process.env, process.cwd()),
				config: configValues(options.config), resolveConnection: () => resolveLiveConnection(options.profileName) };
			return await runOperationCli(prepared.verb.operation, prepared.params, context, { ...prepared.verb,
				// Preserve the existing file-command infrastructure record shape.
				renderError: prepared.verb.renderError ?? (error => { output.record({ kind: "error", scope: "infra", message: error.message }); }),
			});
		}
		// AUTHOR-vs-PLAYER routing is registry membership, never a name
		// literal: `definitionFor` searches `authorFacingToolDefinitions`,
		// `playerDefinitionFor` searches the disjoint `playerFacingToolDefinitions`
		// — whichever registry actually has the name decides the dispatch path.
		const toolCommand = registryCommand(command);
		if (definitionFor(toolCommand) !== undefined) {
			return await runTool(
				output,
				connectsOnItsOwn(toolCommand) ? { ...options, live: true } : options,
				toolCommand,
				rest.slice(1),
				connectLive,
			);
		}
		const playerDef = playerDefinitionFor(command);
		if (playerDef !== undefined) {
			return await runPlayerTool(output, options, playerDef, rest.slice(1), ensureDaemonFn, extras);
		}
		throw new UsageError(unknownToolMessage(command));
	} catch (error) { return projectCliFailure(output, error); }
}
