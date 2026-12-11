// Entry for `bin/spellkave-player-mcp-local.js`: stdio transport, stderr for
// every human line (stdout is the MCP wire). `--profile <name>` picks the
// persona; otherwise `SPELLKAVE_PLAYER_PROFILE`, otherwise the single profile
// under the worktree's `.local/profiles/` (sk-jay0.7.170).

import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { createLocalPlayerMcp, LocalPlayerMcpUsageError } from "./local.ts";
import { LOCAL_PROFILE_OPTION, LOCAL_TOOL_LOADING_OPTION } from "./program-config.ts";

const USAGE = "spellkave-player-mcp-local [--profile <name>] [--tool-loading all|on-demand]";

function parseArgs(argv: readonly string[]): { profileName?: string; toolLoading?: string } {
	const out: { profileName?: string; toolLoading?: string } = {};
	for (let i = 0; i < argv.length; i += 1) {
		const arg = argv[i];
		if (arg === LOCAL_TOOL_LOADING_OPTION.flag) {
			const value = argv[i + 1];
			if (value === undefined || value.startsWith("--")) {
				throw new LocalPlayerMcpUsageError("--tool-loading needs all or on-demand");
			}
			out.toolLoading = value;
			i += 1;
		} else if (arg?.startsWith(`${LOCAL_TOOL_LOADING_OPTION.flag}=`)) {
			out.toolLoading = arg.slice(LOCAL_TOOL_LOADING_OPTION.flag.length + 1);
			if (out.toolLoading === "") throw new LocalPlayerMcpUsageError("--tool-loading needs all or on-demand");
		} else if (arg === LOCAL_PROFILE_OPTION.flag) {
			const value = argv[i + 1];
			if (value === undefined || value.startsWith("--")) {
				throw new LocalPlayerMcpUsageError("--profile needs a persona profile name");
			}
			out.profileName = value;
			i += 1;
		} else if (arg?.startsWith(`${LOCAL_PROFILE_OPTION.flag}=`)) {
			out.profileName = arg.slice(LOCAL_PROFILE_OPTION.flag.length + 1);
		} else {
			throw new LocalPlayerMcpUsageError(
				`unknown argument '${arg}' — usage: ${USAGE}`,
			);
		}
	}
	return out;
}

async function main(): Promise<void> {
	if (process.argv.includes("--help")) {
		console.log(`Usage: ${USAGE}\nStart the stdio MCP transport for a local persona.`);
		return;
	}
	const args = parseArgs(process.argv.slice(2));
	const { server, resolved, feedbackPath } = await createLocalPlayerMcp(args);
	process.stderr.write(
		`spellkave-player-mcp-local: profile '${resolved.profileName}' (${resolved.profilePath}) -> ` +
			`${resolved.binding.url} db=${resolved.binding.db} actor=${resolved.binding.actorId}; ` +
			`feedback -> ${feedbackPath}\n`,
	);
	await server.connect(new StdioServerTransport());
}

main().catch((error: unknown) => {
	const message = error instanceof Error ? error.message : String(error);
	process.stderr.write(`spellkave-player-mcp-local: ${message}\n`);
	process.exit(error instanceof LocalPlayerMcpUsageError ? 2 : 1);
});
