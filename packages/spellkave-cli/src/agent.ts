import { spawn, type ChildProcess, type StdioOptions } from "node:child_process";
import { closeSync, openSync, statSync, unlinkSync, writeSync } from "node:fs";
import { createRequire } from "node:module";
import { constants } from "node:os";
import { withOperationInvocation, type CliInvocationPorts } from "@spellkave/cli-plugin";
import type { ToolLoadingMode } from "@spellkave/tool-contracts";
import { OperationError } from "@spellkave/tool-contracts/operation";
import { UsageError } from "./args.ts";

export type AgentRole = "dm" | "player" | "tester";
export type AgentCut = "strict" | "wide";

export const AGENT_HELP = `sk agent <dm|player> [<profile>] [--model <provider/model>] [--tool-loading <all|on-demand>] [--owner] [--print-command] [-- <extra pi args>]
sk agent tester [--cut <strict|wide>] [--model <provider/model>] [--print-command] [-- <extra pi args>]
sk agent <role> --headless --brief <file> [--transcript <file>] [--max-turns <n> [--max-tokens <n>]] [--max-seconds <n>] [role options]

Start pi with the installed role extension and the role's lock-down flags.

dm and player act in a world. The profile is a normal sk persona name;
--profile <name> is an equivalent spelling. Omit it to use the extension's normal
profile resolution. Publishing a local world creates an AUTHOR profile; use the
name reported by your world plugin. List profiles with sk config get-contexts,
then run: sk agent dm <author-profile>.
--owner is DM-only: the world must report you as publisher or assigned owner.
--local-publisher is a deprecated alias of --owner, removed next release; hosted worlds work too.
DM starts with core tools and a loader (on-demand). Override with --tool-loading,
author.tool-loading, or SPELLKAVE_AUTHOR_TOOL_LOADING; the flag wins. Both modes
are passed explicitly to pi. Player always uses its full authorized roster.

tester is a fresh agent that uses sk like a new user. It gets no profile, world
or credential from sk agent. --cut strict (default): its one tool runs an sk
command, without a shell. --cut wide: pi's read, bash, edit and write tools plus
that sk tool. Neither cut is a sandbox: it runs under your account.

--headless runs pi once, without the terminal UI, on the text in --brief. The
JSON event stream goes to stdout, or to a new --transcript file. sk returns pi's
exit code; pi can exit 0 after a failed model call, so check the transcript.
Limits bound a headless run. --max-seconds stops pi at that wall-clock time,
also inside a turn. --max-turns and --max-tokens are checked between turns:
when pi starts a turn after the completed turns or the sum of the
provider-reported tokens of its answers reached the limit, sk stops it. pi may
already have sent that turn's model request, and compaction is not counted.
--max-tokens requires --max-turns, because a provider may report no usage;
sk then warns once. Output passes through byte for byte; pi's first line stays
first and a {"type":"sk_limits"} line follows it. A stop ends the output with
a {"type":"sk_limit"} line naming the limit, and sk exits with code 4; that
line, not the code alone, proves the stop, since pi can exit 4 too. sk sends
SIGTERM to pi's process group and, if pi still runs after 5 seconds, SIGKILL;
background jobs that a tool started in its own group can survive. A signal to
sk is forwarded to pi's group with the same deadline. --max-seconds is at most
2147483.
sk also stops pi when its output can no longer be written.

--print-command prints shell-quoted argv without starting pi or reading credentials.
SK_PI_BINARY selects the executable; otherwise the OS resolves pi normally.
Install @earendil-works/pi-coding-agent with support for the lock-down flags.
Extra pi arguments follow --. Extensions, tool selection, resource/trust enabling,
role/profile overrides, and credential arguments are refused. Keep authentication
in pi's credential store or environment. The child exit code is returned;
Ctrl-C uses sk's shared invocation handling (a second interrupt forces exit 130;
in a limited headless run sk first sends SIGKILL to pi's process group).`;

/** Nothing from the user's own pi setup or from the project is loaded. */
const ISOLATION = ["--no-extensions", "--no-mcp", "--no-skills", "--no-context-files", "--no-prompt-templates"] as const;
const LOCKDOWN = ["--no-approve", "--no-builtin-tools", ...ISOLATION] as const;

type RoleOption = "profile" | "owner" | "local-publisher" | "tool-loading" | "cut";

