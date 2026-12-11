import { spawn, type ChildProcess } from "node:child_process";
import { createRequire } from "node:module";
import { constants } from "node:os";
import { withOperationInvocation, type CliInvocationPorts } from "@spellkave/cli-plugin";
import type { ToolLoadingMode } from "@spellkave/tool-contracts";
import { OperationError } from "@spellkave/tool-contracts/operation";
import { UsageError } from "./args.ts";

export type AgentRole = "dm" | "player";

export const AGENT_HELP = `sk agent <dm|player> [<profile>] [--model <provider/model>] [--tool-loading <all|on-demand>] [--local-publisher] [--print-command] [-- <extra pi args>]

Start pi with the installed host role extension and the full role lock-down flags.
The profile is a normal sk persona name; --profile <name> is an equivalent spelling.
Omit it to use the extension's normal profile resolution. Publishing a local world
creates an AUTHOR profile; use the name reported by your world plugin. List profiles
with sk config get-contexts, then run: sk agent dm <author-profile>.
--local-publisher is DM-only and still requires the extension's loopback checks.
DM starts with core tools and a loader (on-demand). Override with --tool-loading,
author.tool-loading, or SPELLKAVE_AUTHOR_TOOL_LOADING; the flag wins. Both modes
are passed explicitly to pi. Player always uses its full authorized roster.
--print-command prints shell-quoted argv without starting pi or reading credentials.
SK_PI_BINARY selects the executable; otherwise the OS resolves pi normally.
Install @earendil-works/pi-coding-agent with support for the lock-down flags.
Extra pi arguments follow --. Extensions, tool selection, resource/trust enabling,
role/profile overrides, and credential arguments are refused. Keep authentication
in pi's credential store or environment. The child exit code is returned;
Ctrl-C uses sk's shared invocation handling (a second interrupt forces exit 130).`;

const LOCKDOWN = [
	"--no-approve", "--no-builtin-tools", "--no-extensions", "--no-mcp",
	"--no-skills", "--no-context-files", "--no-prompt-templates",
] as const;
const REFUSED = new Set([
	"-e", "--extension", "-t", "--tools", "-a", "--approve",
	"--builtin-tools", "--extensions", "--mcp", "--skills", "--skill",
	"--context-files", "--prompt-templates", "--prompt-template",
	"--sk-local-publisher", "--sk-profile", "--profile", "--sk-tool-loading",
	// An exact command preview must never disclose command-line credentials.
	"--api-key", "--token", "--bearer-token", "--connect-token",
]);

export interface AgentArgvOptions {
	readonly role: AgentRole;
	readonly extension: string;
	readonly profile?: string;
	readonly model?: string;
	readonly localPublisher?: boolean;
	/** DM mode, passed explicitly to Pi; defaults to on-demand for this launcher. */
	readonly toolLoading?: ToolLoadingMode;
	readonly extraArgs?: readonly string[];
}

/** Pure pi argv construction; callers resolve the extension through their installation. */
export function buildAgentArgv(options: AgentArgvOptions): string[] {
	if (options.role !== "dm" && options.role !== "player") throw new UsageError("sk agent: expected dm or player.");
	if (options.localPublisher && options.role !== "dm") throw new UsageError("sk agent: --local-publisher requires dm.");
	const extras = options.extraArgs ?? [];
	for (const token of extras) {
		const flag = token.split("=", 1)[0]!;
		if (REFUSED.has(flag) || (token.includes("=") && LOCKDOWN.some(disabled => disabled === flag))) {
			// Do not echo arbitrary arguments: they may contain credentials.
			throw new UsageError("sk agent: extra pi arguments cannot override role lock-down/profile or supply credentials.");
		}
	}
	return [
		"-e", options.extension, ...LOCKDOWN, "--tools", "spellkave_*",
		...(options.profile === undefined ? [] : ["--sk-profile", options.profile]),
		...(options.model === undefined ? [] : ["--model", options.model]),
		...(options.localPublisher ? ["--sk-local-publisher"] : []),
		...(options.role === "dm" ? ["--sk-tool-loading", options.toolLoading ?? "on-demand"] : []), ...extras,
	];
}

/** Resolve package exports from this CLI installation, without importing the extension. */
export function resolveAgentExtension(role: AgentRole): string {
	try { return createRequire(import.meta.url).resolve(`@spellkave/host/pi-tools/${role}`); }
	catch { throw new OperationError("configuration", "sk agent: role extension unavailable. Reinstall the matching @spellkave/host package with pi-tools exports."); }
}

