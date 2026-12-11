import { AUTHOR_TOOL_LOADING_ENV } from "@spellkave/tool-contracts";

/**
 * Supplies the listener host used when the gateway environment has no override.
 */
export const PLAYER_MCP_DEFAULT_HOST = "127.0.0.1";
/**
 * Supplies the default gateway listener port and the required port for a non-loopback
 * canonical origin.
 */
export const PLAYER_MCP_DEFAULT_PORT = 8080;
/**
 * Sets the gateway's default idle interval before a keepalive when the environment does
 * not supply an override.
 */
export const PLAYER_MCP_DEFAULT_KEEPALIVE_MS = 60_000;
/**
 * Names the upstream world URL accepted by the gateway in loopback mode.
 */
export const PLAYER_MCP_WORLD_URL = "http://127.0.0.1:3000";
/**
 * Supplies the API origin when the runtime environment has no override.
 */
export const PLAYER_MCP_DEFAULT_API_ORIGIN = "https://api.spellkave.com";

function setting<const Name extends string>(name: Name, description: string) {
	return { name, description };
}

export const gatewayEnvironment = {
	trustBoundary: setting("SPELLKAVE_MCP_TRUST_BOUNDARY", "Network trust model. Defaults to `loopback`. Use `network-policy` when the deployment enforces the network boundary."),
	canonicalOrigin: setting("SPELLKAVE_MCP_CANONICAL_ORIGIN", "Required public origin for resource metadata and host validation. Non-loopback origins require HTTPS on port 443."),
	listenHost: setting("SPELLKAVE_MCP_LISTEN_HOST", `Listener host. Defaults to \`${PLAYER_MCP_DEFAULT_HOST}\` and is fixed to that host in loopback mode.`),
	listenPort: setting("SPELLKAVE_MCP_LISTEN_PORT", `Listener port. Defaults to \`${PLAYER_MCP_DEFAULT_PORT}\` and is fixed to that port for non-loopback origins.`),
	worldUrl: setting("SPELLKAVE_MCP_WORLD_URL", `Required world base URL. Must be \`${PLAYER_MCP_WORLD_URL}\` in loopback mode and an absolute HTTP(S) URL in network-policy mode.`),
	catalog: setting("SPELLKAVE_WORLD_CATALOG", "Required path to the world catalog."),
	issuer: setting("WORKOS_ISSUER", "Required OAuth token issuer."),
	workosKey: setting("WORKOS_API_KEY", "Enables last-sign-out checks against WorkOS user metadata."),
	workosBaseUrl: setting("WORKOS_API_BASE_URL", "Overrides the WorkOS API base URL for last-sign-out checks."),
	apiOrigin: setting("SPELLKAVE_API_ORIGIN", `API-origin value parsed by the configuration loader. This gateway does not serve account API routes. Defaults to \`${PLAYER_MCP_DEFAULT_API_ORIGIN}\`.`),
	allowedOrigins: setting("SPELLKAVE_MCP_ALLOWED_ORIGIN_HOSTNAMES", "Comma-separated browser origin hostnames. The canonical hostname and Spellkave website origins are always included."),
	forwardedHeaders: setting("SPELLKAVE_MCP_TRUST_FORWARDED_HEADERS", "Set to `true` to trust forwarded headers subject to the gateway host checks."),
	transcripts: setting("SPELLKAVE_MCP_PUBLIC_TRANSCRIPT_DIR", "Directory for public transcript recording. An empty value disables recording."),
	keepalive: setting("SPELLKAVE_MCP_KEEPALIVE_MS", `Connection keepalive interval in milliseconds. Defaults to ${PLAYER_MCP_DEFAULT_KEEPALIVE_MS}.`),
	mapsUrl: setting("SPELLKAVE_MAPS_URL", "Maps application base URL used for map result links."),
	imageTag: setting("SPELLKAVE_IMAGE_TAG", "Deployment revision reported by the MCP server and included in gateway feedback."),
	worldAssets: setting("SPELLKAVE_MCP_WORLD_ASSETS_ROOT", "World map asset directory override."),
	feedbackApp: setting("SPELLKAVE_FEEDBACK_APP_ENV", "Path to a GitHub App settings file for feedback. An empty value uses an in-memory sink."),
	stateHome: setting("XDG_STATE_HOME", "State root for default gateway run-event and status paths. Defaults to `~/.local/state`."),
	runEventsPath: setting("SPELLKAVE_MCP_RUN_EVENTS_PATH", "Overrides the gateway JSONL run-event file path."),
	statusPath: setting("SPELLKAVE_MCP_STATUS_PATH", "Overrides the gateway status snapshot path."),
} as const;

export const localEnvironment = {
	toolLoading: setting(AUTHOR_TOOL_LOADING_ENV, "AUTHOR tool loading when `--tool-loading` is omitted: `all` (default) or `on-demand`. `on-demand` lists the core tools and `spellkave_load_tools`; the other AUTHOR tools stay disabled until it loads their group."),
	profile: setting("SPELLKAVE_PLAYER_PROFILE", "Profile name when `--profile` is omitted. If both are absent, the worktree must contain exactly one profile."),
	feedbackRepo: setting("SPELLKAVE_FEEDBACK_GH_REPO", "GitHub repository for feedback through the local `gh` CLI, with JSONL fallback."),
	imageTag: gatewayEnvironment.imageTag,
} as const;

export const feedbackAppSettings = {
	repository: setting("GITHUB_REPO", "Repository for submitted issues, as `owner/name`."),
	appId: setting("APP_ID", "GitHub App ID."),
	installationId: setting("APP_INSTALLATION_ID", "GitHub App installation ID."),
	privateKeyFile: setting("APP_PRIVATE_KEY_FILE", "Path to the GitHub App private key."),
} as const;

export const LOCAL_TOOL_LOADING_OPTION = {
	flag: "--tool-loading",
	description: "Selects AUTHOR tool loading: `all` (default) lists every tool; `on-demand` starts with the core tools and a loader for the other groups.",
} as const;

export const LOCAL_PROFILE_OPTION = {
	flag: "--profile",
	description: "Selects the persona profile used for the stdio session.",
} as const;