/** A role is data. The extension is the host export \`@spellkave/host/pi-tools/<role>\`. */
interface RoleSpec {
	/** pi flags that fix the tool set, per cut. The first cut is the default. */
	readonly cuts: Readonly<Partial<Record<AgentCut, readonly string[]>>>;
	readonly options: readonly RoleOption[];
	/** Fixed system prompt; dm and player set theirs inside the extension. */
	readonly brief?: Readonly<Partial<Record<AgentCut, { system: string; rules: string }>>>;
	/** The extension runs the sk CLI and must be told which one. */
	readonly runsSk?: boolean;
}

const TESTER_SYSTEM = "You are testing Spellkave as a new user who has only the sk command line and its published help. Do the task in the user's message. Learn what you need from `sk help` and `sk docs`.";
const TESTER_REPORT = "Do not ask for help; nobody can answer. When you are done or stuck, report what you did, whether it worked, and what was missing or confusing.";

export const AGENT_ROLES: Readonly<Record<AgentRole, RoleSpec>> = {
	dm: {
		cuts: { strict: [...LOCKDOWN, "--tools", "spellkave_*"] },
		options: ["profile", "owner", "local-publisher", "tool-loading"],
	},
	player: {
		cuts: { strict: [...LOCKDOWN, "--tools", "spellkave_*"] },
		options: ["profile"],
	},
	tester: {
		cuts: {
			strict: [...LOCKDOWN, "--tools", "sk"],
			wide: ["--no-approve", ...ISOLATION, "--tools", "read,bash,edit,write,sk"],
		},
		options: ["cut"],
		// Both prompt flags are set so that pi does not pick up SYSTEM.md or APPEND_SYSTEM.md.
		brief: {
			strict: { system: TESTER_SYSTEM, rules: `Your only tool is sk. It runs one sk command from an argv array, without a shell. ${TESTER_REPORT}` },
			wide: { system: TESTER_SYSTEM, rules: `You have a shell, file tools, and the sk tool. ${TESTER_REPORT}` },
		},
		runsSk: true,
	},
};

const isRole = (value: unknown): value is AgentRole => typeof value === "string" && Object.hasOwn(AGENT_ROLES, value);
/** Roles that offer an option, for error messages. */
const rolesWith = (option: RoleOption) => Object.entries(AGENT_ROLES).filter(([, spec]) => spec.options.includes(option)).map(([name]) => name).join(" or ");

const REFUSED = new Set([
	"-e", "--extension", "-t", "--tools", "-a", "--approve",
	"--builtin-tools", "--extensions", "--mcp", "--skills", "--skill",
	"--context-files", "--prompt-templates", "--prompt-template",
	"--sk-owner", "--sk-local-publisher", "--sk-profile", "--profile", "--sk-tool-loading", "--sk-cli",
	// An exact command preview must never disclose command-line credentials.
	"--api-key", "--token", "--bearer-token", "--connect-token",
]);
/** A headless run owns pi's output and session flags. */
const REFUSED_HEADLESS = new Set(["-p", "--print", "--mode", "--no-session", "--session", "--session-id", "-c", "--continue", "-r", "--resume", "--fork"]);

export interface AgentArgvOptions {
	readonly role: AgentRole;
	readonly extension: string;
	/** Tester only; defaults to strict. */
	readonly cut?: AgentCut;
	/** Tester only: the argv that starts the sk CLI. */
	readonly skCommand?: readonly string[];
	/** Run once without the terminal UI, with this file as the prompt. */
	readonly headless?: { readonly brief: string };
	readonly profile?: string;
	readonly model?: string;
	readonly owner?: boolean;
	/** Deprecated alias of owner, removed next release. */
	readonly localPublisher?: boolean;
	/** DM mode, passed explicitly to Pi; defaults to on-demand for this launcher. */
	readonly toolLoading?: ToolLoadingMode;
	readonly extraArgs?: readonly string[];
}