interface AgentCommandOptions {
	role: AgentRole;
	profile?: string;
	model?: string;
	localPublisher?: boolean;
	printCommand?: boolean;
	toolLoading?: ToolLoadingMode;
	extraArgs: string[];
}

function parseAgentArgs(args: readonly string[], profile?: string): AgentCommandOptions {
	const role = args[0];
	if (role !== "dm" && role !== "player") throw new UsageError(AGENT_HELP);
	const result: AgentCommandOptions = { role, profile, extraArgs: [] };
	for (let i = 1; i < args.length; i++) {
		const token = args[i]!;
		if (token === "--") { result.extraArgs = args.slice(i + 1); break; }
		const eq = token.indexOf("="), flag = eq < 0 ? token : token.slice(0, eq);
		if (flag === "--profile" || flag === "--model" || flag === "--tool-loading") {
			const value = eq < 0 ? args[++i] : token.slice(eq + 1);
			if (!value || value.startsWith("-")) throw new UsageError(`sk agent: ${flag} requires a value.`);
			if (flag === "--profile") {
				if (result.profile !== undefined) throw new UsageError("sk agent: specify the profile once.");
				result.profile = value;
			} else if (flag === "--tool-loading") {
				if (result.toolLoading !== undefined) throw new UsageError("sk agent: specify tool loading once.");
				if (value !== "all" && value !== "on-demand") throw new UsageError("sk agent: --tool-loading must be all or on-demand.");
				result.toolLoading = value;
			} else {
				if (result.model !== undefined) throw new UsageError("sk agent: specify the model once.");
				result.model = value;
			}
		} else if (token === "--local-publisher") result.localPublisher = true;
		else if (token === "--print-command") result.printCommand = true;
		else if (!token.startsWith("-") && result.profile === undefined) result.profile = token;
		else throw new UsageError("sk agent: unexpected argument. Use -- before extra pi arguments.");
	}
	if (result.role === "player" && result.toolLoading !== undefined) throw new UsageError("sk agent: --tool-loading requires dm.");
	return result;
}

/** Only the process boundary is injected; tests never need a real pi executable. */
export interface AgentLaunchPorts {
	readonly spawn?: (binary: string, args: readonly string[], options: { stdio: "inherit" }) => ChildProcess;
	readonly resolveExtension?: (role: AgentRole) => string;
}

function shellQuote(value: string): string {
	return `'${value.replaceAll("'", "'\\''")}'`;
}

export async function runAgentCommand(
	args: readonly string[], io: { out(line: string): void; err(line: string): void },
	options: {
		profile?: string;
		/** Validated only for dm, where it is used: a bad value is a usage error there and ignored for player. */
		toolLoading?: () => ToolLoadingMode;
		env: NodeJS.ProcessEnv; ports?: AgentLaunchPorts; invocation?: CliInvocationPorts;
	},
): Promise<number> {
	const args0 = parseAgentArgs(args, options.profile);
	const parsed = { ...args0, toolLoading: args0.role === "dm" ? args0.toolLoading ?? options.toolLoading?.() ?? "on-demand" : undefined };
	// Validate extras before resolving packages or acquiring any process resources.
	buildAgentArgv({ ...parsed, extension: "" });
	const extension = (options.ports?.resolveExtension ?? resolveAgentExtension)(parsed.role);
	const argv = buildAgentArgv({ ...parsed, extension });
	const binary = options.env.SK_PI_BINARY || "pi";
	if (parsed.printCommand) { io.out([binary, ...argv].map(shellQuote).join(" ")); return 0; }
	return withOperationInvocation({
		...options.invocation, stderr: line => io.err(line),
		open: () => undefined, close: () => {},
	}, async () => new Promise<number>((resolve, reject) => {
		const failure = () => reject(new OperationError("process", "sk agent: could not start pi. Install @earendil-works/pi-coding-agent or set SK_PI_BINARY to its executable."));
		try {
			// No abort signal or explicit kill: terminal SIGINT reaches pi naturally.
			const child = (options.ports?.spawn ?? spawn)(binary, argv, { stdio: "inherit" });
			child.once("error", failure);
			child.once("close", (code, signal) => resolve(code ?? (signal ? 128 + constants.signals[signal] : 1)));
		} catch { failure(); }
	}));
}
