import { CONNECT_TOKEN_ENV, ENV_OVERRIDE_ROOT, SPACETIME_CONFIG_PATH_ENV } from "@spellkave/world-client";
import {
	DAEMON_ENV,
	DEFAULT_IDLE_TIMEOUT_MS,
	DEFAULT_RUN_EVENTS_MODE,
	RUN_EVENTS_ENV,
	RUN_EVENTS_MODES,
	RUN_EVENTS_OTLP_ENDPOINT_ENV,
	SESSION_ARTIFACTS_ROOT_ENV,
	SESSION_RUNTIME_DIR_ENV,
} from "@spellkave/session/node";
import { TERMINAL_IMAGES_ENV, TIMG_BINARY_ENV } from "@spellkave/world-map/node";

import {
	LIVE_DELTA_JOURNAL_DIR,
	LIVE_DELTA_JOURNAL_DIR_ENV,
	LIVE_DELTA_JOURNAL_ENABLED_ENV,
} from "./live-delta-journal.ts";
import { SK_SCRATCH_DIR } from "./workspace.ts";

/** Database used by the CLI’s plain environment connection and local-node discovery. */
export const CLI_DEFAULT_DATABASE = "spellkave-dev";

function setting<const Name extends string>(name: Name, description: string) {
	return { name, description };
}

/** Environment inputs read by the CLI and its connected session runtime. */
export const cliEnvironment = {
	worldUrl: setting("SPELLKAVE_URL", "World URL. An explicit `--profile` wins; on the AUTHOR path this overrides the current context with a warning. PLAYER can use the plain URL/actor chain without profile reads."),
	database: setting("SPELLKAVE_DB", `Database for the environment connection. Defaults to \`${CLI_DEFAULT_DATABASE}\`; a selected profile supplies its own database.`),
	actor: setting("SPELLKAVE_ACTOR", "PLAYER actor on the plain environment chain. An explicit `--actor` or selected profile takes precedence."),
	connectToken: setting(CONNECT_TOKEN_ENV, "Explicit token for the plain live connection and credential-less local-node profiles, before client credentials and SpacetimeDB config. Other named profiles resolve their own credential."),
	spacetimeConfig: setting(SPACETIME_CONFIG_PATH_ENV, "SpacetimeDB TOML credential file. On plain live connections, follows URL/database client credentials; on credential-less local-node profiles, an explicit path wins over node discovery."),
	authorWorkspace: setting("SPELLKAVE_AUTHOR_WORKSPACE", `AUTHOR scratch bundle directory. Overrides config files; \`--workspace\` wins. Defaults to \`${SK_SCRATCH_DIR}\`.`),
	authorTarget: setting("SPELLKAVE_AUTHOR_LOCAL_TARGET", "Local AUTHOR target directory. Overrides config files; `--target` or `--no-target` wins. Unset by default; `--live` selects the connected destination."),
	authorBundle: setting("SPELLKAVE_AUTHOR_BUNDLE", "Default bundle for AUTHOR writes that omit one. Overrides config files; `--default-bundle` wins. Unset by default."),
	devSeed: setting("SPELLKAVE_DEV_SEED", "Development seed setting. A nonempty value overrides config files. No built-in seed."),
	devBackend: setting("SPELLKAVE_DEV_BACKEND", "Development backend setting: `pool` or `local`. A nonempty value overrides config files; other nonempty values are rejected. No built-in value in CLI config."),
	pluginManifest: setting("SPELLKAVE_PLUGIN_MANIFEST", "Package manifest supplying `sk.plugins` and plugin resolution. Defaults to this CLI package’s manifest; a relative override is resolved from the working directory."),
	journal: setting(LIVE_DELTA_JOURNAL_ENABLED_ENV, "Set to exactly `0` to disable the live AUTHOR delta journal. Other values keep applied TOML and attempt metadata, including refusals."),
	journalDir: setting(LIVE_DELTA_JOURNAL_DIR_ENV, `Live delta journal directory, resolved from the working directory. Unset/empty defaults to \`${LIVE_DELTA_JOURNAL_DIR}\`.`),
	externalDiff: setting("SK_EXTERNAL_DIFF", "Program for `sk diff -k` to compare temporary JSON row-value directories instead of the built-in unified diff. Receives the LIVE and FILES directories as its last two arguments, for example `diff -ru` or `meld`. Unset/empty uses the built-in diff."),
	home: setting(ENV_OVERRIDE_ROOT, "Spellkave config/state/cache root override: `<root>/{config,state,cache}`. Otherwise the SDK uses XDG roots and the host home directory."),
	runEvents: setting(RUN_EVENTS_ENV, `Session-daemon run-event mode: ${RUN_EVENTS_MODES.map((mode) => "`" + mode + "`").join(", ")}. Unset/empty defaults to \`${DEFAULT_RUN_EVENTS_MODE}\`. Captured at daemon spawn; stop and respawn to change it.`),
	otlpLogs: setting(RUN_EVENTS_OTLP_ENDPOINT_ENV, "OTLP logs endpoint for the session daemon’s `otlp` and `jsonl+otlp` run-event modes. Captured at daemon spawn."),
	idleTimeout: setting(DAEMON_ENV.idleTimeoutMs, `Session-daemon idle timeout in milliseconds. Defaults to ${DEFAULT_IDLE_TIMEOUT_MS}; captured at spawn. Existing daemons keep their startup value.`),
	artifactsRoot: setting(SESSION_ARTIFACTS_ROOT_ENV, "Session JSONL artifacts go under `<root>/experiments/sk-daemon/runs/<run-id>/agent-run-events.jsonl` when nonempty; otherwise they use the daemon runtime directory. Captured at spawn."),
	runtimeDir: setting(SESSION_RUNTIME_DIR_ENV, "Session socket/log root: `<value>/spellkave` when nonempty, otherwise `~/.spellkave/run`."),
	authorProgress: setting("SPELLKAVE_AUTHOR_PROGRESS", "Set to exactly `1` for fixed-stage live AUTHOR progress diagnostics on stderr. Other values leave diagnostics off."),
	terminalImages: setting(TERMINAL_IMAGES_ENV, "Terminal map image mode when the command does not override it. Unset/empty uses automatic detection; explicit graphics/block modes and `off` select presentation."),
	timgBinary: setting(TIMG_BINARY_ENV, "Explicit timg executable path. Without a nonempty trimmed value, the map backend searches PATH and probes the binary."),
	nodeSeed: setting("SPELLKAVE_NODE_SEED", "Local-node identity seed. A nonempty override wins over branch, short commit and `default` fallbacks."),
	nodePort: setting("SPACETIME_PORT", "Local-node port for credential discovery. A nonempty override wins over the worktree seed’s deterministic port."),
	localDir: setting("SPELLKAVE_LOCAL_DIR", "Local-node files root for credential discovery. A nonempty override wins over `<worktree>/.local`."),
	nodeDataDir: setting("SPACETIME_DATA_DIR", "Local-node data directory for credential discovery. A nonempty override wins over `<local-dir>/nodes/<port>`."),
	noColor: setting("NO_COLOR", "Any defined value disables color in human result rendering, including an empty value. TTY detection still applies."),
	processHome: setting("HOME", "Home supplied to the plain connection’s SpacetimeDB client-credential lookup. Does not replace the Spellkave config/state/cache root override."),
	term: setting("TERM", "Terminal capability hint used for map graphics and tmux/screen detection."),
	tmux: setting("TMUX", "A nonempty value marks a tmux session for terminal map graphics handling."),
	termProgram: setting("TERM_PROGRAM", "Terminal program hint included in map-image diagnostics."),
} as const;