/** Pure pi argv construction; callers resolve the extension through their installation. */
export function buildAgentArgv(options: AgentArgvOptions): string[] {
	if (!isRole(options.role)) throw new UsageError("sk agent: expected dm, player or tester.");
	const spec = AGENT_ROLES[options.role];
	const need = (given: boolean, option: RoleOption) => {
		if (given && !spec.options.includes(option)) throw new UsageError(`sk agent: --${option} requires ${rolesWith(option)}.`);
	};
	need(options.owner === true, "owner");
	need(options.localPublisher === true, "local-publisher");
	need(options.profile !== undefined, "profile");
	need(options.cut !== undefined, "cut");
	const cut = options.cut ?? "strict";
	const flags = spec.cuts[cut];
	if (!flags) throw new UsageError("sk agent: --cut must be strict or wide.");
	const extras = options.extraArgs ?? [];
	for (const token of extras) {
		const flag = token.split("=", 1)[0]!;
		if (REFUSED.has(flag) || (token.includes("=") && LOCKDOWN.some(disabled => disabled === flag))) {
			// Do not echo arbitrary arguments: they may contain credentials.
			throw new UsageError("sk agent: extra pi arguments cannot override role lock-down/profile or supply credentials.");
		}
		if (options.headless && REFUSED_HEADLESS.has(flag)) throw new UsageError("sk agent: --headless sets pi's mode and session flags itself.");
	}
	const brief = spec.brief?.[cut];
	return [
		"-e", options.extension, ...flags,
		...(brief ? ["--system-prompt", brief.system, "--append-system-prompt", brief.rules] : []),
		...(options.profile === undefined ? [] : ["--sk-profile", options.profile]),
		...(options.model === undefined ? [] : ["--model", options.model]),
		...(options.owner || options.localPublisher ? ["--sk-owner"] : []),
		...(spec.options.includes("tool-loading") ? ["--sk-tool-loading", options.toolLoading ?? "on-demand"] : []),
		...(spec.runsSk && options.skCommand ? ["--sk-cli", JSON.stringify(options.skCommand)] : []),
		...(options.headless ? ["--print", "--mode", "json", "--no-session", `@${options.headless.brief}`] : []),
		...extras,
	];
}

/** Resolve package exports from this CLI installation, without importing the extension. */
export function resolveAgentExtension(role: AgentRole): string {
	try { return createRequire(import.meta.url).resolve(`@spellkave/host/pi-tools/${role}`); }
	catch { throw new OperationError("configuration", "sk agent: role extension unavailable. Reinstall the matching @spellkave/host package with pi-tools exports."); }
}

interface AgentCommandOptions {
	role: AgentRole;
	cut?: AgentCut;
	profile?: string;
	model?: string;
	owner?: boolean;
	localPublisher?: boolean;
	printCommand?: boolean;
	toolLoading?: ToolLoadingMode;
	headless?: boolean;
	brief?: string;
	transcript?: string;
	maxTurns?: number;
	maxTokens?: number;
	maxSeconds?: number;
	extraArgs: string[];
}

/** Exit code of a headless run that sk stopped at --max-turns or --max-tokens (3 is lint findings). */
export const AGENT_LIMIT_EXIT = 4;
/** How long pi may shut down after SIGTERM before sk sends SIGKILL. */
export const AGENT_LIMIT_GRACE_MS = 5_000;

const VALUE_FLAGS = new Set(["--profile", "--model", "--tool-loading", "--cut", "--brief", "--transcript", "--max-turns", "--max-tokens", "--max-seconds"]);
/** The flags that bound a headless run; the pi roles guide names exactly these. */
export const LIMIT_FLAGS: ReadonlySet<string> = new Set(["--max-turns", "--max-tokens", "--max-seconds"]);

function parseAgentArgs(args: readonly string[], profile?: string): AgentCommandOptions {
	const role = args[0];
	if (!isRole(role)) throw new UsageError(AGENT_HELP);
	const spec = AGENT_ROLES[role];
	const result: AgentCommandOptions = { role, profile, extraArgs: [] };
	for (let i = 1; i < args.length; i++) {
		const token = args[i]!;
		if (token === "--") { result.extraArgs = args.slice(i + 1); break; }
		const eq = token.indexOf("="), flag = eq < 0 ? token : token.slice(0, eq);
		if (VALUE_FLAGS.has(flag)) {
			const value = eq < 0 ? args[++i] : token.slice(eq + 1);
			if (value && LIMIT_FLAGS.has(flag) && /^-\d/.test(value)) throw new UsageError(`sk agent: ${flag} must be a positive whole number.`);
			if (!value || value.startsWith("-")) throw new UsageError(`sk agent: ${flag} requires a value.`);
			const once = (current: string | undefined, name: string) => {
				if (current !== undefined) throw new UsageError(`sk agent: specify ${name} once.`);
				return value;
			};
			if (flag === "--profile") result.profile = once(result.profile, "the profile");
			else if (flag === "--model") result.model = once(result.model, "the model");
			else if (flag === "--brief") result.brief = once(result.brief, "the brief");
			else if (flag === "--transcript") result.transcript = once(result.transcript, "the transcript");
			else if (LIMIT_FLAGS.has(flag)) {
				const limit = Number(value);
				if (!/^\d+$/.test(value) || !Number.isSafeInteger(limit) || limit < 1) throw new UsageError(`sk agent: ${flag} must be a positive whole number.`);
				const key = flag === "--max-turns" ? "maxTurns" : flag === "--max-tokens" ? "maxTokens" : "maxSeconds";
				// Node timers hold at most 2^31 - 1 ms; a larger delay would fire at once.
				if (key === "maxSeconds" && limit > MAX_AGENT_SECONDS) throw new UsageError(`sk agent: --max-seconds must be at most ${MAX_AGENT_SECONDS}.`);
				if (result[key] !== undefined) throw new UsageError(`sk agent: specify ${flag} once.`);
				result[key] = limit;
			}
			else if (flag === "--cut") {
				once(result.cut, "the cut");
				if (value !== "strict" && value !== "wide") throw new UsageError("sk agent: --cut must be strict or wide.");
				result.cut = value;
			} else {
				once(result.toolLoading, "tool loading");
				if (value !== "all" && value !== "on-demand") throw new UsageError("sk agent: --tool-loading must be all or on-demand.");
				result.toolLoading = value;
			}
		} else if (token === "--owner") result.owner = true;
		else if (token === "--local-publisher") result.localPublisher = true;
		else if (token === "--print-command") result.printCommand = true;
		else if (token === "--headless") result.headless = true;
		else if (!token.startsWith("-") && result.profile === undefined) result.profile = token;
		else throw new UsageError("sk agent: unexpected argument. Use -- before extra pi arguments.");
	}
	if (result.toolLoading !== undefined && !spec.options.includes("tool-loading")) throw new UsageError(`sk agent: --tool-loading requires ${rolesWith("tool-loading")}.`);
	if (result.headless && result.brief === undefined) throw new UsageError("sk agent: --headless requires --brief <file>.");
	const limited = result.maxTurns !== undefined || result.maxTokens !== undefined || result.maxSeconds !== undefined;
	if (!result.headless && (result.brief !== undefined || result.transcript !== undefined || limited))
		throw new UsageError("sk agent: --brief, --transcript and the --max-* limits require --headless.");
	if (result.maxTokens !== undefined && result.maxTurns === undefined)
		throw new UsageError("sk agent: --max-tokens requires --max-turns, because a provider may report no token usage.");
	return result;
}

/** World selection and credentials that a role without a profile must not inherit. */
const WORLD_ENV = [
	"SPELLKAVE_URL", "SPELLKAVE_DB", "SPELLKAVE_ACTOR", "SPELLKAVE_CONNECT_TOKEN",
	"SPELLKAVE_SESSION_BINDING", "SPELLKAVE_SESSION_SOCKET", "SPELLKAVE_SESSION_TOKEN", "SPELLKAVE_SESSION_LEASE_EXPIRES_AT",
];

/** Host preflight and the process boundary are injectable; tests need no world or pi executable. */
export interface AgentLaunchPorts {
	/** Shared host check; command previews never invoke it. */
	readonly verifyOwner?: (options: { profile?: string; env: NodeJS.ProcessEnv; signal: AbortSignal }) => Promise<void>;
	readonly spawn?: (binary: string, args: readonly string[], options: { stdio: StdioOptions; env?: NodeJS.ProcessEnv; detached?: boolean }) => ChildProcess;
	/** Where a limited run without a transcript writes; defaults to process.stdout. */
	readonly stdout?: NodeJS.WritableStream;
	readonly resolveExtension?: (role: AgentRole) => string;
	/** SIGTERM-to-SIGKILL grace after a limit stop; tests shorten it. */
	readonly limitGraceMs?: number;
	/** How to start this same sk again; defaults to the running Node and CLI entry. */
	readonly skCommand?: () => readonly string[];
}

function runningSk(): string[] {
	return [process.execPath, ...process.execArgv, process.argv[1]!];
}

function shellQuote(value: string): string {
	return `'${value.replaceAll("'", "'\\''")}'`;
}

function checkBrief(path: string): void {
	let usable = false;
	try { const info = statSync(path); usable = info.isFile() && info.size > 0; } catch { /* reported below */ }
	if (!usable) throw new UsageError("sk agent: --brief must name a readable, non-empty file.");
}

/** A new private file; an existing file is never overwritten. */
function createTranscript(path: string): number {
	try { return openSync(path, "wx", 0o600); }
	catch { throw new UsageError("sk agent: could not create the transcript. Name a new file in an existing directory."); }
}

export async function runAgentCommand(
	args: readonly string[], io: { out(line: string): void; err(line: string): void },
	options: {
		profile?: string;
		/** Validated only for dm, where it is used: a bad value is a usage error there and ignored for other roles. */
		toolLoading?: () => ToolLoadingMode;
		env: NodeJS.ProcessEnv; ports?: AgentLaunchPorts; invocation?: CliInvocationPorts;
	},
): Promise<number> {
	const args0 = parseAgentArgs(args, options.profile);
	const spec = AGENT_ROLES[args0.role];
	if (args0.localPublisher) io.err("--local-publisher is deprecated; use --owner. The alias will be removed next release.");
	const parsed = {
		...args0,
		toolLoading: spec.options.includes("tool-loading") ? args0.toolLoading ?? options.toolLoading?.() ?? "on-demand" : undefined,
		headless: args0.headless ? { brief: args0.brief! } : undefined,
	};
	// Validate extras before resolving packages or acquiring any process resources.
	buildAgentArgv({ ...parsed, extension: "" });
	if (options.env.SK_AGENT_TOOL && !parsed.printCommand) throw new UsageError("sk agent: the tester's sk tool cannot start another agent.");
	const extension = (options.ports?.resolveExtension ?? resolveAgentExtension)(parsed.role);
	const argv = buildAgentArgv({ ...parsed, extension, skCommand: spec.runsSk ? (options.ports?.skCommand ?? runningSk)() : undefined });
	const binary = options.env.SK_PI_BINARY || "pi";
	if (parsed.printCommand) { io.out([binary, ...argv].map(shellQuote).join(" ")); return 0; }
	if (parsed.headless) checkBrief(parsed.headless.brief);
	let transcript: number | undefined;
	// pi's process group in a limited run; a forced exit must not leave it running.
	let groupLeader: number | undefined;
	const exit = options.invocation?.exit ?? ((status: 130) => process.exit(status));
	const env = spec.options.includes("profile") ? undefined
		: Object.fromEntries(Object.entries(options.env).filter(([name]) => !WORLD_ENV.includes(name)));
	try {
		return await withOperationInvocation({
			...options.invocation, stderr: line => io.err(line),
			// A second interrupt exits sk at once; end pi's group first, as nothing else will.
			exit: (status) => {
				if (groupLeader !== undefined) try { process.kill(-groupLeader, "SIGKILL"); } catch { /* the group is already empty */ }
				exit(status);
			},
			open: () => undefined, close: () => {},
		}, async (_resource, signal) => {
			if (parsed.owner || parsed.localPublisher) {
				const verify = options.ports?.verifyOwner ?? (await import("@spellkave/host/pi-tools")).verifyPiOwner;
				try { await verify({ profile: parsed.profile, env: options.env, signal }); }
				catch (error) { if (signal.aborted) throw new OperationError("aborted", "Operation cancelled."); throw error; }
			}
			if (signal.aborted) throw new OperationError("aborted", "Operation cancelled.");
			transcript = args0.transcript === undefined ? undefined : createTranscript(args0.transcript);
			// Headless: no stdin, because pi would prepend it to the brief. With a
			// limit, sk reads pi's events and passes every byte through.
			const limited = parsed.headless !== undefined && (args0.maxTurns !== undefined || args0.maxTokens !== undefined || args0.maxSeconds !== undefined);
			const stdio: StdioOptions = parsed.headless ? ["ignore", limited ? "pipe" : transcript ?? "inherit", "inherit"] : "inherit";
			// A limited pi leads its own process group, so a stop reaches its tools too.
			const group = limited && process.platform !== "win32";
			return new Promise<number>((resolve, reject) => {
				const failure = () => {
					if (args0.transcript !== undefined) try { unlinkSync(args0.transcript); } catch { /* keep the start error */ }
					reject(new OperationError("process", "sk agent: could not start pi. Install @earendil-works/pi-coding-agent or set SK_PI_BINARY to its executable."));
				};
				try {
					// No abort signal or explicit kill: terminal SIGINT reaches pi naturally.
					const start: NonNullable<AgentLaunchPorts["spawn"]> = options.ports?.spawn ?? ((command, argv, spawnOptions) => spawn(command, argv, spawnOptions));
					const child = start(binary, argv, { stdio, ...(env ? { env } : {}), ...(group ? { detached: true } : {}) });
					child.once("error", failure);
					if (group && child.pid !== undefined) groupLeader = child.pid;
					if (!limited) {
						child.once("close", (code, signal) => resolve(code ?? (signal ? 128 + constants.signals[signal] : 1)));
						return;
					}
					const output = transcript === undefined ? streamSink(options.ports?.stdout ?? process.stdout) : fileSink(transcript);
					limitWatch(child, {
						maxTurns: args0.maxTurns, maxTokens: args0.maxTokens, maxSeconds: args0.maxSeconds,
						graceMs: options.ports?.limitGraceMs, group, output, stderr: line => io.err(line),
					}).then((outcome) => {
						if (outcome.failed) reject(new OperationError("process", outcome.failed));
						else resolve(outcome.stopped ? AGENT_LIMIT_EXIT : outcome.code);
					});
				} catch { failure(); }
			});
		});
	} finally {
		if (transcript !== undefined) closeSync(transcript);
	}
}

/** Where a limited run writes; `write` returns false while the reader is behind. */
interface LimitSink {
	write(bytes: Uint8Array): boolean;
	onDrain(resume: () => void): void;
	onBroken(stop: (reason: string) => void): void;
}

function fileSink(fd: number): LimitSink {
	return {
		write(bytes) {
			for (let offset = 0; offset < bytes.length;) offset += writeSync(fd, bytes, offset);
			return true;
		},
		onDrain() {},
		onBroken() {},
	};
}

function streamSink(stream: NodeJS.WritableStream): LimitSink {
	let broken: ((reason: string) => void) | undefined;
	stream.on("error", (error: NodeJS.ErrnoException) => broken?.(`sk agent: stdout closed (${error.code ?? error.message}); stopped pi.`));
	return {
		write: (bytes) => stream.write(bytes),
		onDrain: (resume) => { stream.once("drain", resume); },
		onBroken: (stop) => { broken = stop; },
	};
}

/** Longest --max-seconds: Node timers hold at most 2^31 - 1 ms (about 24.8 days). */
const MAX_AGENT_SECONDS = Math.floor((2 ** 31 - 1) / 1000);

/** How long sk keeps reading pi's stdout after pi exited, for a child that still holds it. */
const AGENT_DRAIN_MS = 500;
/**
 * An absolute deadline after pi exited: then sk stops reading pi's stdout, and
 * gives what it already passed on the same time again to reach its reader.
 */
const AGENT_DRAIN_MAX_MS = 5_000;
const NEWLINE = 0x0a;

interface LimitOptions {
	readonly maxTurns?: number;
	readonly maxTokens?: number;
	readonly maxSeconds?: number;
	readonly graceMs?: number;
	readonly group: boolean;
	readonly output: LimitSink;
	readonly stderr: (line: string) => void;
}

interface LimitOutcome {
	/** pi's exit code, or 128 + signal. */
	readonly code: number;
	readonly stopped?: "turns" | "tokens" | "seconds";
	/** Why sk could not keep writing; sk stopped pi and fails. */
	readonly failed?: string;
}

/**
 * Passes pi's stdout through byte for byte and counts its JSON events. Stops pi
 * at --max-seconds at once, and at --max-turns or --max-tokens when pi starts a
 * turn after the limit was reached.
 */
function limitWatch(child: ChildProcess, options: LimitOptions): Promise<LimitOutcome> {
	const { maxTurns, maxTokens, maxSeconds, output, stderr } = options;
	const graceMs = options.graceMs ?? AGENT_LIMIT_GRACE_MS;
	const started = Date.now();
	let turns = 0, tokens = 0, turnUsage = false, warned = false, lines = 0, atLineStart = true;
	let stopped: LimitOutcome["stopped"], failed: string | undefined;
	let parts: Buffer[] = [];
	let kill: ReturnType<typeof setTimeout> | undefined, drain: ReturnType<typeof setTimeout> | undefined;
	let drainCap: ReturnType<typeof setTimeout> | undefined, flushCap: ReturnType<typeof setTimeout> | undefined;
	let pending = false, ending = false;
	const limits = {
		...(maxTurns === undefined ? {} : { max_turns: maxTurns }),
		...(maxTokens === undefined ? {} : { max_tokens: maxTokens }),
		...(maxSeconds === undefined ? {} : { max_seconds: maxSeconds }),
	};
	const seconds = () => Math.round((Date.now() - started) / 100) / 10;

	const signal = (name: NodeJS.Signals) => {
		if (options.group && child.pid !== undefined) {
			try { process.kill(-child.pid, name); return; } catch { /* the group is gone; try pi itself */ }
		}
		try { child.kill(name); } catch { /* already gone */ }
	};
	const terminate = (name: NodeJS.Signals = "SIGTERM") => {
		if (kill !== undefined) { signal(name); return; }
		signal(name);
		// pi closes its world connection on SIGTERM; a hung pi is killed.
		kill = setTimeout(() => signal("SIGKILL"), graceMs);
		kill.unref?.();
	};
	const fail = (reason: string) => {
		if (failed !== undefined) return;
		failed = reason;
		terminate();
		// The reader is gone: its drain never comes, and sk drops pi's bytes from now on.
		pending = false;
		if (flushed) { flushed(); return; }
		if (child.stdout?.isPaused()) { child.stdout.resume(); armDrain(); }
	};
	output.onBroken(fail);
	let exited: { code: number | null; name: NodeJS.Signals | null } | undefined;
	let finishAfterDrain: () => void = () => {};
	let endDrain: () => void = () => {};
	/** Set while the run waits for sk's own output to reach its reader. */
	let flushed: (() => void) | undefined;
	const disarmDrain = () => { if (drain !== undefined) { clearTimeout(drain); drain = undefined; } };
	/** Restart the post-exit drain window; never while sk holds pi's pipe back. */
	const armDrain = () => {
		disarmDrain();
		if (exited === undefined || ending || child.stdout?.isPaused()) return;
		drain = setTimeout(() => finishAfterDrain(), AGENT_DRAIN_MS);
	};
	const write = (bytes: Uint8Array) => {
		if (failed !== undefined || bytes.length === 0) return;
		let ok: boolean;
		try { ok = output.write(bytes); } catch (error) {
			fail(`sk agent: could not write the output (${(error as NodeJS.ErrnoException).code ?? String(error)}); stopped pi.`);
			return;
		}
		atLineStart = bytes[bytes.length - 1] === NEWLINE;
		if (!ok && !pending) {
			pending = true;
			if (child.stdout && !ending) child.stdout.pause();
			disarmDrain();
			output.onDrain(() => {
				pending = false;
				if (flushed) { flushed(); return; }
						child.stdout?.resume();
				armDrain();
			});
		}
	};
	/** An sk line, always on a line of its own. */
	const record = (event: object) => write(Buffer.from(`${atLineStart ? "" : "\n"}${JSON.stringify(event)}\n`));
	const stop = (limit: NonNullable<LimitOutcome["stopped"]>, max: number) => {
		// A run whose pi already exited finished on its own; it is not a limit stop.
		if (stopped !== undefined || failed !== undefined || exited !== undefined) return;
		stopped = limit;
		stderr(`sk agent: stopped pi after ${turns} turns, ${tokens} tokens and ${seconds()} s (--max-${limit} ${max}).`);
		terminate();
	};
	const handle = (bytes: Buffer) => {
		if (++lines === 1) record({ type: "sk_limits", ...limits });
		if (stopped !== undefined) return;
		let event: { type?: unknown; message?: { role?: unknown; usage?: { totalTokens?: unknown } } };
		try { event = JSON.parse(bytes.toString("utf8")); } catch { return; }
		if (event?.type === "turn_start") {
			turnUsage = false;
			if (maxTurns !== undefined && turns >= maxTurns) stop("turns", maxTurns);
			else if (maxTokens !== undefined && tokens >= maxTokens) stop("tokens", maxTokens);
		} else if (event?.type === "message_end" && event.message?.role === "assistant") {
			const used = event.message.usage?.totalTokens;
			if (typeof used === "number" && Number.isFinite(used) && used > 0) { tokens += used; turnUsage = true; }
		} else if (event?.type === "turn_end") {
			turns++;
			if (maxTokens !== undefined && !turnUsage && !warned) {
				warned = true;
				stderr(`sk agent: pi reported no token usage for turn ${turns}; --max-tokens cannot count it, --max-turns still applies.`);
				record({ type: "sk_warning", warning: "no_token_usage", turn: turns });
			}
		}
	};
	const line = (bytes: Buffer) => { write(bytes); handle(bytes); };

	const timer = maxSeconds === undefined ? undefined : setTimeout(() => stop("seconds", maxSeconds), maxSeconds * 1000);
	timer?.unref?.();
	child.stdout?.on("data", (chunk: Buffer) => {
		armDrain();
		let from = 0;
		for (let end = chunk.indexOf(NEWLINE, from); end >= 0; end = chunk.indexOf(NEWLINE, from)) {
			const piece = chunk.subarray(from, end + 1);
			line(parts.length === 0 ? piece : Buffer.concat([...parts, piece]));
			parts = [];
			from = end + 1;
		}
		if (from < chunk.length) parts.push(chunk.subarray(from));
	});
	// Forward a terminal or supervisor signal to pi's group: it no longer shares sk's.
	const forwarded = ["SIGINT", "SIGTERM", "SIGHUP"] as const;
	// A forwarded signal gets the same SIGKILL deadline as a limit stop; after
	// pi's exit it also ends the drain at once.
	const forward = (name: NodeJS.Signals) => {
		terminate(name);
		if (exited !== undefined) endDrain();
	};
	if (options.group) for (const name of forwarded) process.on(name, forward);

	return new Promise((resolve) => {
		let done = false;
		const finish = (code: number | null, name: NodeJS.Signals | null) => {
			if (done) return;
			done = true;
			for (const id of [kill, drain, drainCap, flushCap, timer]) if (id !== undefined) clearTimeout(id);
			// pi is gone, but a child in its group may ignore SIGTERM: end the group.
			if (kill !== undefined && options.group && child.pid !== undefined) {
				try { process.kill(-child.pid, "SIGKILL"); } catch { /* the group is already empty */ }
			}
			if (options.group) for (const sig of forwarded) process.off(sig, forward);
			child.stdout?.removeAllListeners("data");
			if (parts.length > 0) { line(Buffer.concat(parts)); parts = []; }
			if (lines === 0) record({ type: "sk_limits", ...limits });
			if (stopped !== undefined) record({ type: "sk_limit", limit: stopped, max: stopped === "turns" ? maxTurns : stopped === "tokens" ? maxTokens : maxSeconds, turns, tokens, seconds: seconds() });
			// Settle once sk's own output reached its reader, so a reader that leaves
			// now still fails the run; a stalled reader gets the drain cap once more.
			const settle = () => {
				if (flushCap !== undefined) clearTimeout(flushCap);
				flushed = () => {};
				resolve({ code: code ?? (name ? 128 + constants.signals[name] : 1), stopped, ...(failed === undefined ? {} : { failed }) });
			};
			if (!pending || failed !== undefined) { settle(); return; }
			flushed = settle;
			flushCap = setTimeout(settle, AGENT_DRAIN_MAX_MS);
		};
		child.once("close", finish);
		// A child of pi that inherited its stdout can keep "close" away after pi exited:
		// once pi exited and the pipe stays quiet while sk is not holding it back, finish.
		child.once("exit", (code, name) => {
			exited = { code, name };
			if (timer !== undefined) clearTimeout(timer);
			// An absolute deadline: no pause, resume or new bytes move it.
			drainCap = setTimeout(() => endDrain(), AGENT_DRAIN_MAX_MS);
			armDrain();
		});
		finishAfterDrain = () => { child.stdout?.destroy(); finish(exited!.code, exited!.name); };
		// Stop reading pi's stdout; finish once sk's own output is written, or at the flush cap.
		endDrain = () => {
			if (ending) return;
			ending = true;
			disarmDrain();
			child.stdout?.removeAllListeners("data");
			child.stdout?.destroy();
			finish(exited!.code, exited!.name);
		};
	});
}
